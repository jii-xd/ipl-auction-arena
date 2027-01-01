import { AuctionPool, AuctionRoom, Franchise, PurseTransaction, Trade } from '../models/index.js';
import { formatRupees } from '../utils/currency.js';
import { fail } from '../utils/errors.js';
import { runAtomic, sessionOpt } from '../utils/transaction.js';
import { recordAudit } from './auditService.js';

function validateTradeWindow(room) {
  if (!room.rules.trading) {
    throw fail('Trading is disabled in this room', 400);
  }
  if (room.status === 'complete') {
    throw fail('Trading is closed because the auction room is completed', 400);
  }
  if (room.rules.tradeDeadline && new Date() > new Date(room.rules.tradeDeadline)) {
    throw fail('The trading deadline for this room has passed', 400);
  }

  const isPreAuction = ['setup', 'retention'].includes(room.status);
  if (isPreAuction && !room.rules.allowPreAuctionTrades) {
    throw fail('Pre-auction trading is disabled', 400);
  }
  if (!isPreAuction && !room.rules.allowPostAuctionTrades) {
    throw fail('Trading during/after the auction is disabled', 400);
  }
  return isPreAuction ? 'pre_auction' : 'post_auction';
}

function validateTradeComposition(input, room) {
  const { type, offeredPlayerIds, requestedPlayerIds, cash } = input;
  if (type === 'player_for_cash') {
    if (!room.rules.allowCashOnlyTrades) {
      throw fail('Player-for-cash trades are disabled by the organizer', 400);
    }
    if (offeredPlayerIds.length === 0 || requestedPlayerIds.length > 0 || cash <= 0) {
      throw fail('Player-for-cash trade requires offered player(s), zero requested players, and positive cash', 400);
    }
  } else if (type === 'player_for_player') {
    if (offeredPlayerIds.length !== 1 || requestedPlayerIds.length !== 1 || cash !== 0) {
      throw fail('Player-for-player trade requires 1 offered player, 1 requested player, and zero cash', 400);
    }
  } else if (type === 'player_plus_cash') {
    if (offeredPlayerIds.length === 0 || requestedPlayerIds.length === 0 || cash <= 0) {
      throw fail('Player-plus-cash trade requires players on both sides and a positive cash amount', 400);
    }
  } else if (type === 'multi_player') {
    if (offeredPlayerIds.length === 0 || requestedPlayerIds.length === 0) {
      throw fail('Multi-player trade requires players on both sides', 400);
    }
  }
}

async function validateTradeFeasibility(
  { room, from, to, offeredIds, requestedIds, cash, cashDirection, ignoreTradeId = null },
  session = null
) {
  const [offeredEntries, requestedEntries] = await Promise.all([
    AuctionPool.find({ _id: { $in: offeredIds }, room: room._id }).populate('player').session(session),
    AuctionPool.find({ _id: { $in: requestedIds }, room: room._id }).populate('player').session(session)
  ]);

  if (offeredEntries.length !== offeredIds.length || requestedEntries.length !== requestedIds.length) {
    throw fail('One or more players in the trade do not exist in this room', 404);
  }

  for (const e of offeredEntries) {
    if (!e.franchise || !e.franchise.equals(from._id) || !['retained', 'sold'].includes(e.status)) {
      throw fail(`${e.player?.name || 'Player'} is no longer owned by ${from.name}`, 409);
    }
  }
  for (const e of requestedEntries) {
    if (!e.franchise || !e.franchise.equals(to._id) || !['retained', 'sold'].includes(e.status)) {
      throw fail(`${e.player?.name || 'Player'} is no longer owned by ${to.name}`, 409);
    }
  }

  // Conflicting pending transactions check
  const allPlayerIds = [...offeredIds, ...requestedIds];
  const conflictQuery = {
    room: room._id,
    status: { $in: ['proposed', 'awaiting_organizer', 'approved'] },
    $or: [{ offeredPlayers: { $in: allPlayerIds } }, { requestedPlayers: { $in: allPlayerIds } }]
  };
  if (ignoreTradeId) conflictQuery._id = { $ne: ignoreTradeId };
  const conflict = await Trade.exists(conflictQuery).session(session);
  if (conflict) {
    throw fail('One or more players are already locked in another pending trade', 409);
  }

  // Squad size validation
  const nextFromCount = from.players.length - offeredEntries.length + requestedEntries.length;
  const nextToCount = to.players.length - requestedEntries.length + offeredEntries.length;
  if (nextFromCount > room.rules.maxSquad || nextToCount > room.rules.maxSquad) {
    throw fail(`Trade would exceed maximum squad size of ${room.rules.maxSquad}`, 400);
  }

  // Overseas limits validation
  const [fromTeamEntries, toTeamEntries] = await Promise.all([
    AuctionPool.find({ _id: { $in: from.players } }).populate('player', 'overseas').session(session),
    AuctionPool.find({ _id: { $in: to.players } }).populate('player', 'overseas').session(session)
  ]);
  const fromOverseasNow = fromTeamEntries.filter((e) => e.player?.overseas).length;
  const toOverseasNow = toTeamEntries.filter((e) => e.player?.overseas).length;
  const offeredOverseas = offeredEntries.filter((e) => e.player?.overseas).length;
  const requestedOverseas = requestedEntries.filter((e) => e.player?.overseas).length;

  if (fromOverseasNow - offeredOverseas + requestedOverseas > room.rules.maxOverseas) {
    throw fail(`${from.name} would exceed the overseas limit of ${room.rules.maxOverseas}`, 400);
  }
  if (toOverseasNow - requestedOverseas + offeredOverseas > room.rules.maxOverseas) {
    throw fail(`${to.name} would exceed the overseas limit of ${room.rules.maxOverseas}`, 400);
  }

  // Purse validation (reserve any live leading bid held by either franchise so cash trades stay safe mid-auction)
  const activeBidHold =
    room.auction?.leader && ['live', 'paused', 'rtm_offer', 'rtm_hike', 'rtm_confirm'].includes(room.auction.state)
      ? room.auction.price || 0
      : 0;
  const fromHold = activeBidHold && room.auction.leader.equals(from._id) ? activeBidHold : 0;
  const toHold = activeBidHold && room.auction.leader.equals(to._id) ? activeBidHold : 0;
  const fromRemaining = from.initialPurse - from.retentionSpend - from.auctionSpend + from.tradeAdjustment - fromHold;
  const toRemaining = to.initialPurse - to.retentionSpend - to.auctionSpend + to.tradeAdjustment - toHold;
  if (cash > 0) {
    if (cashDirection === 'from_to_to' && fromRemaining < cash) {
      throw fail(`${from.name} has insufficient available purse (${formatRupees(fromRemaining)}) for ${formatRupees(cash)} trade cash`, 400);
    }
    if (cashDirection === 'to_from' && toRemaining < cash) {
      throw fail(`${to.name} has insufficient available purse (${formatRupees(toRemaining)}) for ${formatRupees(cash)} trade cash`, 400);
    }
  }

  return { offeredEntries, requestedEntries };
}

export async function proposeTrade({ roomId, fromFranchiseId, input, actorId }) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);
    const phase = validateTradeWindow(room);
    validateTradeComposition(input, room);

    if (String(fromFranchiseId) === String(input.toFranchiseId)) {
      throw fail('Cannot propose a trade with your own franchise', 400);
    }

    const [from, to] = await Promise.all([
      Franchise.findOne({ _id: fromFranchiseId, room: roomId }).session(session),
      Franchise.findOne({ _id: input.toFranchiseId, room: roomId }).session(session)
    ]);
    if (!from || !to) throw fail('Participating franchise not found', 404);

    await validateTradeFeasibility(
      {
        room,
        from,
        to,
        offeredIds: input.offeredPlayerIds,
        requestedIds: input.requestedPlayerIds,
        cash: input.cash,
        cashDirection: input.cashDirection
      },
      session
    );

    const [trade] = await Trade.create(
      [
        {
          room: roomId,
          type: input.type,
          phase,
          from: from._id,
          to: to._id,
          offeredPlayers: input.offeredPlayerIds,
          requestedPlayers: input.requestedPlayerIds,
          cash: input.cash,
          cashDirection: input.cashDirection,
          note: input.note || '',
          status: 'proposed',
          proposedBy: actorId,
          approvals: [{ user: actorId, role: 'proposer', at: new Date() }]
        }
      ],
      { ...sessionOpt(session), ordered: true }
    );

    await recordAudit(
      {
        room: roomId,
        actor: actorId,
        actorRole: 'owner',
        action: 'trade.proposed',
        targetType: 'Trade',
        targetId: trade._id,
        details: { from: from.shortName, to: to.shortName, type: trade.type, cash: trade.cash }
      },
      session
    );

    return trade;
  }, `room:${roomId}`);
}

export async function decideTrade({ roomId, tradeId, decision, reason = '', actor, actorFranchiseId = null }) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);

    const trade = await Trade.findOne({ _id: tradeId, room: roomId }).session(session);
    if (!trade) throw fail('Trade not found', 404);
    if (['executed', 'rejected', 'cancelled'].includes(trade.status)) {
      throw fail(`Trade is already ${trade.status}`, 400);
    }

    const isOrganizer = actor.role === 'organizer' && room.organizer.equals(actor._id);
    const isFromOwner = actorFranchiseId && trade.from.equals(actorFranchiseId);
    const isToOwner = actorFranchiseId && trade.to.equals(actorFranchiseId);

    if (decision === 'cancel') {
      if (!isFromOwner && !isOrganizer) {
        throw fail('Only the proposing franchise or organizer can cancel a trade', 403);
      }
      trade.status = 'cancelled';
      trade.rejectionReason = reason || 'Cancelled';
      await trade.save(sessionOpt(session));
      await recordAudit({
        room: roomId,
        actor: actor._id,
        actorRole: actor.role,
        action: 'trade.cancelled',
        targetType: 'Trade',
        targetId: trade._id,
        details: { reason: trade.rejectionReason }
      }, session);
      return trade;
    }

    if (decision === 'reject') {
      if (!isToOwner && !isOrganizer) {
        throw fail('Only the receiving franchise or organizer can reject a trade', 403);
      }
      trade.status = 'rejected';
      trade.rejectionReason = reason || 'Rejected';
      await trade.save(sessionOpt(session));
      await recordAudit({
        room: roomId,
        actor: actor._id,
        actorRole: actor.role,
        action: 'trade.rejected',
        targetType: 'Trade',
        targetId: trade._id,
        details: { reason: trade.rejectionReason }
      }, session);
      return trade;
    }

    // Approval / Execution
    validateTradeWindow(room);

    if (trade.status === 'proposed') {
      if (!isToOwner && !isOrganizer) {
        throw fail('Waiting for receiving franchise approval', 403);
      }
      if (isToOwner) {
        trade.receivingApprovedBy = actor._id;
        trade.approvals.push({ user: actor._id, role: 'receiver', at: new Date() });
      }
      if (room.rules.requireOrganizerTradeApproval && !isOrganizer) {
        trade.status = 'awaiting_organizer';
        await trade.save(sessionOpt(session));
        await recordAudit({
          room: roomId,
          actor: actor._id,
          actorRole: 'owner',
          action: 'trade.receiving-approved',
          targetType: 'Trade',
          targetId: trade._id
        }, session);
        return trade;
      }
    } else if (trade.status === 'awaiting_organizer') {
      if (!isOrganizer) {
        throw fail('Waiting for organizer approval', 403);
      }
    }

    if (isOrganizer) {
      trade.organizerApprovedBy = actor._id;
      trade.approvals.push({ user: actor._id, role: 'organizer', at: new Date() });
    }

    // Execute trade atomically
    const [from, to] = await Promise.all([
      Franchise.findById(trade.from).session(session),
      Franchise.findById(trade.to).session(session)
    ]);

    const { offeredEntries, requestedEntries } = await validateTradeFeasibility(
      {
        room,
        from,
        to,
        offeredIds: trade.offeredPlayers.map(String),
        requestedIds: trade.requestedPlayers.map(String),
        cash: trade.cash,
        cashDirection: trade.cashDirection,
        ignoreTradeId: trade._id
      },
      session
    );

    const now = new Date();
    for (const entry of offeredEntries) {
      entry.franchise = to._id;
      entry.acquiredType = 'trade';
      entry.history.push({
        type: 'trade',
        round: 'trade',
        fromFranchise: from._id,
        toFranchise: to._id,
        price: trade.cash,
        note: `Traded from ${from.shortName} to ${to.shortName}`,
        at: now
      });
      await entry.save(sessionOpt(session));
    }
    for (const entry of requestedEntries) {
      entry.franchise = from._id;
      entry.acquiredType = 'trade';
      entry.history.push({
        type: 'trade',
        round: 'trade',
        fromFranchise: to._id,
        toFranchise: from._id,
        price: trade.cash,
        note: `Traded from ${to.shortName} to ${from.shortName}`,
        at: now
      });
      await entry.save(sessionOpt(session));
    }

    const offeredSet = new Set(trade.offeredPlayers.map(String));
    const requestedSet = new Set(trade.requestedPlayers.map(String));
    from.players = from.players.filter((id) => !offeredSet.has(String(id))).concat(trade.requestedPlayers);
    to.players = to.players.filter((id) => !requestedSet.has(String(id))).concat(trade.offeredPlayers);

    if (trade.cash > 0) {
      if (trade.cashDirection === 'from_to_to') {
        from.tradeAdjustment -= trade.cash;
        to.tradeAdjustment += trade.cash;
      } else {
        from.tradeAdjustment += trade.cash;
        to.tradeAdjustment -= trade.cash;
      }
    }

    await from.save(sessionOpt(session));
    await to.save(sessionOpt(session));

    if (trade.cash > 0) {
      const fromDelta = trade.cashDirection === 'from_to_to' ? -trade.cash : trade.cash;
      const toDelta = -fromDelta;
      const fromBalance = from.initialPurse - from.retentionSpend - from.auctionSpend + from.tradeAdjustment;
      const toBalance = to.initialPurse - to.retentionSpend - to.auctionSpend + to.tradeAdjustment;

      await PurseTransaction.create(
        [
          {
            room: roomId,
            franchise: from._id,
            type: fromDelta < 0 ? 'trade_debit' : 'trade_credit',
            amount: fromDelta,
            balanceAfter: fromBalance,
            refModel: 'Trade',
            refId: trade._id,
            description: `Trade cash ${fromDelta < 0 ? 'paid to' : 'received from'} ${to.shortName}`,
            actor: actor._id
          },
          {
            room: roomId,
            franchise: to._id,
            type: toDelta < 0 ? 'trade_debit' : 'trade_credit',
            amount: toDelta,
            balanceAfter: toBalance,
            refModel: 'Trade',
            refId: trade._id,
            description: `Trade cash ${toDelta < 0 ? 'paid to' : 'received from'} ${from.shortName}`,
            actor: actor._id
          }
        ],
        { ...sessionOpt(session), ordered: true }
      );
    }

    trade.status = 'executed';
    trade.executedAt = now;
    await trade.save(sessionOpt(session));

    await recordAudit(
      {
        room: roomId,
        actor: actor._id,
        actorRole: actor.role,
        action: 'trade.executed',
        targetType: 'Trade',
        targetId: trade._id,
        details: { from: from.shortName, to: to.shortName, cash: trade.cash }
      },
      session
    );

    return trade;
  }, `room:${roomId}`);
}
