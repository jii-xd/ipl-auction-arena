import { AuctionPool, AuctionRoom, Franchise, PlayingXI } from '../models/index.js';
import { fail } from '../utils/errors.js';
import { recordAudit } from './auditService.js';

export async function submitPlayingXI({ roomId, franchiseId, players, captain, viceCaptain, wicketkeeper, actorId }) {
  const room = await AuctionRoom.findById(roomId);
  if (!room) throw fail('Room not found', 404);
  if (!['main', 'recall', 'playing-xi'].includes(room.status)) {
    throw fail('Playing XI submission is open during the auction and Playing XI phases', 400);
  }

  const team = await Franchise.findOne({ _id: franchiseId, room: roomId });
  if (!team) throw fail('Franchise not found', 404);

  const ids = players.map(String);
  if (ids.length !== 11 || new Set(ids).size !== 11) {
    throw fail('Playing XI must contain exactly 11 unique players', 400);
  }

  const squadSet = new Set(team.players.map(String));
  if (ids.some((id) => !squadSet.has(id))) {
    throw fail('All 11 selected players must belong to your franchise squad', 400);
  }

  if (String(captain) === String(viceCaptain)) {
    throw fail('Captain and Vice-Captain must be two different players', 400);
  }
  if (!ids.includes(String(captain)) || !ids.includes(String(viceCaptain)) || !ids.includes(String(wicketkeeper))) {
    throw fail('Captain, Vice-Captain, and Wicketkeeper must all be part of the selected 11', 400);
  }

  const xiEntries = await AuctionPool.find({ _id: { $in: ids }, room: roomId })
    .populate('player')
    .lean();

  const wkEntry = xiEntries.find((e) => String(e._id) === String(wicketkeeper));
  if (!wkEntry || wkEntry.player?.role !== 'Wicketkeeper') {
    throw fail('Selected Wicketkeeper must be a designated Wicketkeeper player in your Playing XI', 400);
  }

  const overseasLimit = Math.min(4, room.rules.xiConstraints?.maxOverseas ?? 4);
  const overseasCount = xiEntries.filter((e) => e.player?.overseas).length;
  if (overseasCount > overseasLimit) {
    throw fail(`Playing XI allows at most ${overseasLimit} overseas players (selected ${overseasCount})`, 400);
  }

  const minWK = room.rules.xiConstraints?.minWicketkeepers ?? 0;
  if (minWK > 0) {
    const wkCount = xiEntries.filter((e) => e.player?.role === 'Wicketkeeper').length;
    if (wkCount < minWK) {
      throw fail(`Playing XI requires at least ${minWK} wicketkeeper(s)`, 400);
    }
  }

  const minBowlers = room.rules.xiConstraints?.minBowlers ?? 0;
  if (minBowlers > 0) {
    const bowlerCount = xiEntries.filter((e) =>
      ['Bowler', 'Fast bowler', 'Spinner', 'All-rounder'].includes(e.player?.role)
    ).length;
    if (bowlerCount < minBowlers) {
      throw fail(`Playing XI requires at least ${minBowlers} bowling/all-rounder options`, 400);
    }
  }

  const xiSet = new Set(ids);
  const bench = team.players.filter((id) => !xiSet.has(String(id)));

  const xi = await PlayingXI.findOneAndUpdate(
    { room: roomId, franchise: franchiseId },
    {
      room: roomId,
      franchise: franchiseId,
      players: ids,
      bench,
      captain,
      viceCaptain,
      wicketkeeper,
      submittedBy: actorId
    },
    { upsert: true, new: true }
  );

  await recordAudit({
    room: roomId,
    actor: actorId,
    actorRole: 'owner',
    action: 'playing-xi.submitted',
    targetType: 'PlayingXI',
    targetId: xi._id,
    details: { franchiseId, overseasCount }
  });

  return xi;
}

export async function listPlayingXIs(roomId) {
  return PlayingXI.find({ room: roomId })
    .populate('franchise', 'name shortName color logo')
    .populate({ path: 'players', populate: { path: 'player' } })
    .populate({ path: 'bench', populate: { path: 'player' } })
    .populate({ path: 'captain', populate: { path: 'player' } })
    .populate({ path: 'viceCaptain', populate: { path: 'player' } })
    .populate({ path: 'wicketkeeper', populate: { path: 'player' } })
    .lean();
}
