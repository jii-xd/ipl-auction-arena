import { AuctionPool, AuctionRoom, AuctionSession, UnsoldPlayer } from '../models/index.js';
import { fail } from '../utils/errors.js';
import { runAtomic, sessionOpt } from '../utils/transaction.js';
import { recordAudit } from './auditService.js';
import { cancelAutoNextPlayer } from './autoTimerRegistry.js';
import { serializePoolEntry } from './roomService.js';

export async function listUnsoldPool(roomId, { role = '', nationality = '', overseas = '', maxPrice = '', includedOnly = '' } = {}) {
  const query = { room: roomId };
  if (includedOnly === 'true' || includedOnly === true) {
    query.addedToUnsoldPool = true;
  }

  const docs = await UnsoldPlayer.find(query)
    .populate('player')
    .populate('poolEntry')
    .sort({ createdAt: -1 })
    .lean();

  return docs
    .map((doc) => ({
      ...doc,
      entry: doc.poolEntry ? serializePoolEntry({ ...doc.poolEntry, player: doc.player }) : null
    }))
    .filter((item) => {
      const p = item.entry;
      if (!p) return false;
      if (role && p.role !== role) return false;
      if (nationality && !p.nationality.toLowerCase().includes(nationality.toLowerCase())) return false;
      if (overseas === 'true' && !p.overseas) return false;
      if (overseas === 'false' && p.overseas) return false;
      if (maxPrice && item.recallBasePrice > Number(maxPrice)) return false;
      return true;
    });
}

export async function updateUnsoldDecision(roomId, poolEntryId, { addToUnsoldPool, recallBasePrice }, actorId) {
  const room = await AuctionRoom.findById(roomId);
  if (!room) throw fail('Room not found', 404);
  if (room.recallClosed) {
    throw fail('The recall round has already been closed', 400);
  }

  const entry = await AuctionPool.findOne({ _id: poolEntryId, room: roomId }).populate('player');
  if (!entry) throw fail('Player not found in this room', 404);
  if (entry.status === 'sold') {
    throw fail('Sold players can never be added to the unsold recall pool', 400);
  }
  if (entry.status !== 'unsold') {
    throw fail('Only unsold players can be configured for the recall pool', 400);
  }

  const unsold = await UnsoldPlayer.findOne({ room: roomId, poolEntry: entry._id });
  if (!unsold) throw fail('Unsold record not found', 404);
  if (unsold.recalled) {
    throw fail('This player has already been recalled in the single recall round', 400);
  }

  unsold.addedToUnsoldPool = addToUnsoldPool;
  unsold.recallOutcome = addToUnsoldPool ? 'pending' : 'excluded';
  if (recallBasePrice !== undefined) {
    unsold.recallBasePrice = recallBasePrice;
    entry.basePrice = recallBasePrice;
    await entry.save();
  }
  unsold.decidedBy = actorId;
  await unsold.save();

  await recordAudit({
    room: roomId,
    actor: actorId,
    actorRole: 'organizer',
    action: addToUnsoldPool ? 'unsold.added-to-pool' : 'unsold.excluded-from-pool',
    targetType: 'UnsoldPlayer',
    targetId: unsold._id,
    details: { playerName: entry.player?.name, recallBasePrice: unsold.recallBasePrice }
  });

  return unsold;
}

/**
 * Moves remaining (or selected) main auction pool players into the Unsold / Recall pool
 * after the first-call auction, cancelling any unsettled active lot cleanly when moving all.
 */
export async function moveMainPoolToUnsold(
  roomId,
  actorId,
  { moveAll = false, poolEntryIds = [], set = '', includeInRecall = false } = {}
) {
  cancelAutoNextPlayer(roomId);

  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);
    if (room.status !== 'main') {
      throw fail('Main auction pool players can only be moved to recall during the main auction phase', 400);
    }
    if (room.recallRoundUsed || room.recallClosed) {
      throw fail('The single recall round has already been used/closed', 400);
    }

    const query = { room: roomId, status: 'available' };
    if (!moveAll) {
      if (set) {
        query.set = set;
      } else if (poolEntryIds.length) {
        query._id = { $in: poolEntryIds };
      } else {
        throw fail('Specify players, set, or moveAll to move from main auction pool', 400);
      }
    }

    // When moving the full remaining pool, cleanly cancel any unsettled active lot and move it too
    const movedIds = [];
    if (moveAll && room.auction?.poolEntry) {
      const activeEntry = await AuctionPool.findById(room.auction.poolEntry).session(session);
      if (activeEntry && activeEntry.status === 'active') {
        activeEntry.status = 'unsold';
        activeEntry.history.push({
          type: 'unsold',
          round: 'main',
          price: activeEntry.basePrice,
          recallEligible: Boolean(includeInRecall),
          note: includeInRecall
            ? 'Moved unsettled lot into recall list after first call'
            : 'Moved unsettled lot to unsold pool after first call',
          at: new Date()
        });
        await activeEntry.save(sessionOpt(session));
        movedIds.push(activeEntry._id);

        await UnsoldPlayer.findOneAndUpdate(
          { room: roomId, poolEntry: activeEntry._id },
          {
            room: roomId,
            poolEntry: activeEntry._id,
            player: activeEntry.player,
            addedToUnsoldPool: Boolean(includeInRecall),
            originalBasePrice: activeEntry.originalBasePrice,
            recallBasePrice: activeEntry.basePrice,
            recalled: false,
            recallOutcome: includeInRecall ? 'pending' : 'excluded',
            decidedBy: actorId
          },
          { upsert: true, new: true, ...(session ? { session } : {}) }
        );
      }
      if (room.auction.sessionId) {
        await AuctionSession.updateOne(
          { _id: room.auction.sessionId },
          { $set: { state: 'cancelled', outcome: 'corrected', endsAt: null } },
          sessionOpt(session)
        );
      }
      room.auction = {
        sessionId: null,
        round: 'main',
        state: 'idle',
        poolEntry: null,
        player: null,
        price: 0,
        leader: null,
        bids: [],
        startedAt: null,
        endsAt: null,
        remainingMs: 0
      };
      await room.save(sessionOpt(session));
    }

    const entries = await AuctionPool.find(query).session(session);
    const now = new Date();
    const note = includeInRecall
      ? 'Moved from main pool into recall list'
      : 'Moved from main pool to unsold pool (awaiting recall selection)';

    for (const entry of entries) {
      entry.status = 'unsold';
      entry.history.push({
        type: 'unsold',
        round: 'main',
        price: entry.basePrice,
        recallEligible: Boolean(includeInRecall),
        note,
        at: now
      });
      await entry.save(sessionOpt(session));
      movedIds.push(entry._id);

      await UnsoldPlayer.findOneAndUpdate(
        { room: roomId, poolEntry: entry._id },
        {
          room: roomId,
          poolEntry: entry._id,
          player: entry.player,
          addedToUnsoldPool: Boolean(includeInRecall),
          originalBasePrice: entry.originalBasePrice,
          recallBasePrice: entry.basePrice,
          recalled: false,
          recallOutcome: includeInRecall ? 'pending' : 'excluded',
          decidedBy: actorId
        },
        { upsert: true, new: true, ...(session ? { session } : {}) }
      );
    }

    await recordAudit(
      {
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'unsold.pool-moved',
        details: { movedCount: movedIds.length, moveAll, set: set || null, includeInRecall }
      },
      session
    );

    return { movedCount: movedIds.length, includeInRecall };
  }, `room:${roomId}`);
}

export async function bulkUpdateUnsoldDecisions(roomId, actorId, { poolEntryIds, addToUnsoldPool }) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);
    if (room.recallClosed) {
      throw fail('The recall round has already been closed', 400);
    }

    const entries = await AuctionPool.find({
      _id: { $in: poolEntryIds },
      room: roomId,
      status: 'unsold'
    })
      .select('_id')
      .session(session);
    const validIds = entries.map((e) => e._id);
    if (!validIds.length) {
      return { updatedCount: 0 };
    }

    const res = await UnsoldPlayer.updateMany(
      { room: roomId, poolEntry: { $in: validIds }, recalled: false },
      {
        $set: {
          addedToUnsoldPool: Boolean(addToUnsoldPool),
          recallOutcome: addToUnsoldPool ? 'pending' : 'excluded',
          decidedBy: actorId
        }
      },
      sessionOpt(session)
    );

    await recordAudit(
      {
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'unsold.bulk-updated',
        details: { updatedCount: res.modifiedCount || 0, addToUnsoldPool }
      },
      session
    );

    return { updatedCount: res.modifiedCount || 0, addToUnsoldPool };
  }, `room:${roomId}`);
}
