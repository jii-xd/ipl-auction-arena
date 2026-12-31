import { AuctionRoom, Franchise } from '../models/index.js';
import { verifyToken } from '../middleware/auth.js';
import { getRoomSnapshot } from '../services/roomService.js';

export function attachSocketHandlers(io) {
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
        const snap = await getRoomSnapshot(roomId, socket.userId);
        socket.emit('state', snap);
      } catch {
        // Ignore transient disconnect
      }
    });
  });

  return {
    emitRoomState(roomId, event = 'state', payload = null) {
      const key = String(roomId);
      if (payload) {
        io.to(key).emit(event, payload);
      }
      io.to(key).emit('state:dirty', { roomId: key, event, at: new Date().toISOString() });
    }
  };
}
