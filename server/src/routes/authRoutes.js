import { z } from 'zod';
import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { asyncRoute } from '../middleware/errorHandler.js';
import { createGuestSession, loginUser, registerUser, sanitizeUser, updateUserProfile } from '../services/authService.js';
import { loginSchema, registerSchema, updateProfileSchema } from '../validators/schemas.js';

const router = Router();

router.post(
  '/guest',
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().max(80).optional(),
        role: z.enum(['organizer', 'spectator']).default('spectator')
      })
      .parse(req.body || {});
    const result = await createGuestSession(input);
    res.status(201).json(result);
  })
);

router.post(
  '/register',
  asyncRoute(async (req, res) => {
    const input = registerSchema.parse(req.body);
    const result = await registerUser(input);
    res.status(201).json(result);
  })
);

router.post(
  '/login',
  asyncRoute(async (req, res) => {
    const input = loginSchema.parse(req.body);
    const result = await loginUser(input);
    res.json(result);
  })
);

router.get('/me', authenticate, (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
});

router.patch(
  '/me',
  authenticate,
  asyncRoute(async (req, res) => {
    const patch = updateProfileSchema.parse(req.body);
    const user = await updateUserProfile(req.user._id, patch);
    res.json({ user });
  })
);

export default router;
