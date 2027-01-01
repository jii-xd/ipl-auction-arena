import { AuctionRoom, Franchise } from '../models/index.js';
import { verifyToken } from '../middleware/auth.js';
import { acceptBid, respondToRtm, scheduleAutoNextPlayer } from '../services/auctionService.js';
import { checkAndAutoCompleteIfSquadsFull } from '../services/phaseService.js';
import { getRoomSnapshot, getSharedRoomSnapshot, personalizeSnapshot } from '../services/roomService.js';
import { bidSchema, rtmRespondSchema } from '../validators/schemas.js';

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
    socket.on('time:ping', ({ clientSentAt } = {}, ack) => {
      if (typeof ack === 'function') {
        ack({ clientSentAt, serverNow: Date.now() });
      }
    });

    socket.on('room:join', async ({ roomId }) => {
      try {
        if (!roomId) return;
        const room = await AuctionRoom.findById(roomId).select('isPublic organizer members');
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

    // Direct WebSocket bidding path for zero HTTP/CORS overhead and instant broadcast
    socket.on('bid:place', async (payload, ack) => {
      try {
        const roomId = payload?.roomId;
        if (!roomId || !socket.rooms.has(String(roomId))) {
          return typeof ack === 'function'
            ? ack({ ok: false, error: 'Join the auction room before bidding' })
            : undefined;
        }
        const input = bidSchema.parse(payload);
        const team = await Franchise.findOne({ room: roomId, owner: socket.userId }).select('_id').lean();
        if (!team) {
          return typeof ack === 'function'
            ? ack({ ok: false, error: 'Pick an available franchise in this room before bidding' })
            : undefined;
        }

        const result = await acceptBid({
          roomId,
          franchiseId: team._id,
          actorId: socket.userId,
          ...input
        });
        io.to(String(roomId)).emit('auction:bid', result);
        if (typeof ack === 'function') {
          ack({ ok: true, data: result });
        }
      } catch (err) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: err?.message || 'Bid rejected', code: err?.code });
        }
      }
    });

    socket.on('rtm:respond', async (payload, ack) => {
      try {
        const roomId = payload?.roomId;
        if (!roomId || !socket.rooms.has(String(roomId))) {
          return typeof ack === 'function' ? ack({ ok: false, error: 'Join room first' }) : undefined;
        }
        const input = rtmRespondSchema.parse(payload);
        const team = await Franchise.findOne({ room: roomId, owner: socket.userId }).select('_id').lean();
        const result = await respondToRtm(
          roomId,
          { _id: socket.userId, role: socket.userRole },
          team?._id || null,
          input
        );

        if (result?.settled) {
          const roomEmitter = {
            emitRoomState(id, ev, data, opts = { fullSync: true }) {
              if (data) io.to(String(id)).emit(ev, data);
              if (opts?.fullSync) io.to(String(id)).emit('state:dirty', { roomId: String(id), event: ev });
            }
          };
          io.to(String(roomId)).emit('auction:settled', result.settled);
          const rm = await AuctionRoom.findById(roomId).select('rules.auctioneerMode').lean();
          if (rm?.rules?.auctioneerMode === 'auto') {
            const autoCheck = await checkAndAutoCompleteIfSquadsFull(roomId, roomEmitter);
            if (!autoCheck.autoEnded) {
              scheduleAutoNextPlayer(roomId, roomEmitter, 1500);
            }
          }
        } else if (result?.auction) {
          io.to(String(roomId)).emit('auction:rtm-state', {
            auction: result.auction,
            serverNow: Date.now()
          });
        }

        if (typeof ack === 'function') {
          ack({ ok: true, data: result });
        }
      } catch (err) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: err?.message || 'RTM action failed' });
        }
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
