import http from 'node:http';
import { Server } from 'socket.io';
import { createApp } from './app.js';
import { connectDB } from './config/db.js';
import { env } from './config/env.js';
import { syncMasterPlayersCatalog } from './config/samplePlayers.js';
import { Player } from './models/index.js';
import { attachSocketHandlers } from './socket/index.js';
import { startAutoAuctionLoop } from './services/auctionService.js';

if (!env.jwtSecret) {
  throw new Error('Set JWT_SECRET in server/.env (see server/.env.example)');
}

await connectDB(env.mongoUri);
await syncMasterPlayersCatalog(Player);

const emitterRef = { emitRoomState: () => {} };
const app = createApp({ emitter: emitterRef });
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: env.clientOrigin,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    credentials: true
  },
  transports: ['websocket', 'polling'],
  perMessageDeflate: false,
  pingInterval: 10000,
  pingTimeout: 5000
});

const emitter = attachSocketHandlers(io);
emitterRef.emitRoomState = emitter.emitRoomState;
startAutoAuctionLoop(emitter);

server.listen(env.port, () => {
  console.log(`IPL Auction Arena API listening on http://localhost:${env.port}`);
});
