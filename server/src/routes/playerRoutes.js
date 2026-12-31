import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncRoute } from '../middleware/errorHandler.js';
import {
  createMasterPlayer,
  deleteMasterPlayer,
  getPlayerDetail,
  importPlayersFromBuffer,
  listMasterPlayers,
  updateMasterPlayer
} from '../services/playerService.js';
import { masterPlayerSchema } from '../validators/schemas.js';

const router = Router();

router.get(
  '/',
  authenticate,
  asyncRoute(async (req, res) => {
    const players = await listMasterPlayers(req.query);
    res.json(players);
  })
);

router.get(
  '/:playerId',
  authenticate,
  asyncRoute(async (req, res) => {
    const detail = await getPlayerDetail(req.params.playerId, req.query.roomId || null);
    res.json(detail);
  })
);

router.post(
  '/',
  authenticate,
  requireRole('organizer'),
  asyncRoute(async (req, res) => {
    const input = masterPlayerSchema.parse(req.body);
    const player = await createMasterPlayer(input, req.user._id);
    res.status(201).json(player);
  })
);

router.patch(
  '/:playerId',
  authenticate,
  requireRole('organizer'),
  asyncRoute(async (req, res) => {
    const patch = masterPlayerSchema.partial().parse(req.body);
    const player = await updateMasterPlayer(req.params.playerId, patch);
    res.json(player);
  })
);

router.delete(
  '/:playerId',
  authenticate,
  requireRole('organizer'),
  asyncRoute(async (req, res) => {
    const result = await deleteMasterPlayer(req.params.playerId);
    res.json(result);
  })
);

router.post(
  '/import',
  authenticate,
  requireRole('organizer'),
  asyncRoute(async (req, res) => {
    const { filename = 'players.csv', contentBase64, csvText, roomId } = req.body || {};
    const buffer = contentBase64 ? Buffer.from(contentBase64, 'base64') : null;
    const result = await importPlayersFromBuffer({
      buffer,
      filename,
      text: csvText,
      userId: req.user._id,
      roomId: roomId || null
    });
    res.status(201).json(result);
  })
);

export default router;
