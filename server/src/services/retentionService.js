import { AuctionPool, AuctionRoom, Franchise, PurseTransaction, Retention } from '../models/index.js';
import { formatRupees } from '../utils/currency.js';
import { fail } from '../utils/errors.js';
import { runAtomic, sessionOpt } from '../utils/transaction.js';
import { recordAudit } from './auditService.js';

/**
 * Computes fixed retention slab cost and slot assignment explanation for a given list of players.
 * IPL 2025 preset:
 * - Capped players: 1st ₹18 Cr, 2nd ₹14 Cr, 3rd ₹11 Cr, 4th ₹18 Cr, 5th ₹14 Cr
 * - Uncapped players: ₹4 Cr each
 */
export function calculateRetentionPlan(players, slabs) {
  const cappedSlabs = slabs?.capped || [180_000_000, 140_000_000, 110_000_000, 180_000_000, 140_000_000];
  const uncappedCost = slabs?.uncapped ?? 40_000_000;
  const maxCapped = slabs?.maxCapped ?? cappedSlabs.length;
  const maxUncapped = slabs?.maxUncapped ?? 2;
  const maxTotal = slabs?.maxTotal ?? 6;

  if (players.length > maxTotal) {
    throw fail(`Retention allows at most ${maxTotal} players total`, 400);
  }

  let cappedIndex = 0;
  let uncappedIndex = 0;
  let totalCost = 0;
  const assignments = [];

  for (const entry of players) {
    const isCapped = Boolean(entry.player?.capped ?? entry.capped ?? true);
    if (isCapped) {
      if (cappedIndex >= maxCapped || cappedIndex >= cappedSlabs.length) {
        throw fail(`Retention supports at most ${Math.min(maxCapped, cappedSlabs.length)} capped players`, 400);
      }
      const slotNumber = cappedIndex + 1;
      const cost = cappedSlabs[cappedIndex];
      cappedIndex += 1;
      totalCost += cost;
      assignments.push({
        poolEntry: entry._id,
        player: entry.player?._id || entry.player,
        playerName: entry.player?.name || entry.name,
        slotNumber,
        slotType: 'capped',
        slotLabel: `Capped Slot #${slotNumber} (${formatRupees(cost)})`,
        cost
      });
    } else {
      if (uncappedIndex >= maxUncapped) {
        throw fail(`Retention supports at most ${maxUncapped} uncapped players`, 400);
      }
      uncappedIndex += 1;
      totalCost += uncappedCost;
      assignments.push({
        poolEntry: entry._id,
        player: entry.player?._id || entry.player,
        playerName: entry.player?.name || entry.name,
        slotNumber: cappedIndex + uncappedIndex,
        slotType: 'uncapped',
        slotLabel: `Uncapped Slot #${uncappedIndex} (${formatRupees(uncappedCost)})`,
        cost: uncappedCost
      });
    }
  }

  return { assignments, totalCost, cappedCount: cappedIndex, uncappedCount: uncappedIndex };
}

function matchesFranchise(previousFranchise, team) {
  if (!previousFranchise) return false;
  const norm = previousFranchise.trim().toLowerCase();
  return (
    norm === (team.shortName || '').trim().toLowerCase() ||
    norm === (team.name || '').trim().toLowerCase()
  );
}

/**
 * Loads previous-season squads into `'pool'` status for eligible franchises during setup/retention.
 */
export async function loadPreviousSquads(roomId, actorId) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);
    if (!['setup', 'retention'].includes(room.status)) {
      throw fail('Previous squads can only be loaded before main auction opens', 400);
    }

    const franchises = await Franchise.find({ room: roomId }).session(session);
    const poolEntries = await AuctionPool.find({ room: roomId, status: { $in: ['available', 'pool'] } })
      .populate('player')
      .session(session);

    let matched = 0;
    for (const entry of poolEntries) {
      const prev = entry.previousFranchise || entry.player?.previousFranchise || '';
      const team = franchises.find((f) => matchesFranchise(prev, f));
      if (team) {
        entry.status = 'pool';
        entry.previousFranchise = team.shortName || team.name;
        await entry.save(sessionOpt(session));
        matched += 1;
      }
    }

    if (room.status === 'setup') {
      room.status = 'retention';
      await room.save(sessionOpt(session));
    }

    await recordAudit(
      {
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'retention.previous-squads-loaded',
        details: { matchedPlayers: matched }
      },
      session
    );

    return { matchedPlayers: matched, roomStatus: room.status };
  }, `room:${roomId}`);
}

export async function submitRetention({ roomId, franchiseId, playerIds, actorId, actorRole }) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);
    if (!['setup', 'retention'].includes(room.status) || room.retentionLocked) {
      throw fail('Retention window is closed or locked', 400);
    }

    const team = await Franchise.findOne({ _id: franchiseId, room: roomId }).session(session);
    if (!team) throw fail('Franchise not found', 404);
    if (team.retentionLocked) {
      throw fail('Retention for this franchise has already been locked by the organizer', 400);
    }

    const uniqueIds = [...new Set(playerIds.map(String))];
    if (uniqueIds.length !== playerIds.length) {
      throw fail('Duplicate players cannot be retained', 400);
    }

    // Release any previous unlocked retentions for this franchise first so owner can revise before lock
    const previousRetentions = await Retention.find({ room: roomId, franchise: team._id }).session(session);
    const previousEntryIds = previousRetentions.map((r) => String(r.poolEntry));
    if (previousEntryIds.length) {
      await AuctionPool.updateMany(
        { _id: { $in: previousEntryIds }, room: roomId },
        { $set: { status: 'pool', franchise: null, soldPrice: 0, acquiredType: 'none' } },
        sessionOpt(session)
      );
      team.players = team.players.filter((id) => !previousEntryIds.includes(String(id)));
      team.retentionSpend = 0;
      await Retention.deleteMany({ room: roomId, franchise: team._id }, sessionOpt(session));
    }

    if (!uniqueIds.length) {
      team.retentionSubmitted = true;
      await team.save(sessionOpt(session));
      await recordAudit(
        {
          room: roomId,
          actor: actorId,
          actorRole,
          action: 'retention.cleared',
          targetType: 'Franchise',
          targetId: team._id
        },
        session
      );
      return { assignments: [], totalCost: 0, franchise: team };
    }

    // Maintain exact submission order so capped slot 1,2,3... follows user's priority order
    const entries = await AuctionPool.find({
      _id: { $in: uniqueIds },
      room: roomId,
      status: { $in: ['pool', 'available'] }
    })
      .populate('player')
      .session(session);

    if (entries.length !== uniqueIds.length) {
      throw fail('One or more selected players are unavailable for retention', 400);
    }

    const byId = new Map(entries.map((e) => [String(e._id), e]));
    const orderedEntries = uniqueIds.map((id) => byId.get(id));

    // Verify previous franchise eligibility when previousFranchise is populated on players
    for (const entry of orderedEntries) {
      const prev = entry.previousFranchise || entry.player?.previousFranchise || '';
      if (prev && !matchesFranchise(prev, team)) {
        throw fail(`${entry.player?.name} belongs to previous franchise ${prev}, not ${team.name}`, 400);
      }
    }

    // Validate overseas and squad limits
    const overseasRetained = orderedEntries.filter((e) => e.player?.overseas).length;
    if (overseasRetained > room.rules.maxOverseas) {
      throw fail(`Retentions cannot exceed overseas limit of ${room.rules.maxOverseas}`, 400);
    }
    if (orderedEntries.length > room.rules.maxSquad) {
      throw fail(`Retentions cannot exceed maximum squad size of ${room.rules.maxSquad}`, 400);
    }

    const { assignments, totalCost } = calculateRetentionPlan(orderedEntries, room.rules.retentionSlabs);

    const availablePurse = team.initialPurse - team.auctionSpend + team.tradeAdjustment;
    if (totalCost > availablePurse) {
      throw fail(`Retention cost (${formatRupees(totalCost)}) exceeds available purse (${formatRupees(availablePurse)})`, 400);
    }

    for (const item of assignments) {
      const entry = byId.get(String(item.poolEntry));
      entry.status = 'retained';
      entry.franchise = team._id;
      entry.soldPrice = item.cost;
      entry.acquiredType = 'retained';
      entry.history.push({
        type: 'retained',
        round: 'retention',
        price: item.cost,
        franchise: team._id,
        note: item.slotLabel,
        at: new Date()
      });
      await entry.save(sessionOpt(session));

      await Retention.create(
        [
          {
            room: roomId,
            franchise: team._id,
            player: item.player,
            poolEntry: entry._id,
            slotNumber: item.slotNumber,
            slotType: item.slotType,
            slotLabel: item.slotLabel,
            cost: item.cost,
            rtmEligible: Boolean(room.rules.rtmEnabled),
            locked: false,
            submittedBy: actorId
          }
        ],
        sessionOpt(session)
      );
    }

    team.players.push(...assignments.map((a) => a.poolEntry));
    team.retentionSpend = totalCost;
    team.retentionSubmitted = true;
    await team.save(sessionOpt(session));

    await recordAudit(
      {
        room: roomId,
        actor: actorId,
        actorRole,
        action: 'retention.submitted',
        targetType: 'Franchise',
        targetId: team._id,
        details: { count: assignments.length, totalCost, slots: assignments.map((a) => a.slotLabel) }
      },
      session
    );

    return { assignments, totalCost, franchise: team };
  }, `room:${roomId}`);
}

export async function lockAllRetentions(roomId, actorId) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);
    if (room.retentionLocked) {
      throw fail('Retentions are already locked', 400);
    }

    const franchises = await Franchise.find({ room: roomId }).session(session);
    const maxTotalSlots = room.rules.retentionSlabs?.maxTotal ?? 6;
    for (const team of franchises) {
      const retainedCount = await Retention.countDocuments({ room: roomId, franchise: team._id }).session(session);
      team.retentionLocked = true;
      team.rtmCardsRemaining = room.rules.rtmEnabled ? Math.max(0, maxTotalSlots - retainedCount) : 0;
      await team.save(sessionOpt(session));

      if (team.retentionSpend > 0) {
        const balanceAfter = team.initialPurse - team.retentionSpend - team.auctionSpend + team.tradeAdjustment;
        await PurseTransaction.create(
          [
            {
              room: roomId,
              franchise: team._id,
              type: 'retention',
              amount: -team.retentionSpend,
              balanceAfter,
              refModel: 'AuctionRoom',
              refId: roomId,
              description: `Locked retention deductions for ${team.name}`,
              actor: actorId
            }
          ],
          sessionOpt(session)
        );
      }
    }

    await Retention.updateMany({ room: roomId }, { $set: { locked: true, lockedBy: actorId } }, sessionOpt(session));

    // All unretained eligible ('pool') players enter the main auction pool ('available')
    const released = await AuctionPool.updateMany(
      { room: roomId, status: 'pool' },
      { $set: { status: 'available' } },
      sessionOpt(session)
    );

    room.retentionLocked = true;
    await room.save(sessionOpt(session));

    await recordAudit(
      {
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'retention.locked',
        details: { releasedToAuctionPool: released.modifiedCount || 0 }
      },
      session
    );

    return { locked: true, releasedToAuctionPool: released.modifiedCount || 0 };
  }, `room:${roomId}`);
}
