import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { User } from '../models/index.js';
import { signToken } from '../middleware/auth.js';
import { fail } from '../utils/errors.js';

export async function createGuestSession({ name = '', role = 'spectator' } = {}) {
  const cleanName = (name || '').trim() || `Player-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const safeRole = role === 'organizer' ? 'organizer' : 'spectator';
  const email = `guest-${crypto.randomUUID()}@guest.arena.local`;
  const passwordHash = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 6);

  const user = await User.create({
    name: cleanName.slice(0, 80),
    email,
    password: passwordHash,
    role: safeRole
  });

  return {
    token: signToken(user),
    user: sanitizeUser(user)
  };
}

export function sanitizeUser(user) {
  return {
    id: user._id,
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    avatar: user.avatar || '',
    favoriteTeam: user.favoriteTeam || '',
    bio: user.bio || '',
    createdAt: user.createdAt
  };
}

export async function registerUser({ name, email, password, role }) {
  const normalizedEmail = email.toLowerCase().trim();
  const exists = await User.exists({ email: normalizedEmail });
  if (exists) {
    throw fail('An account with this email already exists', 409, 'EMAIL_EXISTS');
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    password: passwordHash,
    role
  });

  return {
    token: signToken(user),
    user: sanitizeUser(user)
  };
}

export async function loginUser({ email, password }) {
  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail });
  if (!user) {
    throw fail('Email or password is incorrect', 401, 'INVALID_CREDENTIALS');
  }

  const matches = await bcrypt.compare(password, user.password);
  if (!matches) {
    throw fail('Email or password is incorrect', 401, 'INVALID_CREDENTIALS');
  }

  return {
    token: signToken(user),
    user: sanitizeUser(user)
  };
}

export async function updateUserProfile(userId, patch) {
  const user = await User.findById(userId);
  if (!user) throw fail('User not found', 404);

  if (patch.name !== undefined) user.name = patch.name;
  if (patch.favoriteTeam !== undefined) user.favoriteTeam = patch.favoriteTeam;
  if (patch.bio !== undefined) user.bio = patch.bio;
  if (patch.avatar !== undefined) user.avatar = patch.avatar;

  if (patch.newPassword) {
    if (!patch.currentPassword) {
      throw fail('Current password is required to set a new password', 400);
    }
    const valid = await bcrypt.compare(patch.currentPassword, user.password);
    if (!valid) {
      throw fail('Current password is incorrect', 400);
    }
    user.password = await bcrypt.hash(patch.newPassword, 12);
  }

  await user.save();
  return sanitizeUser(user);
}
