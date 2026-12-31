import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AuctionRoom, Franchise, User } from '../models/index.js';
import { fail } from '../utils/errors.js';

export function signToken(user) {
  if (!env.jwtSecret) {
    throw new Error('JWT_SECRET is not configured');
  }
  return jwt.sign({ id: user._id, role: user.role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn
  });
}

export function verifyToken(token) {
  if (!env.jwtSecret) {
    throw new Error('JWT_SECRET is not configured');
  }
  return jwt.verify(token, env.jwtSecret);
}

export async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const payload = verifyToken(token);
    const user = await User.findById(payload.id).select('-password');
    if (!user) {
      return res.status(401).json({ error: 'Account no longer exists' });
    }
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Session expired or invalid token. Please sign in again.' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'This action is not permitted for your role' });
    }
    next();
  };
}

export async function requireRoomAccess(req, res, next) {
  try {
    const room = await AuctionRoom.findById(req.params.id).select('-auction.bids -evaluationPrompt');
    if (!room) {
      return next(fail('Auction room not found', 404, 'ROOM_NOT_FOUND'));
    }

    const isOrganizer = req.user.role === 'organizer' && room.organizer.equals(req.user._id);
    const isMember = room.members.some((id) => id.equals(req.user._id));
    const isAssignedOwner = await Franchise.exists({ room: room._id, owner: req.user._id });

    if (!room.isPublic && !isOrganizer && !isMember && !isAssignedOwner) {
      return next(fail('Join this private room with its room code or invitation link first', 403, 'ROOM_FORBIDDEN'));
    }

    req.room = room;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireOrganizer(req, res, next) {
  if (!req.room || !req.room.organizer.equals(req.user._id) || req.user.role !== 'organizer') {
    return res.status(403).json({ error: 'Organizer access required for this room' });
  }
  next();
}
