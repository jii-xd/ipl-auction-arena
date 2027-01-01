import {
  AuctionPool,
  AuctionResult,
  AuctionRoom,
  AuctionSession,
  Bid,
  Franchise,
  PurseTransaction,
  UnsoldPlayer
} from '../models/index.js';
import { formatRupees, nextIncrement, nextNormalBid } from '../utils/currency.js';
import { fail } from '../utils/errors.js';
import { runAtomic, sessionOpt } from '../utils/transaction.js';
import { recordAudit } from './auditService.js';
import { cancelAutoNextPlayer, hasPendingAutoTimer, registerAutoNextTimer } from './autoTimerRegistry.js';
import { checkAndAutoCompleteIfSquadsFull } from './phaseService.js';
import { serializePoolEntry } from './roomService.js';

export async function nominatePlayer(roomId, poolEntryId, actorId, { allowInAuto = false } = {}) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);
    if (room.rules?.auctioneerMode === 'auto' && room.status !== 'recall' && !allowInAuto) {
      throw fail('Manual player nomination is disabled in Automated Auctioneer mode during main auction', 400);
    }
    if (!['main', 'recall'].includes(room.status)) {
      throw fail('Open Main Auction or Recall Round before nominating players', 400);
    }
    if (room.auction.poolEntry || room.auction.state === 'live') {
      throw fail('Settle or cancel the current nominated player before nominating another', 409);
    }

    const entry = await AuctionPool.findOne({ _id: poolEntryId, room: roomId })
      .populate('player')
      .session(session);
    if (!entry) throw fail('Player not found in this room pool', 404);

    if (entry.status === 'retained') {
      throw fail('Retained players cannot enter the auction pool', 400);
    }
    if (entry.status === 'sold') {
      throw fail('Sold players can never return to the auction block', 400);
    }

    const round = room.status === 'recall' ? 'recall' : 'main';
    if (round === 'main') {
      if (entry.status !== 'available') {
        throw fail('Only available players can be nominated in the main auction', 400);
      }
    } else {
      if (room.recallClosed) {
        throw fail('The single recall round is already closed', 400);
      }
      const unsoldRecord = await UnsoldPlayer.findOne({
        room: roomId,
        poolEntry: entry._id
      }).session(session);
      if (!unsoldRecord || !unsoldRecord.addedToUnsoldPool || unsoldRecord.recalled || entry.status !== 'unsold') {
        throw fail('Only explicitly added unsold players who have not been recalled can enter the recall round', 400);
      }
      unsoldRecord.recalled = true;
      unsoldRecord.recallOutcome = 'nominated';
      await unsoldRecord.save(sessionOpt(session));
      entry.basePrice = unsoldRecord.recallBasePrice;
      entry.recallAttempted = true;
    }

    const [auctionSession] = await AuctionSession.create(
      [
        {
          room: roomId,
          round,
          poolEntry: entry._id,
          player: entry.player._id,
          startingPrice: entry.basePrice,
          currentPrice: entry.basePrice,
          leadingFranchise: null,
          state: 'idle',
          nominatedBy: actorId
        }
      ],
      sessionOpt(session)
    );

    entry.status = 'active';
    entry.history.push({
      type: 'nominated',
      round,
      price: entry.basePrice,
      note: `Nominated in ${round} round`,
      at: new Date()
    });
    await entry.save(sessionOpt(session));

    room.auction = {
      sessionId: auctionSession._id,
      round,
      state: 'idle',
      poolEntry: entry._id,
      player: entry.player._id,
      price: entry.basePrice,
      leader: null,
      bids: [],
      startedAt: null,
      endsAt: null,
      remainingMs: (room.rules.timerSeconds || 15) * 1000
    };
    await room.save(sessionOpt(session));

    await recordAudit(
      {
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'player.nominated',
        targetType: 'AuctionPool',
        targetId: entry._id,
        details: { playerName: entry.player.name, basePrice: entry.basePrice, round }
      },
      session
    );

    return {
      entry,
      auctionSession,
      auction: {
        ...room.auction.toObject(),
        activeEntry: serializePoolEntry(entry)
      }
    };
  }, `room:${roomId}`);
}

export async function startAuction(roomId, actorId) {
  const roomPre = await AuctionRoom.findById(roomId).lean();
  if (roomPre?.rules?.auctioneerMode === 'auto' && !roomPre.auction?.poolEntry) {
    return autoPickAndStartNextPlayer(roomId, actorId);
  }

  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);
    if (!room.auction.poolEntry || !room.auction.sessionId) {
      throw fail('Nominate a player before starting bidding', 400);
    }
    if (room.auction.state === 'live') {
      throw fail('Bidding is already live', 400);
    }

    const now = new Date();
    const durationMs = (room.rules.timerSeconds || 15) * 1000;
    room.auction.state = 'live';
    room.auction.startedAt = room.auction.startedAt || now;
    room.auction.endsAt = new Date(now.getTime() + durationMs);
    room.auction.remainingMs = durationMs;
    await room.save(sessionOpt(session));

    await AuctionSession.updateOne(
      { _id: room.auction.sessionId },
      { $set: { state: 'live', startedAt: room.auction.startedAt, endsAt: room.auction.endsAt } },
      sessionOpt(session)
    );

    await recordAudit(
      {
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'auction.started',
        targetType: 'AuctionSession',
        targetId: room.auction.sessionId,
        details: { playerId: room.auction.player, price: room.auction.price }
      },
      session
    );

    return room.auction;
  }, `room:${roomId}`);
}

export async function pauseAuction(roomId, actorId) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room || !room.auction.poolEntry) throw fail('No active player nominated', 400);
    if (room.auction.state !== 'live') throw fail('Auction is not currently live', 400);

    const now = Date.now();
    const remainingMs = room.auction.endsAt ? Math.max(3000, room.auction.endsAt.getTime() - now) : 10000;

    room.auction.state = 'paused';
    room.auction.endsAt = null;
    room.auction.remainingMs = remainingMs;
    await room.save(sessionOpt(session));

    await AuctionSession.updateOne(
      { _id: room.auction.sessionId },
      { $set: { state: 'paused', pausedAt: new Date(), endsAt: null } },
      sessionOpt(session)
    );

    await recordAudit(
      {
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'auction.paused',
        targetType: 'AuctionSession',
        targetId: room.auction.sessionId,
        details: { remainingMs }
      },
      session
    );

    return room.auction;
  }, `room:${roomId}`);
}

export async function resumeAuction(roomId, actorId) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room || !room.auction.poolEntry) throw fail('No player nominated', 400);
    if (room.auction.state !== 'paused') throw fail('Auction is not paused', 400);

    const durationMs = room.auction.remainingMs || (room.rules.timerSeconds || 15) * 1000;
    const endsAt = new Date(Date.now() + durationMs);
    room.auction.state = 'live';
    room.auction.endsAt = endsAt;
    await room.save(sessionOpt(session));

    await AuctionSession.updateOne(
      { _id: room.auction.sessionId },
      { $set: { state: 'live', endsAt } },
      sessionOpt(session)
    );

    await recordAudit(
      {
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'auction.resumed',
        targetType: 'AuctionSession',
        targetId: room.auction.sessionId
      },
      session
    );

    return room.auction;
  }, `room:${roomId}`);
}

/**
 * Atomic, race-safe bid acceptance.
 * Rejects stale requests, duplicate requestIds, insufficient purse, max squad (25),
 * overseas limit (8), paused/inactive states, and invalid increment steps.
 */
export async function acceptBid({
  roomId,
  playerId,
  poolEntryId,
  franchiseId,
  amount,
  requestId,
  actorId,
  quick = false
}) {
  return runAtomic(async (session) => {
    let room;
    let duplicate;
    let team;

    if (session) {
      room = await AuctionRoom.findById(roomId).session(session);
      duplicate = await Bid.exists({ room: roomId, requestId }).session(session);
      team = await Franchise.findOne({ _id: franchiseId, room: roomId }).session(session);
    } else {
      [room, duplicate, team] = await Promise.all([
        AuctionRoom.findById(roomId).select('-evaluationPrompt -auction.bids').lean(),
        Bid.exists({ room: roomId, requestId }),
        Franchise.findOne({ _id: franchiseId, room: roomId }).lean()
      ]);
    }

    if (!room || !['main', 'recall'].includes(room.status) || room.auction.state !== 'live') {
      throw fail('Auction is not currently accepting bids', 400, 'AUCTION_NOT_LIVE');
    }

    if (
      String(room.auction.player) !== String(playerId) ||
      (poolEntryId && String(room.auction.poolEntry) !== String(poolEntryId))
    ) {
      throw fail('This player is no longer active on the block', 409, 'STALE_PLAYER');
    }

    if (duplicate) {
      throw fail('Duplicate bid submission ignored', 409, 'DUPLICATE_BID');
    }

    if (!team) {
      throw fail('Franchise is not assigned in this room', 403, 'NO_FRANCHISE');
    }

    if (room.auction.leader && String(room.auction.leader) === String(team._id)) {
      throw fail('Your franchise already holds the highest bid', 409, 'ALREADY_LEADING');
    }

    // Squad & overseas enforcement
    if (team.players.length >= room.rules.maxSquad) {
      throw fail(`Squad already has the maximum ${room.rules.maxSquad} players`, 400, 'MAX_SQUAD_REACHED');
    }

    const entryQuery = AuctionPool.findOne({ _id: room.auction.poolEntry, room: roomId })
      .select('status basePrice player')
      .populate('player', 'name overseas');
    const entry = session ? await entryQuery.session(session) : await entryQuery.lean();

    if (!entry || entry.status !== 'active') {
      throw fail('Player is not active for bidding', 409, 'PLAYER_INACTIVE');
    }

    if (entry.player.overseas && team.players.length > 0) {
      const teamQuery = AuctionPool.find({ _id: { $in: team.players } })
        .select('player')
        .populate('player', 'overseas');
      const teamEntries = session ? await teamQuery.session(session) : await teamQuery.lean();
      const overseasCount = teamEntries.filter((e) => e.player?.overseas).length;
      if (overseasCount >= room.rules.maxOverseas) {
        throw fail(`Overseas player limit of ${room.rules.maxOverseas} has been reached`, 400, 'MAX_OVERSEAS_REACHED');
      }
    }

    const hasLeader = Boolean(room.auction.leader);
    const currentPrice = room.auction.price || entry.basePrice;

    let incrementUsed = 0;
    if (quick) {
      const jump = amount - currentPrice;
      const enabledQuick = (room.rules.quickBids || []).find((q) => q.enabled && q.amount === jump);
      if (!Number.isInteger(amount) || !enabledQuick) {
        throw fail('Invalid or disabled quick bid amount (or price changed)', 409, 'INVALID_QUICK_BID');
      }
      incrementUsed = jump;
    } else {
      const expected = nextNormalBid({
        currentPrice,
        basePrice: entry.basePrice,
        hasLeader
      });
      if (!Number.isInteger(amount) || amount !== expected) {
        throw fail(
          `Stale or invalid bid amount. Next valid bid is ${formatRupees(expected)}`,
          409,
          'INVALID_BID_AMOUNT'
        );
      }
      incrementUsed = hasLeader ? nextIncrement(currentPrice) : 0;
    }

    const remainingPurse =
      team.initialPurse - team.retentionSpend - team.auctionSpend + team.tradeAdjustment;
    if (remainingPurse < amount) {
      throw fail(
        `Insufficient purse (${formatRupees(remainingPurse)} remaining for ${formatRupees(amount)} bid)`,
        400,
        'INSUFFICIENT_PURSE'
      );
    }

    const now = new Date();
    const durationMs = (room.rules.timerSeconds || 15) * 1000;
    const endsAt = new Date(now.getTime() + durationMs);

    let bid;
    if (session) {
      room.auction.price = amount;
      room.auction.leader = team._id;
      room.auction.bids.push({
        franchise: team._id,
        amount,
        isQuickBid: quick,
        at: now
      });
      room.auction.endsAt = endsAt;
      room.auction.remainingMs = durationMs;
      await room.save(sessionOpt(session));

      await AuctionSession.updateOne(
        { _id: room.auction.sessionId },
        { $set: { currentPrice: amount, leadingFranchise: team._id, endsAt } },
        sessionOpt(session)
      );

      const [createdBid] = await Bid.create(
        [
          {
            room: roomId,
            auctionSession: room.auction.sessionId,
            poolEntry: entry._id,
            player: entry.player._id,
            franchise: team._id,
            amount,
            incrementUsed,
            isQuickBid: quick,
            requestId,
            actor: actorId
          }
        ],
        sessionOpt(session)
      );
      bid = createdBid;

      await recordAudit(
        {
          room: roomId,
          actor: actorId,
          actorRole: 'owner',
          action: 'bid.accepted',
          targetType: 'Bid',
          targetId: createdBid._id,
          details: {
            playerId: entry.player._id,
            playerName: entry.player.name,
            franchiseId: team._id,
            franchiseName: team.shortName || team.name,
            amount,
            quick
          }
        },
        session
      );
    } else {
      const [, [createdBid]] = await Promise.all([
        AuctionRoom.updateOne(
          { _id: roomId },
          {
            $set: {
              'auction.price': amount,
              'auction.leader': team._id,
              'auction.endsAt': endsAt,
              'auction.remainingMs': durationMs
            },
            $push: {
              'auction.bids': {
                franchise: team._id,
                amount,
                isQuickBid: quick,
                at: now
              }
            }
          }
        ),
        Promise.all([
          Bid.create([
            {
              room: roomId,
              auctionSession: room.auction.sessionId,
              poolEntry: entry._id,
              player: entry.player._id,
              franchise: team._id,
              amount,
              incrementUsed,
              isQuickBid: quick,
              requestId,
              actor: actorId
            }
          ]),
          AuctionSession.updateOne(
            { _id: room.auction.sessionId },
            { $set: { currentPrice: amount, leadingFranchise: team._id, endsAt } }
          )
        ])
      ]);
      bid = createdBid[0];

      // Audit log runs asynchronously without stalling live bid broadcast
      recordAudit({
        room: roomId,
        actor: actorId,
        actorRole: 'owner',
        action: 'bid.accepted',
        targetType: 'Bid',
        targetId: bid._id,
        details: {
          playerId: entry.player._id,
          playerName: entry.player.name,
          franchiseId: team._id,
          franchiseName: team.shortName || team.name,
          amount,
          quick
        }
      }).catch(() => {});
    }

    const franchiseSummary = {
      _id: team._id,
      name: team.name,
      shortName: team.shortName,
      color: team.color,
      logo: team.logo || ''
    };

    return {
      bid: {
        ...bid.toObject(),
        franchise: franchiseSummary
      },
      price: amount,
      leader: franchiseSummary,
      endsAt,
      remainingMs: durationMs,
      serverNow: now.getTime()
    };
  }, `room:${roomId}`);
}

async function buildRtmAuctionSync(room, entry, rtmFranchiseId, winningFranchiseId) {
  const [rtmTeam, winTeam] = await Promise.all([
    rtmFranchiseId ? Franchise.findById(rtmFranchiseId).select('name shortName color logo').lean() : null,
    winningFranchiseId ? Franchise.findById(winningFranchiseId).select('name shortName color logo').lean() : null
  ]);
  const baseAuction = typeof room.auction.toObject === 'function' ? room.auction.toObject() : room.auction;
  return {
    ...baseAuction,
    activeEntry: serializePoolEntry(entry),
    rtm: {
      rtmFranchise: rtmTeam,
      winningFranchise: winTeam,
      initialPrice: baseAuction.rtm?.initialPrice || baseAuction.price,
      hikeAmount: baseAuction.rtm?.hikeAmount || baseAuction.price
    },
    serverNow: Date.now()
  };
}

async function findRtmEligibleFranchise(room, entry, winningFranchiseId, price, session = null) {
  if (!room.rules?.rtmEnabled || (room.auction?.round || room.status) !== 'main') return null;
  const prevNorm = (entry.previousFranchise || '').trim().toLowerCase();
  if (!prevNorm) return null;

  const franchises = await Franchise.find({ room: room._id, owner: { $ne: null } }).session(session);
  const candidate = franchises.find(
    (f) =>
      !f._id.equals(winningFranchiseId) &&
      ((f.shortName || '').trim().toLowerCase() === prevNorm ||
        (f.name || '').trim().toLowerCase() === prevNorm)
  );
  if (!candidate || (candidate.rtmCardsRemaining || 0) <= 0) return null;
  if (candidate.players.length >= room.rules.maxSquad) return null;

  if (entry.player?.overseas && candidate.players.length > 0) {
    const teamEntries = await AuctionPool.find({ _id: { $in: candidate.players } })
      .populate('player', 'overseas')
      .session(session);
    const overseasCount = teamEntries.filter((e) => e.player?.overseas).length;
    if (overseasCount >= room.rules.maxOverseas) return null;
  }

  const remaining =
    candidate.initialPurse - candidate.retentionSpend - candidate.auctionSpend + candidate.tradeAdjustment;
  if (remaining < price) return null;

  return candidate;
}

async function finalizeSoldToFranchise(room, entry, teamId, price, actorId, { isRtm = false, round }, session = null) {
  const now = new Date();
  const team = await Franchise.findOne({ _id: teamId, room: room._id }).session(session);
  if (!team) throw fail('Winning franchise not found', 404);

  if (isRtm && (team.rtmCardsRemaining || 0) <= 0) {
    throw fail(`${team.shortName} has no RTM cards remaining`, 400);
  }
  if (team.players.length >= room.rules.maxSquad) {
    throw fail(`${team.name} has reached maximum squad limit (${room.rules.maxSquad})`, 400);
  }
  if (entry.player.overseas && team.players.length > 0) {
    const teamEntries = await AuctionPool.find({ _id: { $in: team.players } })
      .populate('player', 'overseas')
      .session(session);
    const overseasCount = teamEntries.filter((e) => e.player?.overseas).length;
    if (overseasCount >= room.rules.maxOverseas) {
      throw fail(`${team.name} has reached overseas limit (${room.rules.maxOverseas})`, 400);
    }
  }

  const remaining = team.initialPurse - team.retentionSpend - team.auctionSpend + team.tradeAdjustment;
  if (remaining < price) {
    throw fail(`${team.name} has insufficient purse (${formatRupees(remaining)}) for ${formatRupees(price)}`, 400);
  }

  team.players.push(entry._id);
  team.auctionSpend += price;
  if (isRtm) {
    team.rtmCardsRemaining = Math.max(0, (team.rtmCardsRemaining || 0) - 1);
  }
  await team.save(sessionOpt(session));

  entry.franchise = team._id;
  entry.soldPrice = price;
  entry.acquiredType = isRtm ? 'rtm' : round === 'recall' ? 'recall' : 'auction';
  entry.status = 'sold';
  entry.history.push({
    type: isRtm ? 'rtm' : 'sold',
    round,
    price,
    franchise: team._id,
    note: isRtm ? `RTM acquired by ${team.shortName}` : `Sold to ${team.name} in ${round} round`,
    at: now
  });
  await entry.save(sessionOpt(session));

  if (round === 'recall') {
    await UnsoldPlayer.updateOne(
      { room: room._id, poolEntry: entry._id },
      { $set: { recallOutcome: 'sold' } },
      sessionOpt(session)
    );
  }

  const balanceAfter = team.initialPurse - team.retentionSpend - team.auctionSpend + team.tradeAdjustment;
  await PurseTransaction.create(
    [
      {
        room: room._id,
        franchise: team._id,
        type: round === 'recall' ? 'recall_buy' : 'auction_buy',
        amount: -price,
        balanceAfter,
        refModel: 'AuctionPool',
        refId: entry._id,
        description: `${isRtm ? 'RTM ' : ''}Acquired ${entry.player.name} (${round}) for ${formatRupees(price)}`,
        actor: actorId
      }
    ],
    sessionOpt(session)
  );

  await AuctionSession.updateOne(
    { _id: room.auction.sessionId },
    {
      $set: {
        state: 'settled',
        outcome: 'sold',
        winningFranchise: team._id,
        finalPrice: price,
        settledAt: now,
        endsAt: null
      }
    },
    sessionOpt(session)
  );

  await AuctionResult.create(
    [
      {
        room: room._id,
        auctionSession: room.auction.sessionId,
        poolEntry: entry._id,
        player: entry.player._id,
        round,
        outcome: 'sold',
        winningFranchise: team._id,
        finalPrice: price,
        settledBy: actorId
      }
    ],
    sessionOpt(session)
  );

  room.auction = {
    sessionId: null,
    round,
    state: 'idle',
    poolEntry: null,
    player: null,
    price: 0,
    leader: null,
    rtm: { rtmFranchise: null, winningFranchise: null, initialPrice: 0, hikeAmount: 0 },
    bids: [],
    startedAt: null,
    endsAt: null,
    remainingMs: 0
  };
  await room.save(sessionOpt(session));

  await recordAudit(
    {
      room: room._id,
      actor: actorId,
      actorRole: isRtm ? 'owner' : 'organizer',
      action: isRtm ? 'player.rtm-sold' : 'player.sold',
      targetType: 'AuctionPool',
      targetId: entry._id,
      details: {
        playerName: entry.player.name,
        franchiseName: team.name,
        shortName: team.shortName,
        price,
        round,
        rtm: isRtm
      }
    },
    session
  );

  return {
    outcome: 'sold',
    rtm: isRtm,
    round,
    poolEntryId: entry._id,
    poolEntry: serializePoolEntry(entry),
    player: { _id: entry.player._id, name: entry.player.name, role: entry.player.role },
    franchise: { _id: team._id, name: team.name, shortName: team.shortName, color: team.color, logo: team.logo || '' },
    franchiseUpdate: {
      _id: team._id,
      auctionSpend: team.auctionSpend,
      rtmCardsRemaining: team.rtmCardsRemaining
    },
    price,
    serverNow: now.getTime()
  };
}

export async function settleCurrentPlayer(roomId, actorId, { outcome, addToUnsold = false, skipRtm = false }) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room || !room.auction.poolEntry || !room.auction.sessionId) {
      throw fail('No nominated player to settle', 400);
    }
    if (!['live', 'paused'].includes(room.auction.state)) {
      throw fail('Start or pause bidding before settling this player', 400);
    }

    const entry = await AuctionPool.findOne({ _id: room.auction.poolEntry, room: roomId })
      .populate('player')
      .session(session);
    if (!entry || entry.status !== 'active') {
      throw fail('Active player entry not found', 404);
    }

    const round = room.auction.round || (room.status === 'recall' ? 'recall' : 'main');
    const now = new Date();
    let settledPayload;

    if (outcome === 'sold') {
      if (!room.auction.leader) {
        throw fail('Cannot mark SOLD without an accepted bid', 400);
      }

      if (!skipRtm) {
        const rtmEligible = await findRtmEligibleFranchise(
          room,
          entry,
          room.auction.leader,
          room.auction.price,
          session
        );
        if (rtmEligible) {
          const offerMs = 5000;
          room.auction.state = 'rtm_offer';
          room.auction.endsAt = new Date(now.getTime() + offerMs);
          room.auction.remainingMs = offerMs;
          room.auction.rtm = {
            rtmFranchise: rtmEligible._id,
            winningFranchise: room.auction.leader,
            initialPrice: room.auction.price,
            hikeAmount: room.auction.price
          };
          await room.save(sessionOpt(session));

          const syncAuction = await buildRtmAuctionSync(
            room,
            entry,
            rtmEligible._id,
            room.auction.leader
          );
          return {
            pendingRtm: true,
            rtmState: 'rtm_offer',
            auction: syncAuction
          };
        }
      }

      return finalizeSoldToFranchise(
        room,
        entry,
        room.auction.leader,
        room.auction.price,
        actorId,
        { isRtm: false, round },
        session
      );
    } else {
      entry.status = 'unsold';
      entry.history.push({
        type: 'unsold',
        round,
        price: entry.basePrice,
        recallEligible: round === 'main' ? Boolean(addToUnsold) : false,
        note:
          round === 'main'
            ? addToUnsold
              ? 'Unsold — added to recall pool'
              : 'Unsold — excluded from recall pool'
            : 'Unsold in recall round',
        at: now
      });
      await entry.save(sessionOpt(session));

      let unsoldDoc = null;
      if (round === 'main') {
        unsoldDoc = await UnsoldPlayer.findOneAndUpdate(
          { room: roomId, poolEntry: entry._id },
          {
            room: roomId,
            poolEntry: entry._id,
            player: entry.player._id,
            addedToUnsoldPool: Boolean(addToUnsold),
            originalBasePrice: entry.originalBasePrice,
            recallBasePrice: entry.basePrice,
            recalled: false,
            recallOutcome: addToUnsold ? 'pending' : 'excluded',
            decidedBy: actorId
          },
          { upsert: true, new: true, ...(session ? { session } : {}) }
        );
      } else {
        await UnsoldPlayer.updateOne(
          { room: roomId, poolEntry: entry._id },
          { $set: { recallOutcome: 'unsold' } },
          sessionOpt(session)
        );
      }

      await AuctionSession.updateOne(
        { _id: room.auction.sessionId },
        {
          $set: {
            state: 'settled',
            outcome: 'unsold',
            winningFranchise: null,
            finalPrice: 0,
            settledAt: now,
            endsAt: null
          }
        },
        sessionOpt(session)
      );

      await AuctionResult.create(
        [
          {
            room: roomId,
            auctionSession: room.auction.sessionId,
            poolEntry: entry._id,
            player: entry.player._id,
            round,
            outcome: 'unsold',
            winningFranchise: null,
            finalPrice: 0,
            settledBy: actorId
          }
        ],
        sessionOpt(session)
      );

      await recordAudit(
        {
          room: roomId,
          actor: actorId,
          actorRole: 'organizer',
          action: 'player.unsold',
          targetType: 'AuctionPool',
          targetId: entry._id,
          details: {
            playerName: entry.player.name,
            round,
            addedToUnsoldPool: round === 'main' ? Boolean(addToUnsold) : false
          }
        },
        session
      );

      settledPayload = {
        outcome: 'unsold',
        round,
        poolEntryId: entry._id,
        poolEntry: serializePoolEntry(entry),
        unsoldRecord: unsoldDoc
          ? {
              ...unsoldDoc.toObject(),
              poolEntry: serializePoolEntry(entry)
            }
          : null,
        player: { _id: entry.player._id, name: entry.player.name, role: entry.player.role },
        addedToUnsoldPool: round === 'main' ? Boolean(addToUnsold) : false,
        price: 0,
        serverNow: now.getTime()
      };
    }

    room.auction = {
      sessionId: null,
      round,
      state: 'idle',
      poolEntry: null,
      player: null,
      price: 0,
      leader: null,
      rtm: { rtmFranchise: null, winningFranchise: null, initialPrice: 0, hikeAmount: 0 },
      bids: [],
      startedAt: null,
      endsAt: null,
      remainingMs: 0
    };
    await room.save(sessionOpt(session));

    return settledPayload;
  }, `room:${roomId}`);
}

/**
 * 3-stage interactive RTM workflow:
 *  1) 'offer' (5s): Releasing team (Team A / rtmFranchise) decides Yes/No to use RTM.
 *  2) 'hike' (60s): Winning bidder (Team B / winningFranchise) chooses a hiked price (>= current price & <= Team B purse).
 *  3) 'confirm' (bid timer): Releasing team (Team A / rtmFranchise) chooses Yes (buy at hike via RTM) or No (sell to Team B at hike).
 */
export async function respondToRtm(
  roomId,
  actor,
  actorFranchiseId,
  { action, useRtm = false, amount = null, accept = false, isSystem = false }
) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room || !room.auction.poolEntry || !room.auction.sessionId) {
      throw fail('No active auction lot for RTM', 400);
    }

    const entry = await AuctionPool.findOne({ _id: room.auction.poolEntry, room: roomId })
      .populate('player')
      .session(session);
    if (!entry || entry.status !== 'active') {
      throw fail('Active player entry not found', 404);
    }

    const round = room.auction.round || 'main';
    const rtmInfo = room.auction.rtm || {};
    const now = new Date();
    const isRtmOwner = Boolean(
      actorFranchiseId && rtmInfo.rtmFranchise && rtmInfo.rtmFranchise.equals(actorFranchiseId)
    );
    const isWinnerOwner = Boolean(
      actorFranchiseId && rtmInfo.winningFranchise && rtmInfo.winningFranchise.equals(actorFranchiseId)
    );

    if (action === 'offer') {
      if (room.auction.state !== 'rtm_offer') {
        throw fail('RTM offer window is not active', 409);
      }
      if (!isSystem && !isRtmOwner) {
        throw fail('Only the RTM-eligible franchise can accept or decline using RTM', 403);
      }

      if (!useRtm) {
        const settled = await finalizeSoldToFranchise(
          room,
          entry,
          rtmInfo.winningFranchise,
          rtmInfo.initialPrice,
          actor?._id || room.organizer,
          { isRtm: false, round },
          session
        );
        return { settled };
      }

      const hikeMs = 60_000;
      room.auction.state = 'rtm_hike';
      room.auction.endsAt = new Date(now.getTime() + hikeMs);
      room.auction.remainingMs = hikeMs;
      await room.save(sessionOpt(session));

      const syncAuction = await buildRtmAuctionSync(
        room,
        entry,
        rtmInfo.rtmFranchise,
        rtmInfo.winningFranchise
      );
      return { rtmState: 'rtm_hike', auction: syncAuction };
    }

    if (action === 'hike') {
      if (room.auction.state !== 'rtm_hike') {
        throw fail('RTM hike window is not active', 409);
      }
      if (!isSystem && !isWinnerOwner) {
        throw fail('Only the highest-bidding winning franchise can submit the RTM price hike', 403);
      }

      const targetAmount = amount === null || amount === undefined ? rtmInfo.initialPrice : amount;
      if (!Number.isInteger(targetAmount) || targetAmount < rtmInfo.initialPrice) {
        throw fail(`Hike price must be at least ${formatRupees(rtmInfo.initialPrice)}`, 400);
      }

      const winningTeam = await Franchise.findById(rtmInfo.winningFranchise).session(session);
      if (!winningTeam) throw fail('Winning franchise not found', 404);
      const winnerRemaining =
        winningTeam.initialPurse - winningTeam.retentionSpend - winningTeam.auctionSpend + winningTeam.tradeAdjustment;
      if (winnerRemaining < targetAmount) {
        throw fail(
          `Insufficient purse (${formatRupees(winnerRemaining)} left) for ${winningTeam.shortName} to hike price to ${formatRupees(targetAmount)}`,
          400
        );
      }

      const confirmMs = (room.rules.timerSeconds || 15) * 1000;
      room.auction.price = targetAmount;
      room.auction.rtm.hikeAmount = targetAmount;
      room.auction.state = 'rtm_confirm';
      room.auction.endsAt = new Date(now.getTime() + confirmMs);
      room.auction.remainingMs = confirmMs;
      await room.save(sessionOpt(session));

      const syncAuction = await buildRtmAuctionSync(
        room,
        entry,
        rtmInfo.rtmFranchise,
        rtmInfo.winningFranchise
      );
      return { rtmState: 'rtm_confirm', auction: syncAuction };
    }

    if (action === 'confirm') {
      if (room.auction.state !== 'rtm_confirm') {
        throw fail('RTM final buyer confirmation window is not active', 409);
      }
      if (!isSystem && !isRtmOwner) {
        throw fail('Only the RTM-eligible franchise can decide whether to buy at the hiked price', 403);
      }

      const finalPrice = rtmInfo.hikeAmount || rtmInfo.initialPrice;
      if (accept) {
        const settled = await finalizeSoldToFranchise(
          room,
          entry,
          rtmInfo.rtmFranchise,
          finalPrice,
          actor?._id || room.organizer,
          { isRtm: true, round },
          session
        );
        return { settled };
      }

      const settled = await finalizeSoldToFranchise(
        room,
        entry,
        rtmInfo.winningFranchise,
        finalPrice,
        actor?._id || room.organizer,
        { isRtm: false, round },
        session
      );
      return { settled };
    }

    throw fail(`Unsupported RTM action: ${action}`, 400);
  }, `room:${roomId}`);
}

/**
 * Executes Right To Match (RTM) for an eligible current-squad player during the main auction.
 */
export async function executeRTM(roomId, franchiseId, actorId) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);
    if (!room.rules.rtmEnabled) throw fail('RTM is not enabled in this room', 400);
    if (!room.auction.poolEntry || !room.auction.sessionId) {
      throw fail('No active nominated player for RTM', 400);
    }
    if (!['live', 'paused'].includes(room.auction.state)) {
      throw fail('Start or pause bidding before executing RTM', 400);
    }
    if (!room.auction.leader) {
      throw fail('Another franchise must hold a highest bid before RTM can match it', 400);
    }

    const entry = await AuctionPool.findOne({ _id: room.auction.poolEntry, room: roomId })
      .populate('player')
      .session(session);
    if (!entry || entry.status !== 'active') throw fail('Active player entry not found', 404);

    const team = await Franchise.findOne({ _id: franchiseId, room: roomId }).session(session);
    if (!team) throw fail('Franchise not found', 404);
    if (room.auction.leader.equals(team._id)) {
      throw fail('Your franchise already holds the highest bid—just mark SOLD', 400);
    }

    const prevNorm = (entry.previousFranchise || '').trim().toLowerCase();
    const matchesTeam =
      prevNorm === (team.shortName || '').toLowerCase() || prevNorm === (team.name || '').toLowerCase();
    if (!matchesTeam) {
      throw fail(`${entry.player.name} does not belong to ${team.shortName}'s current squad for RTM`, 400);
    }
    if ((team.rtmCardsRemaining || 0) <= 0) {
      throw fail(`${team.shortName} has no RTM cards remaining`, 400);
    }

    if (team.players.length >= room.rules.maxSquad) {
      throw fail(`${team.name} has reached maximum squad limit (${room.rules.maxSquad})`, 400);
    }
    if (entry.player.overseas && team.players.length > 0) {
      const teamEntries = await AuctionPool.find({ _id: { $in: team.players } })
        .populate('player', 'overseas')
        .session(session);
      const overseasCount = teamEntries.filter((e) => e.player?.overseas).length;
      if (overseasCount >= room.rules.maxOverseas) {
        throw fail(`${team.name} has reached overseas limit (${room.rules.maxOverseas})`, 400);
      }
    }

    const price = room.auction.price;
    const remaining = team.initialPurse - team.retentionSpend - team.auctionSpend + team.tradeAdjustment;
    if (remaining < price) {
      throw fail(`Insufficient purse (${formatRupees(remaining)}) to match ${formatRupees(price)} via RTM`, 400);
    }

    const now = new Date();
    team.players.push(entry._id);
    team.auctionSpend += price;
    team.rtmCardsRemaining -= 1;
    await team.save(sessionOpt(session));

    entry.franchise = team._id;
    entry.soldPrice = price;
    entry.acquiredType = 'rtm';
    entry.status = 'sold';
    entry.history.push({
      type: 'rtm',
      round: room.auction.round || 'main',
      price,
      franchise: team._id,
      note: `RTM matched by ${team.shortName}`,
      at: now
    });
    await entry.save(sessionOpt(session));

    const balanceAfter = team.initialPurse - team.retentionSpend - team.auctionSpend + team.tradeAdjustment;
    await PurseTransaction.create(
      [
        {
          room: roomId,
          franchise: team._id,
          type: 'auction_buy',
          amount: -price,
          balanceAfter,
          refModel: 'AuctionPool',
          refId: entry._id,
          description: `RTM matched ${entry.player.name} for ${formatRupees(price)}`,
          actor: actorId
        }
      ],
      sessionOpt(session)
    );

    await AuctionSession.updateOne(
      { _id: room.auction.sessionId },
      {
        $set: {
          state: 'settled',
          outcome: 'sold',
          winningFranchise: team._id,
          finalPrice: price,
          settledAt: now,
          endsAt: null
        }
      },
      sessionOpt(session)
    );

    await AuctionResult.create(
      [
        {
          room: roomId,
          auctionSession: room.auction.sessionId,
          poolEntry: entry._id,
          player: entry.player._id,
          round: room.auction.round || 'main',
          outcome: 'sold',
          winningFranchise: team._id,
          finalPrice: price,
          settledBy: actorId
        }
      ],
      sessionOpt(session)
    );

    room.auction = {
      sessionId: null,
      round: room.auction.round || 'main',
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

    await recordAudit(
      {
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'player.rtm-sold',
        targetType: 'AuctionPool',
        targetId: entry._id,
        details: { playerName: entry.player.name, franchiseName: team.name, shortName: team.shortName, price }
      },
      session
    );

    return {
      outcome: 'sold',
      rtm: true,
      round: room.auction.round || 'main',
      poolEntryId: entry._id,
      poolEntry: serializePoolEntry(entry),
      player: { _id: entry.player._id, name: entry.player.name, role: entry.player.role },
      franchise: { _id: team._id, name: team.name, shortName: team.shortName, color: team.color, logo: team.logo || '' },
      franchiseUpdate: {
        _id: team._id,
        auctionSpend: team.auctionSpend,
        rtmCardsRemaining: team.rtmCardsRemaining
      },
      price,
      serverNow: now.getTime()
    };
  }, `room:${roomId}`);
}

/**
 * Automated Auctioneer: picks a random eligible player from the earliest non-empty set
 * and immediately opens live bidding with the room countdown clock.
 */
export async function autoPickAndStartNextPlayer(roomId, actorId = null) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) return null;
    if (room.rules?.auctioneerMode !== 'auto') return null;
    if (!['main', 'recall'].includes(room.status)) return null;
    if (room.auction?.poolEntry || room.auction?.state === 'live' || room.auction?.state === 'paused') {
      return null;
    }

    const round = room.status === 'recall' ? 'recall' : 'main';
    let candidates = [];

    if (round === 'main') {
      candidates = await AuctionPool.find({ room: roomId, status: 'available' })
        .populate('player')
        .session(session);
    } else {
      if (room.recallClosed) return null;
      const eligibleUnsold = await UnsoldPlayer.find({
        room: roomId,
        addedToUnsoldPool: true,
        recalled: false
      }).session(session);
      const eligibleIds = eligibleUnsold.map((u) => u.poolEntry);
      if (eligibleIds.length) {
        candidates = await AuctionPool.find({
          _id: { $in: eligibleIds },
          room: roomId,
          status: 'unsold'
        })
          .populate('player')
          .session(session);
      }
    }

    if (!candidates.length) {
      return { completedPool: true };
    }

    // Group by configured set order and pick randomly from the earliest non-empty set
    const setOrder = room.rules?.sets || [];
    let chosenSetPool = [];
    for (const setName of setOrder) {
      const inSet = candidates.filter((c) => c.set === setName);
      if (inSet.length) {
        chosenSetPool = inSet;
        break;
      }
    }
    if (!chosenSetPool.length) {
      chosenSetPool = candidates;
    }

    const entry = chosenSetPool[Math.floor(Math.random() * chosenSetPool.length)];
    if (round === 'recall') {
      const unsoldRec = await UnsoldPlayer.findOne({ room: roomId, poolEntry: entry._id }).session(session);
      if (unsoldRec) {
        unsoldRec.recalled = true;
        unsoldRec.recallOutcome = 'nominated';
        await unsoldRec.save(sessionOpt(session));
        entry.basePrice = unsoldRec.recallBasePrice;
      }
      entry.recallAttempted = true;
    }

    const now = new Date();
    const durationMs = (room.rules.timerSeconds || 15) * 1000;
    const endsAt = new Date(now.getTime() + durationMs);

    const [auctionSession] = await AuctionSession.create(
      [
        {
          room: roomId,
          round,
          poolEntry: entry._id,
          player: entry.player._id,
          startingPrice: entry.basePrice,
          currentPrice: entry.basePrice,
          leadingFranchise: null,
          state: 'live',
          startedAt: now,
          endsAt,
          nominatedBy: actorId || room.organizer
        }
      ],
      sessionOpt(session)
    );

    entry.status = 'active';
    entry.history.push({
      type: 'nominated',
      round,
      price: entry.basePrice,
      note: `Auto-selected randomly from ${entry.set}`,
      at: now
    });
    await entry.save(sessionOpt(session));

    room.auction = {
      sessionId: auctionSession._id,
      round,
      state: 'live',
      poolEntry: entry._id,
      player: entry.player._id,
      price: entry.basePrice,
      leader: null,
      bids: [],
      startedAt: now,
      endsAt,
      remainingMs: durationMs
    };
    await room.save(sessionOpt(session));

    await recordAudit(
      {
        room: roomId,
        actor: actorId || room.organizer,
        actorRole: 'system',
        action: 'player.auto-nominated',
        targetType: 'AuctionPool',
        targetId: entry._id,
        details: { playerName: entry.player.name, set: entry.set, basePrice: entry.basePrice, round }
      },
      session
    );

    return {
      ...room.auction.toObject(),
      activeEntry: serializePoolEntry(entry),
      serverNow: now.getTime()
    };
  }, `room:${roomId}`);
}

export function scheduleAutoNextPlayer(roomId, emitter, delayMs = 1500) {
  registerAutoNextTimer(roomId, delayMs, async () => {
    try {
      const autoCheck = await checkAndAutoCompleteIfSquadsFull(roomId, emitter);
      if (autoCheck.autoEnded) return;

      const result = await autoPickAndStartNextPlayer(roomId);
      if (result && result.completedPool) {
        emitter?.emitRoomState(roomId, 'auction:pool-empty', {
          message: 'No remaining players in current round. End auction anytime or open recall round.'
        }, { fullSync: false });
      } else if (result) {
        emitter?.emitRoomState(roomId, 'auction:nominated', {
          auction: result,
          serverNow: Date.now(),
          auto: true
        }, { fullSync: false });
      }
    } catch (err) {
      console.error('[AutoAuctioneer Next Error]', err);
    }
  });
}

export function startAutoAuctionLoop(emitter) {
  const intervalId = setInterval(async () => {
    try {
      const now = new Date();

      // 1. Handle expired live bidding lots in Automated Auctioneer rooms
      const expiredRooms = await AuctionRoom.find({
        'rules.auctioneerMode': 'auto',
        status: { $in: ['main', 'recall'] },
        'auction.state': 'live',
        'auction.endsAt': { $lte: now }
      })
        .select('_id organizer auction.leader')
        .lean();

      for (const rm of expiredRooms) {
        if (hasPendingAutoTimer(rm._id)) continue;

        try {
          const outcome = rm.auction?.leader ? 'sold' : 'unsold';
          // In automated mode, unsold players go to the Unsold list as excluded by default
          // so only the Organizer manually shortlists players for the automated recall round.
          const settled = await settleCurrentPlayer(rm._id, rm.organizer, {
            outcome,
            addToUnsold: false
          });
          if (settled?.pendingRtm) {
            emitter?.emitRoomState(
              rm._id,
              'auction:rtm-state',
              { auction: settled.auction, serverNow: Date.now() },
              { fullSync: false }
            );
            continue;
          }
          emitter?.emitRoomState(rm._id, 'auction:settled', settled, { fullSync: false });

          const autoCheck = await checkAndAutoCompleteIfSquadsFull(rm._id, emitter);
          if (!autoCheck.autoEnded) {
            scheduleAutoNextPlayer(rm._id, emitter, 1500);
          }
        } catch {
          // Ignore transient lock contention; next tick will handle
        }
      }

      // 2. Handle expired 5s/60s/confirm RTM timers in BOTH manual & automated rooms
      const expiredRtmRooms = await AuctionRoom.find({
        status: { $in: ['main', 'recall'] },
        'auction.state': { $in: ['rtm_offer', 'rtm_hike', 'rtm_confirm'] },
        'auction.endsAt': { $lte: now }
      })
        .select('_id organizer rules.auctioneerMode auction.state auction.rtm')
        .lean();

      for (const rm of expiredRtmRooms) {
        try {
          let rtmRes = null;
          if (rm.auction.state === 'rtm_offer') {
            rtmRes = await respondToRtm(rm._id, null, null, {
              action: 'offer',
              useRtm: false,
              isSystem: true
            });
          } else if (rm.auction.state === 'rtm_hike') {
            rtmRes = await respondToRtm(rm._id, null, null, {
              action: 'hike',
              amount: rm.auction.rtm?.initialPrice || 0,
              isSystem: true
            });
          } else if (rm.auction.state === 'rtm_confirm') {
            rtmRes = await respondToRtm(rm._id, null, null, {
              action: 'confirm',
              accept: false,
              isSystem: true
            });
          }

          if (rtmRes?.settled) {
            emitter?.emitRoomState(rm._id, 'auction:settled', rtmRes.settled, { fullSync: false });
            if (rm.rules?.auctioneerMode === 'auto') {
              const autoCheck = await checkAndAutoCompleteIfSquadsFull(rm._id, emitter);
              if (!autoCheck.autoEnded) {
                scheduleAutoNextPlayer(rm._id, emitter, 1500);
              }
            }
          } else if (rtmRes?.auction) {
            emitter?.emitRoomState(
              rm._id,
              'auction:rtm-state',
              { auction: rtmRes.auction, serverNow: Date.now() },
              { fullSync: false }
            );
          }
        } catch {
          // Ignore transient lock contention
        }
      }
    } catch (err) {
      console.error('[AutoAuctioneer Tick Error]', err);
    }
  }, 250);

  return () => clearInterval(intervalId);
}

/**
 * Allows the Organizer to skip the current set/pool: moves all remaining un-auctioned players
 * in that set out of Upcoming Players into the Unsold pool (excluded from recall unless shortlisted later)
 * and advances cleanly to the next set.
 */
export async function skipCurrentSet(roomId, actorId) {
  cancelAutoNextPlayer(roomId);

  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);
    if (room.status !== 'main') {
      throw fail('Pool skipping is only available during the main auction phase', 400);
    }
    if (['rtm_offer', 'rtm_hike', 'rtm_confirm'].includes(room.auction?.state)) {
      throw fail('Complete the active RTM decision before skipping pools', 409);
    }

    let currentSet = null;
    if (room.auction?.poolEntry) {
      const activeEntry = await AuctionPool.findById(room.auction.poolEntry).session(session);
      if (activeEntry) {
        currentSet = activeEntry.set;
        activeEntry.status = 'available';
        await activeEntry.save(sessionOpt(session));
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
        rtm: { rtmFranchise: null, winningFranchise: null, initialPrice: 0, hikeAmount: 0 },
        bids: [],
        startedAt: null,
        endsAt: null,
        remainingMs: 0
      };
    }

    const availableSetsRaw = await AuctionPool.distinct('set', { room: roomId, status: 'available' }).session(session);
    const availableSetNames = new Set(availableSetsRaw.filter(Boolean));
    const orderedSets = [...new Set([...(room.rules?.sets || []), ...availableSetsRaw.filter(Boolean)])];

    if (!currentSet) {
      currentSet = orderedSets.find((s) => availableSetNames.has(s)) || null;
    }
    if (!currentSet) {
      throw fail('No available sets remaining in the main pool', 400);
    }

    const now = new Date();
    const skippedEntries = await AuctionPool.find({
      room: roomId,
      set: currentSet,
      status: 'available'
    }).session(session);

    for (const entry of skippedEntries) {
      entry.status = 'unsold';
      entry.history.push({
        type: 'unsold',
        round: 'main',
        price: entry.basePrice,
        note: `Skipped pool (${currentSet}) without bidding`,
        at: now
      });
      await entry.save(sessionOpt(session));

      await UnsoldPlayer.findOneAndUpdate(
        { room: roomId, poolEntry: entry._id },
        {
          $setOnInsert: {
            room: roomId,
            poolEntry: entry._id,
            player: entry.player,
            originalBasePrice: entry.basePrice,
            recallBasePrice: entry.basePrice,
            round: 'main'
          },
          $set: {
            addedToUnsoldPool: false,
            recallOutcome: 'excluded'
          }
        },
        { upsert: true, ...sessionOpt(session) }
      );
    }

    const otherAvailableSets = orderedSets.filter((s) => s !== currentSet && availableSetNames.has(s));
    const rotatedSets = [...orderedSets.filter((s) => s !== currentSet), currentSet];
    const nextSet = otherAvailableSets[0] || null;

    room.rules.sets = rotatedSets;
    await room.save(sessionOpt(session));

    await recordAudit(
      {
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'pool.set-skipped',
        details: { skippedSet: currentSet, movedToUnsoldCount: skippedEntries.length, nextSet }
      },
      session
    );

    return { skippedSet: currentSet, movedCount: skippedEntries.length, nextSet, sets: rotatedSets };
  }, `room:${roomId}`);
}

export { cancelAutoNextPlayer };

export async function correctAuctionError(roomId, actorId, { type, note }) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);

    if (type === 'cancel_nomination') {
      if (!room.auction.poolEntry) throw fail('No active nomination to cancel', 400);
      const entry = await AuctionPool.findById(room.auction.poolEntry).session(session);
      const round = room.auction.round || 'main';
      if (entry) {
        entry.status = round === 'recall' ? 'unsold' : 'available';
        entry.history.push({ type: 'corrected', round: 'correction', note, at: new Date() });
        await entry.save(sessionOpt(session));
      }
      if (round === 'recall' && entry) {
        await UnsoldPlayer.updateOne(
          { room: roomId, poolEntry: entry._id },
          { $set: { recalled: false, recallOutcome: 'pending' } },
          sessionOpt(session)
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
        round,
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
      await recordAudit({
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'auction.nomination-cancelled',
        details: { note }
      }, session);
      return { corrected: true, type };
    }

    if (type === 'undo_last_bid') {
      if (!room.auction.sessionId || !room.auction.bids.length) {
        throw fail('No accepted bid in the current session to undo', 400);
      }
      const lastBid = await Bid.findOne({ room: roomId, auctionSession: room.auction.sessionId })
        .sort({ createdAt: -1 })
        .session(session);
      if (!lastBid) throw fail('No bid record found', 404);

      await Bid.deleteOne({ _id: lastBid._id }, sessionOpt(session));
      const prevBid = await Bid.findOne({ room: roomId, auctionSession: room.auction.sessionId })
        .sort({ createdAt: -1 })
        .session(session);
      const entry = await AuctionPool.findById(room.auction.poolEntry).session(session);

      room.auction.bids.pop();
      room.auction.price = prevBid ? prevBid.amount : entry.basePrice;
      room.auction.leader = prevBid ? prevBid.franchise : null;
      await room.save(sessionOpt(session));

      await AuctionSession.updateOne(
        { _id: room.auction.sessionId },
        { $set: { currentPrice: room.auction.price, leadingFranchise: room.auction.leader } },
        sessionOpt(session)
      );

      await recordAudit({
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'auction.bid-undone',
        details: { undoneAmount: lastBid.amount, restoredPrice: room.auction.price, note }
      }, session);

      return { corrected: true, type, restoredPrice: room.auction.price };
    }

    if (type === 'revert_last_settlement') {
      if (room.auction.poolEntry) {
        throw fail('Clear current nomination before reverting the previous settlement', 400);
      }
      const lastResult = await AuctionResult.findOne({ room: roomId, corrected: false })
        .sort({ createdAt: -1 })
        .session(session);
      if (!lastResult) throw fail('No settled result available to revert', 404);

      const entry = await AuctionPool.findById(lastResult.poolEntry).populate('player').session(session);
      if (!entry) throw fail('Pool entry not found', 404);

      if (lastResult.outcome === 'sold' && lastResult.winningFranchise) {
        const team = await Franchise.findById(lastResult.winningFranchise).session(session);
        if (team) {
          team.players = team.players.filter((id) => !id.equals(entry._id));
          team.auctionSpend = Math.max(0, team.auctionSpend - lastResult.finalPrice);
          await team.save(sessionOpt(session));

          const balanceAfter = team.initialPurse - team.retentionSpend - team.auctionSpend + team.tradeAdjustment;
          await PurseTransaction.create(
            [
              {
                room: roomId,
                franchise: team._id,
                type: 'correction',
                amount: lastResult.finalPrice,
                balanceAfter,
                refModel: 'AuctionResult',
                refId: lastResult._id,
                description: `Reverted erroneous SOLD for ${entry.player?.name}: ${note}`,
                actor: actorId
              }
            ],
            sessionOpt(session)
          );
        }
        entry.franchise = null;
        entry.soldPrice = 0;
        entry.acquiredType = 'none';
      }

      if (lastResult.round === 'main') {
        entry.status = 'available';
        await UnsoldPlayer.deleteOne({ room: roomId, poolEntry: entry._id }, sessionOpt(session));
      } else {
        entry.status = 'unsold';
        await UnsoldPlayer.updateOne(
          { room: roomId, poolEntry: entry._id },
          { $set: { recalled: false, recallOutcome: 'pending' } },
          sessionOpt(session)
        );
      }

      entry.history.push({
        type: 'corrected',
        round: 'correction',
        price: lastResult.finalPrice,
        note: `Reverted ${lastResult.outcome}: ${note}`,
        at: new Date()
      });
      await entry.save(sessionOpt(session));

      lastResult.corrected = true;
      lastResult.correctionNote = note;
      await lastResult.save(sessionOpt(session));

      await recordAudit({
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'auction.settlement-reverted',
        targetType: 'AuctionResult',
        targetId: lastResult._id,
        details: { playerName: entry.player?.name, previousOutcome: lastResult.outcome, note }
      }, session);

      return { corrected: true, type, playerName: entry.player?.name };
    }

    throw fail('Unsupported correction type', 400);
  }, `room:${roomId}`);
}
