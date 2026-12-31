import { AuctionPool, AuctionRoom, Franchise, PlayingXI, UnsoldPlayer } from '../models/index.js';
import { fail } from '../utils/errors.js';
import { runAtomic, sessionOpt } from '../utils/transaction.js';
import { recordAudit } from './auditService.js';
import { lockAllRetentions } from './retentionService.js';

export async function transitionRoomPhase(roomId, phase, actorId) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);
    if (room.auction.state === 'live' || room.auction.poolEntry) {
      throw fail('Complete or cancel the active player nomination before changing phase', 409);
    }

    if (phase === 'retention') {
      if (room.status !== 'setup') {
        throw fail('Retention phase can only be opened from setup', 400);
      }
      room.status = 'retention';
    } else if (phase === 'main') {
      if (!['setup', 'retention'].includes(room.status)) {
        throw fail('Main auction can only start from setup or retention', 400);
      }
      room.status = 'main';
      await room.save(sessionOpt(session));
      if (!room.retentionLocked) {
        // Release any unretained 'pool' players and lock retentions cleanly
        await AuctionPool.updateMany(
          { room: roomId, status: 'pool' },
          { $set: { status: 'available' } },
          sessionOpt(session)
        );
      }
    } else if (phase === 'recall') {
      if (room.status !== 'main') {
        throw fail('Recall round can only start after the main auction phase', 400);
      }
      if (room.recallRoundUsed) {
        throw fail('Only ONE recall round is permitted per auction room', 400);
      }
      const remainingAvailable = await AuctionPool.countDocuments({
        room: roomId,
        status: 'available'
      }).session(session);
      if (remainingAvailable > 0) {
        throw fail(`Process all ${remainingAvailable} remaining main-pool players before starting the recall round`, 400);
      }

      room.status = 'recall';
      room.recallOpened = true;
      room.recallRoundUsed = true;
    } else if (phase === 'close-recall') {
      if (room.status !== 'recall') {
        throw fail('Recall round is not currently open', 400);
      }
      room.recallClosed = true;
    } else if (phase === 'playing-xi') {
      if (!['main', 'recall'].includes(room.status)) {
        throw fail('Playing XI submission opens after main auction (and optional recall round)', 400);
      }
      const unprocessed = await AuctionPool.countDocuments({
        room: roomId,
        status: { $in: ['available', 'active', 'pool'] }
      }).session(session);
      if (unprocessed > 0) {
        throw fail(`Cannot end auction: ${unprocessed} player(s) in the main pool have not been processed`, 400);
      }
      if (room.status === 'recall' && !room.recallClosed) {
        throw fail('Close the recall round explicitly before transitioning to Playing XI submission', 400);
      }

      const franchises = await Franchise.find({ room: roomId }).session(session);
      if (!franchises.length) {
        throw fail('Add at least one franchise before completing the auction', 400);
      }
      const underMinimum = franchises
        .filter((f) => f.players.length < room.rules.minSquad)
        .map((f) => ({
          _id: f._id,
          name: f.name,
          shortName: f.shortName,
          currentCount: f.players.length,
          requiredCount: room.rules.minSquad
        }));

      if (underMinimum.length) {
        throw fail(
          `Minimum squad size (${room.rules.minSquad}) not met by: ${underMinimum
            .map((f) => `${f.name} (${f.currentCount}/${f.requiredCount})`)
            .join(', ')}`,
          400,
          'MIN_SQUAD_NOT_MET',
          { failingFranchises: underMinimum }
        );
      }

      // Mark any untouched recall-eligible players as closed
      await UnsoldPlayer.updateMany(
        { room: roomId, recallOutcome: 'pending' },
        { $set: { recallOutcome: 'excluded' } },
        sessionOpt(session)
      );

      room.status = 'playing-xi';
    } else if (phase === 'complete') {
      if (room.status !== 'playing-xi') {
        throw fail('Open Playing XI submission before marking the auction room complete', 400);
      }
      const franchises = await Franchise.find({ room: roomId }).session(session);
      const submittedIds = new Set(
        (await PlayingXI.find({ room: roomId }).distinct('franchise').session(session)).map(String)
      );
      const missing = franchises.filter((f) => !submittedIds.has(String(f._id))).map((f) => f.name);
      if (missing.length) {
        throw fail(`Waiting for Playing XI submission from: ${missing.join(', ')}`, 400);
      }
      room.status = 'complete';
    } else {
      throw fail(`Unknown phase transition: ${phase}`, 404);
    }

    await room.save(sessionOpt(session));

    await recordAudit(
      {
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'room.phase-changed',
        targetType: 'AuctionRoom',
        targetId: roomId,
        details: { phase, status: room.status }
      },
      session
    );

    return room;
  }, `room:${roomId}`).then(async (room) => {
    // Ensure retentions lock cleanly when moving straight from setup/retention into main
    if (phase === 'main' && !room.retentionLocked) {
      await lockAllRetentions(roomId, actorId).catch(() => {});
    }
    return room;
  });
}
