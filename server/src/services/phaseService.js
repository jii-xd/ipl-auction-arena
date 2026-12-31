import { AuctionPool, AuctionRoom, AuctionSession, Franchise, PlayingXI, UnsoldPlayer } from '../models/index.js';
import { fail } from '../utils/errors.js';
import { runAtomic, sessionOpt } from '../utils/transaction.js';
import { recordAudit } from './auditService.js';
import { cancelAutoNextPlayer } from './autoTimerRegistry.js';
import { lockAllRetentions } from './retentionService.js';

export async function transitionRoomPhase(
  roomId,
  phase,
  actorId,
  { force = false, autoCompleted = false } = {}
) {
  cancelAutoNextPlayer(roomId);

  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);

    const canForceEnd = force && ['playing-xi', 'complete'].includes(phase);
    if ((room.auction.state === 'live' || room.auction.poolEntry) && !canForceEnd) {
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

      // If organizer ends the auction while a lot is active, cancel that unsettled lot cleanly
      if (force && room.auction?.poolEntry) {
        const activeEntry = await AuctionPool.findById(room.auction.poolEntry).session(session);
        const lotRound = room.auction.round || (room.status === 'recall' ? 'recall' : 'main');
        if (activeEntry && activeEntry.status === 'active') {
          activeEntry.status = lotRound === 'recall' ? 'unsold' : 'available';
          activeEntry.history.push({
            type: 'corrected',
            round: 'correction',
            note: autoCompleted
              ? 'Cleared active lot on automatic auction completion (all squads reached max capacity)'
              : 'Cleared unsettled active lot when organizer ended the auction',
            at: new Date()
          });
          await activeEntry.save(sessionOpt(session));
        }
        if (lotRound === 'recall' && activeEntry) {
          await UnsoldPlayer.updateOne(
            { room: roomId, poolEntry: activeEntry._id },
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
          round: lotRound,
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
      }

      if (!force) {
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
      } else if (room.status === 'recall' && !room.recallClosed) {
        room.recallClosed = true;
      }

      // Mark any untouched recall-eligible players as closed
      await UnsoldPlayer.updateMany(
        { room: roomId, recallOutcome: 'pending' },
        { $set: { recallOutcome: 'excluded' } },
        sessionOpt(session)
      );

      room.status = 'playing-xi';
    } else if (phase === 'complete') {
      if (room.status !== 'playing-xi' && !force) {
        throw fail('Open Playing XI submission before marking the auction room complete', 400);
      }
      if (!force) {
        const franchises = await Franchise.find({ room: roomId }).session(session);
        const submittedIds = new Set(
          (await PlayingXI.find({ room: roomId }).distinct('franchise').session(session)).map(String)
        );
        const missing = franchises.filter((f) => !submittedIds.has(String(f._id))).map((f) => f.name);
        if (missing.length) {
          throw fail(`Waiting for Playing XI submission from: ${missing.join(', ')}`, 400);
        }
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
        actorRole: autoCompleted ? 'system' : 'organizer',
        action: 'room.phase-changed',
        targetType: 'AuctionRoom',
        targetId: roomId,
        details: { phase, status: room.status, force: Boolean(force), autoCompleted: Boolean(autoCompleted) }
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

/**
 * In Automated Auctioneer mode, automatically ends the auction ONLY when
 * all participating franchises (all claimed teams, or all teams if none claimed)
 * have filled their maximum squad size (default 25 players).
 */
export async function checkAndAutoCompleteIfSquadsFull(roomId, emitter = null) {
  const room = await AuctionRoom.findById(roomId).lean();
  if (!room) return { autoEnded: false };
  if (room.rules?.auctioneerMode !== 'auto') return { autoEnded: false };
  if (!['main', 'recall'].includes(room.status)) return { autoEnded: false };
  if (room.auction?.poolEntry) return { autoEnded: false };

  const franchises = await Franchise.find({ room: roomId }).select('owner players').lean();
  if (!franchises.length) return { autoEnded: false };

  const claimed = franchises.filter((f) => Boolean(f.owner));
  const targetTeams = claimed.length > 0 ? claimed : franchises;
  const maxSquad = room.rules?.maxSquad || 25;
  const allFilled = targetTeams.every((t) => (t.players?.length || 0) >= maxSquad);

  if (!allFilled) return { autoEnded: false };

  const updated = await transitionRoomPhase(roomId, 'playing-xi', room.organizer, {
    force: true,
    autoCompleted: true
  });
  emitter?.emitRoomState(roomId, 'room:phase', { status: updated.status, autoCompleted: true });
  return { autoEnded: true, room: updated };
}
