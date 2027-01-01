import { Router } from 'express';
import { z } from 'zod';
import { AuctionRoom, Franchise } from '../models/index.js';
import { authenticate, requireOrganizer, requireRole, requireRoomAccess } from '../middleware/auth.js';
import { asyncRoute } from '../middleware/errorHandler.js';
import {
  acceptBid,
  autoPickAndStartNextPlayer,
  correctAuctionError,
  executeRTM,
  nominatePlayer,
  pauseAuction,
  respondToRtm,
  resumeAuction,
  scheduleAutoNextPlayer,
  settleCurrentPlayer,
  skipCurrentSet,
  startAuction
} from '../services/auctionService.js';
import { getRoomActivity, recordAudit } from '../services/auditService.js';
import { getEvaluationProviderStatus, listEvaluations, runTeamEvaluation } from '../services/evaluationService.js';
import { checkAndAutoCompleteIfSquadsFull, transitionRoomPhase } from '../services/phaseService.js';
import {
  addPlayersToRoomPool,
  createMasterPlayer,
  importPlayersFromBuffer,
  removePoolEntry,
  reorderPoolEntries,
  updatePoolEntry
} from '../services/playerService.js';
import { listPlayingXIs, submitPlayingXI } from '../services/playingXIService.js';
import { loadPreviousSquads, lockAllRetentions, submitRetention } from '../services/retentionService.js';
import {
  assignFranchiseOwner,
  claimFranchise,
  createFranchise,
  createRoom,
  enterRoomByName,
  getRoomSnapshot,
  joinRoom,
  listPublicRooms,
  listRoomsForUser,
  releaseFranchise,
  updateRoomRules
} from '../services/roomService.js';
import { getFranchiseTransactions, getRoomStatistics } from '../services/statsService.js';
import { decideTrade, proposeTrade } from '../services/tradeService.js';
import {
  bulkUpdateUnsoldDecisions,
  listUnsoldPool,
  moveMainPoolToUnsold,
  updateUnsoldDecision
} from '../services/unsoldService.js';
import { fail } from '../utils/errors.js';
import {
  addToPoolSchema,
  assignOwnerSchema,
  bidSchema,
  bulkUnsoldDecisionSchema,
  correctionSchema,
  createFranchiseSchema,
  createRoomSchema,
  joinRoomSchema,
  masterPlayerSchema,
  movePoolToUnsoldSchema,
  nominateSchema,
  proposeTradeSchema,
  reorderPoolSchema,
  roomRulesPatchSchema,
  rtmRespondSchema,
  runEvaluationSchema,
  settleSchema,
  submitRetentionSchema,
  submitXISchema,
  tradeDecisionSchema,
  unsoldDecisionSchema,
  updatePoolEntrySchema
} from '../validators/schemas.js';

export function createRoomRouter(emitter) {
  const router = Router();

  const notifyRoom = (roomId, event, payload = null, options = { fullSync: true }) => {
    emitter?.emitRoomState(roomId, event, payload, options);
  };

  router.get(
    '/public',
    asyncRoute(async (_req, res) => {
      const rooms = await listPublicRooms();
      res.json(rooms);
    })
  );

  router.get(
    '/',
    authenticate,
    asyncRoute(async (req, res) => {
      const rooms = await listRoomsForUser(req.user);
      res.json(rooms);
    })
  );

  router.post(
    '/',
    authenticate,
    requireRole('organizer'),
    asyncRoute(async (req, res) => {
      const input = createRoomSchema.parse(req.body);
      const room = await createRoom({ ...input, organizerId: req.user._id });
      res.status(201).json(room);
    })
  );

  router.post(
    '/join',
    authenticate,
    asyncRoute(async (req, res) => {
      const input = joinRoomSchema.parse(req.body);
      if (!input.code && !input.inviteToken) {
        throw fail('Provide a room code or invitation token', 400);
      }
      const room = await joinRoom({ ...input, userId: req.user._id });
      res.json(room);
    })
  );

  router.post(
    '/enter',
    asyncRoute(async (req, res) => {
      const input = z
        .object({
          name: z.string().trim().min(2).max(80),
          code: z.string().trim().min(4).max(12).optional(),
          inviteToken: z.string().trim().min(6).max(64).optional(),
          roomId: z.string().optional()
        })
        .parse(req.body || {});
      if (!input.code && !input.inviteToken && !input.roomId) {
        throw fail('Provide a room code, invitation token, or room ID', 400);
      }
      const result = await enterRoomByName(input);
      res.json(result);
    })
  );

  router.get(
    '/:id',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const snap = await getRoomSnapshot(req.room._id, req.user._id);
      res.json(snap);
    })
  );

  router.patch(
    '/:id/rules',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const patch = roomRulesPatchSchema.parse(req.body);
      const room = await updateRoomRules(req.room._id, patch, req.user._id);
      notifyRoom(req.room._id, 'room:rules', room.rules);
      res.json(room);
    })
  );

  // Franchises
  router.post(
    '/:id/franchises',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const input = createFranchiseSchema.parse(req.body);
      const franchise = await createFranchise(req.room._id, input, req.user._id);
      notifyRoom(req.room._id, 'franchise:updated', { franchiseId: franchise._id });
      res.status(201).json(franchise);
    })
  );

  router.put(
    '/:id/franchises/:franchiseId/owner',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const { email } = assignOwnerSchema.parse(req.body);
      const franchise = await assignFranchiseOwner(req.room._id, req.params.franchiseId, email, req.user._id);
      notifyRoom(req.room._id, 'franchise:updated', { franchiseId: franchise._id });
      res.json(franchise);
    })
  );

  router.post(
    '/:id/franchises/:franchiseId/claim',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const franchise = await claimFranchise(req.room._id, req.params.franchiseId, req.user._id, req.user.name);
      notifyRoom(req.room._id, 'franchise:updated', { franchiseId: franchise._id });
      res.json(franchise);
    })
  );

  router.post(
    '/:id/franchises/:franchiseId/release',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const franchise = await releaseFranchise(req.room._id, req.params.franchiseId, req.user);
      notifyRoom(req.room._id, 'franchise:updated', { franchiseId: franchise._id });
      res.json(franchise);
    })
  );

  // Room Auction Pool management
  router.post(
    '/:id/players',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const input = masterPlayerSchema
        .extend({
          basePrice: z.number().int().positive().optional(),
          set: z.string().trim().min(1).max(60).optional()
        })
        .parse(req.body);

      const master = await createMasterPlayer(
        { ...input, defaultBasePrice: input.basePrice || input.defaultBasePrice || 2_000_000, defaultSet: input.set || input.defaultSet },
        req.user._id
      );
      const added = await addPlayersToRoomPool(
        req.room._id,
        {
          playerIds: [String(master._id)],
          set: input.set || master.defaultSet,
          basePrice: input.basePrice || master.defaultBasePrice,
          previousFranchise: input.previousFranchise
        },
        req.user._id
      );
      notifyRoom(req.room._id, 'pool:updated');
      res.status(201).json({ master, added });
    })
  );

  router.post(
    '/:id/pool/add',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const input = addToPoolSchema.parse(req.body);
      const result = await addPlayersToRoomPool(req.room._id, input, req.user._id);
      notifyRoom(req.room._id, 'pool:updated');
      res.status(201).json(result);
    })
  );

  router.post(
    '/:id/pool/import',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const { filename = 'players.csv', contentBase64, csvText } = req.body || {};
      const buffer = contentBase64 ? Buffer.from(contentBase64, 'base64') : null;
      const result = await importPlayersFromBuffer({
        buffer,
        filename,
        text: csvText,
        userId: req.user._id,
        roomId: req.room._id
      });
      notifyRoom(req.room._id, 'pool:updated');
      res.status(201).json(result);
    })
  );

  router.patch(
    '/:id/pool/:poolEntryId',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const patch = updatePoolEntrySchema.parse(req.body);
      const entry = await updatePoolEntry(req.room._id, req.params.poolEntryId, patch, req.user._id);
      notifyRoom(req.room._id, 'pool:updated');
      res.json(entry);
    })
  );

  router.delete(
    '/:id/pool/:poolEntryId',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const result = await removePoolEntry(req.room._id, req.params.poolEntryId, req.user._id);
      notifyRoom(req.room._id, 'pool:updated');
      res.json(result);
    })
  );

  router.post(
    '/:id/pool/reorder',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const { orderedIds } = reorderPoolSchema.parse(req.body);
      const result = await reorderPoolEntries(req.room._id, orderedIds, req.user._id);
      notifyRoom(req.room._id, 'pool:updated');
      res.json(result);
    })
  );

  router.post(
    '/:id/pool/skip-set',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const result = await skipCurrentSet(req.room._id, req.user._id);
      if (req.room.rules?.auctioneerMode === 'auto' && req.room.status === 'main') {
        await autoPickAndStartNextPlayer(req.room._id, req.user._id);
      }
      notifyRoom(req.room._id, 'pool:set-skipped', result);
      res.json(result);
    })
  );

  // Retention workflow
  router.post(
    '/:id/retention/load-squads',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const result = await loadPreviousSquads(req.room._id, req.user._id);
      notifyRoom(req.room._id, 'retention:updated', result);
      res.json(result);
    })
  );

  router.post(
    '/:id/retention',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const input = submitRetentionSchema.parse(req.body);
      const isOrg = req.user.role === 'organizer' && req.room.organizer.equals(req.user._id);
      let targetFranchiseId = input.franchiseId;

      if (!isOrg) {
        const team = await Franchise.findOne({ room: req.room._id, owner: req.user._id });
        if (!team) throw fail('Only an assigned franchise owner or organizer can submit retentions', 403);
        if (targetFranchiseId && String(targetFranchiseId) !== String(team._id)) {
          throw fail('You can only manage retentions for your own franchise', 403);
        }
        targetFranchiseId = String(team._id);
      } else if (!targetFranchiseId) {
        throw fail('Organizer must specify franchiseId', 400);
      }

      const result = await submitRetention({
        roomId: req.room._id,
        franchiseId: targetFranchiseId,
        playerIds: input.playerIds,
        actorId: req.user._id,
        actorRole: isOrg ? 'organizer' : 'owner'
      });
      notifyRoom(req.room._id, 'retention:updated', { franchiseId: targetFranchiseId });
      res.json(result);
    })
  );

  router.post(
    '/:id/retention/lock',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const result = await lockAllRetentions(req.room._id, req.user._id);
      notifyRoom(req.room._id, 'retention:locked', result);
      res.json(result);
    })
  );

  // Live Auction Engine
  router.post(
    '/:id/nominate',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const { poolEntryId } = nominateSchema.parse(req.body);
      const result = await nominatePlayer(req.room._id, poolEntryId, req.user._id);
      notifyRoom(
        req.room._id,
        'auction:nominated',
        { auction: result.auction, serverNow: Date.now() },
        { fullSync: false }
      );
      res.json(result);
    })
  );

  router.post(
    '/:id/auction/start',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const drewNewAutoPlayer = req.room.rules?.auctioneerMode === 'auto' && !req.room.auction?.poolEntry;
      const auction = await startAuction(req.room._id, req.user._id);
      const serverNow = Date.now();
      if (drewNewAutoPlayer) {
        notifyRoom(
          req.room._id,
          'auction:nominated',
          { auction, serverNow, auto: true },
          { fullSync: false }
        );
      } else {
        notifyRoom(
          req.room._id,
          'auction:state',
          {
            state: 'live',
            startedAt: auction.startedAt,
            endsAt: auction.endsAt,
            remainingMs: auction.remainingMs,
            serverNow
          },
          { fullSync: false }
        );
      }
      res.json(auction);
    })
  );

  router.post(
    '/:id/auction/pause',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const auction = await pauseAuction(req.room._id, req.user._id);
      notifyRoom(
        req.room._id,
        'auction:state',
        { state: 'paused', endsAt: null, remainingMs: auction.remainingMs, serverNow: Date.now() },
        { fullSync: false }
      );
      res.json(auction);
    })
  );

  router.post(
    '/:id/auction/resume',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const auction = await resumeAuction(req.room._id, req.user._id);
      notifyRoom(
        req.room._id,
        'auction:state',
        {
          state: 'live',
          startedAt: auction.startedAt,
          endsAt: auction.endsAt,
          remainingMs: auction.remainingMs,
          serverNow: Date.now()
        },
        { fullSync: false }
      );
      res.json(auction);
    })
  );

  router.post(
    '/:id/bids',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const input = bidSchema.parse(req.body);
      const team = await Franchise.findOne({ room: req.room._id, owner: req.user._id }).select('_id').lean();
      if (!team) throw fail('Pick an available franchise in this room before bidding', 403);

      const result = await acceptBid({
        roomId: req.room._id,
        franchiseId: team._id,
        actorId: req.user._id,
        ...input
      });
      notifyRoom(req.room._id, 'auction:bid', result, { fullSync: false });
      res.json(result);
    })
  );

  router.post(
    '/:id/auction/settle',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const input = settleSchema.parse(req.body);
      const result = await settleCurrentPlayer(req.room._id, req.user._id, input);
      if (result?.pendingRtm) {
        notifyRoom(
          req.room._id,
          'auction:rtm-state',
          { auction: result.auction, serverNow: Date.now() },
          { fullSync: false }
        );
        return res.json(result);
      }
      notifyRoom(req.room._id, 'auction:settled', result, { fullSync: false });
      if (req.room.rules?.auctioneerMode === 'auto') {
        const autoCheck = await checkAndAutoCompleteIfSquadsFull(req.room._id, emitter);
        if (!autoCheck.autoEnded) {
          scheduleAutoNextPlayer(req.room._id, emitter, 1500);
        }
      }
      res.json(result);
    })
  );

  router.post(
    '/:id/auction/rtm-respond',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const input = rtmRespondSchema.parse(req.body);
      const team = await Franchise.findOne({ room: req.room._id, owner: req.user._id }).select('_id').lean();
      const result = await respondToRtm(req.room._id, req.user, team?._id || null, input);

      if (result?.settled) {
        notifyRoom(req.room._id, 'auction:settled', result.settled, { fullSync: false });
        if (req.room.rules?.auctioneerMode === 'auto') {
          const autoCheck = await checkAndAutoCompleteIfSquadsFull(req.room._id, emitter);
          if (!autoCheck.autoEnded) {
            scheduleAutoNextPlayer(req.room._id, emitter, 1500);
          }
        }
      } else if (result?.auction) {
        notifyRoom(
          req.room._id,
          'auction:rtm-state',
          { auction: result.auction, serverNow: Date.now() },
          { fullSync: false }
        );
      }
      res.json(result);
    })
  );

  router.post(
    '/:id/auction/rtm',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const isOrg = req.user.role === 'organizer' && req.room.organizer.equals(req.user._id);
      let targetFranchiseId = req.body?.franchiseId;
      if (!isOrg) {
        const team = await Franchise.findOne({ room: req.room._id, owner: req.user._id }).select('_id').lean();
        if (!team) throw fail('Pick a franchise before using RTM', 403);
        targetFranchiseId = team._id;
      } else if (!targetFranchiseId) {
        throw fail('Organizer must specify franchiseId for RTM', 400);
      }
      const result = await executeRTM(req.room._id, targetFranchiseId, req.user._id);
      notifyRoom(req.room._id, 'auction:settled', result, { fullSync: false });
      if (req.room.rules?.auctioneerMode === 'auto') {
        const autoCheck = await checkAndAutoCompleteIfSquadsFull(req.room._id, emitter);
        if (!autoCheck.autoEnded) {
          scheduleAutoNextPlayer(req.room._id, emitter, 1500);
        }
      }
      res.json(result);
    })
  );

  router.post(
    '/:id/auction/correct',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const input = correctionSchema.parse(req.body);
      const result = await correctAuctionError(req.room._id, req.user._id, input);
      notifyRoom(req.room._id, 'auction:corrected', result);
      res.json(result);
    })
  );

  // Unsold Pool & Recall Decisions
  router.get(
    '/:id/unsold',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const items = await listUnsoldPool(req.room._id, req.query);
      res.json(items);
    })
  );

  router.patch(
    '/:id/unsold/:poolEntryId',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const input = unsoldDecisionSchema.parse(req.body);
      const updated = await updateUnsoldDecision(req.room._id, req.params.poolEntryId, input, req.user._id);
      notifyRoom(req.room._id, 'unsold:updated', { poolEntryId: req.params.poolEntryId });
      res.json(updated);
    })
  );

  router.post(
    '/:id/unsold/move-pool',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const input = movePoolToUnsoldSchema.parse(req.body || {});
      const result = await moveMainPoolToUnsold(req.room._id, req.user._id, input);
      notifyRoom(req.room._id, 'unsold:updated', result);
      res.json(result);
    })
  );

  router.post(
    '/:id/unsold/bulk',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const input = bulkUnsoldDecisionSchema.parse(req.body);
      const result = await bulkUpdateUnsoldDecisions(req.room._id, req.user._id, input);
      notifyRoom(req.room._id, 'unsold:updated', result);
      res.json(result);
    })
  );

  // Phase transitions
  router.post(
    '/:id/transitions/:phase',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const force = Boolean(req.body?.force);
      const room = await transitionRoomPhase(req.room._id, req.params.phase, req.user._id, { force });
      if (room.rules?.auctioneerMode === 'auto' && (room.status === 'main' || room.status === 'recall')) {
        await autoPickAndStartNextPlayer(room._id, req.user._id);
      }
      notifyRoom(req.room._id, 'room:phase', { status: room.status });
      res.json(room);
    })
  );

  // Trading
  router.post(
    '/:id/trades',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const input = proposeTradeSchema.parse(req.body);
      const team = await Franchise.findOne({ room: req.room._id, owner: req.user._id });
      if (!team) throw fail('Pick a franchise in this room before proposing trades', 403);
      const trade = await proposeTrade({
        roomId: req.room._id,
        fromFranchiseId: team._id,
        input,
        actorId: req.user._id
      });
      notifyRoom(req.room._id, 'trade:updated', { tradeId: trade._id, status: trade.status });
      res.status(201).json(trade);
    })
  );

  router.post(
    '/:id/trades/:tradeId/decide',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const { decision, reason } = tradeDecisionSchema.parse(req.body);
      const team = await Franchise.findOne({ room: req.room._id, owner: req.user._id });
      const trade = await decideTrade({
        roomId: req.room._id,
        tradeId: req.params.tradeId,
        decision,
        reason,
        actor: req.user,
        actorFranchiseId: team?._id || null
      });
      notifyRoom(req.room._id, 'trade:updated', { tradeId: trade._id, status: trade.status });
      res.json(trade);
    })
  );

  // Playing XI
  router.post(
    '/:id/playing-xi',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const input = submitXISchema.parse(req.body);
      const team = await Franchise.findOne({ room: req.room._id, owner: req.user._id });
      if (!team) throw fail('Pick a franchise in this room before submitting Playing XI', 403);
      const xi = await submitPlayingXI({
        roomId: req.room._id,
        franchiseId: team._id,
        actorId: req.user._id,
        ...input
      });
      notifyRoom(req.room._id, 'xi:submitted', { franchiseId: team._id });
      res.json(xi);
    })
  );

  router.get(
    '/:id/playing-xi',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const xis = await listPlayingXIs(req.room._id);
      res.json(xis);
    })
  );

  // Stats, Purse Transactions, Audit Activity
  router.get(
    '/:id/stats',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const stats = await getRoomStatistics(req.room._id);
      res.json(stats);
    })
  );

  router.get(
    '/:id/transactions',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const txns = await getFranchiseTransactions(req.room._id, req.query.franchiseId || null);
      res.json(txns);
    })
  );

  router.get(
    '/:id/activity',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const activity = await getRoomActivity(req.room._id, Number(req.query.limit || 100));
      res.json(activity);
    })
  );

  // AI Team Evaluation
  router.post(
    '/:id/evaluation-prompt',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const prompt = z.string().trim().min(5).max(12000).parse(req.body.prompt);
      await AuctionRoom.updateOne({ _id: req.room._id }, { $set: { evaluationPrompt: prompt } });
      await recordAudit({
        room: req.room._id,
        actor: req.user._id,
        actorRole: 'organizer',
        action: 'evaluation.prompt-saved'
      });
      res.json({ prompt });
    })
  );

  router.post(
    '/:id/evaluations/run',
    authenticate,
    requireRoomAccess,
    requireOrganizer,
    asyncRoute(async (req, res) => {
      const input = runEvaluationSchema.parse(req.body);
      const evaluation = await runTeamEvaluation({
        roomId: req.room._id,
        actorId: req.user._id,
        ...input
      });
      notifyRoom(req.room._id, 'evaluation:created', { evaluationId: evaluation._id });
      res.status(201).json(evaluation);
    })
  );

  router.get(
    '/:id/evaluations/config',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (_req, res) => {
      const cfg = await getEvaluationProviderStatus();
      res.json(cfg);
    })
  );

  router.get(
    '/:id/evaluations',
    authenticate,
    requireRoomAccess,
    asyncRoute(async (req, res) => {
      const list = await listEvaluations(req.room._id);
      res.json(list);
    })
  );

  return router;
}
