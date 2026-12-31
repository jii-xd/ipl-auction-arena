import { AuctionRoom, Franchise } from '../models/index.js';
import { verifyToken } from '../middleware/auth.js';
import { getRoomSnapshot, getSharedRoomSnapshot, personalizeSnapshot } from '../services/roomService.js';

export function attachSocketHandlers(io) {
  const inflightShared = new Map();

  const getCoalescedSharedSnapshot = (roomId) => {
    const key = String(roomId);
    if (!inflightShared.has(key)) {
      const promise = getSharedRoomSnapshot(roomId).finally(() => {
        setTimeout(() => {
          if (inflightShared.get(key) === promise) {
            inflightShared.delete(key);
          }
        }, 80);
      });
      inflightShared.set(key, promise);
    }
    return inflightShared.get(key);
  };

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('Authentication required'));
      const payload = verifyToken(token);
      socket.userId = payload.id;
      socket.userRole = payload.role;
      next();
    } catch {
      next(new Error('Authentication required'));
    }
  });

  io.on('connection', (socket) => {
    socket.on('room:join', async ({ roomId }) => {
      try {
        if (!roomId) return;
        const room = await AuctionRoom.findById(roomId);
        if (!room) return;

        const allowed =
          room.isPublic ||
          room.organizer.equals(socket.userId) ||
          room.members.some((id) => id.equals(socket.userId)) ||
          Boolean(await Franchise.exists({ room: roomId, owner: socket.userId }));

        if (!allowed) {
          socket.emit('room:error', { error: 'Not authorized to join this private room' });
          return;
        }

        const roomKey = String(roomId);
        socket.join(roomKey);
        const snap = await getRoomSnapshot(roomId, socket.userId);
        socket.emit('state', snap);
      } catch (err) {
        socket.emit('room:error', { error: err.message || 'Could not join room' });
      }
    });

    socket.on('state:request', async ({ roomId }) => {
      try {
        if (!roomId || !socket.rooms.has(String(roomId))) return;
        const shared = await getCoalescedSharedSnapshot(roomId);
        socket.emit('state', personalizeSnapshot(shared, socket.userId));
      } catch {
        // Ignore transient disconnect
      }
    });
  });

  return {
    emitRoomState(roomId, event = 'state', payload = null, { fullSync = true } = {}) {
      const key = String(roomId);
      inflightShared.delete(key);
      if (payload) {
        io.to(key).emit(event, payload);
      }
      if (fullSync) {
        io.to(key).emit('state:dirty', { roomId: key, event, at: new Date().toISOString() });
      }
    }
  };
}
