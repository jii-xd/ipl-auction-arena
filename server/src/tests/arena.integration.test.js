import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Server as SocketIOServer } from 'socket.io';
import { io as ioClient } from '../../../client/node_modules/socket.io-client/build/esm/index.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { env } from '../config/env.js';
import { CRORE, LAKH } from '../config/constants.js';
import { nextNormalBid } from '../utils/currency.js';
import { createApp } from '../app.js';
import { attachSocketHandlers } from '../socket/index.js';
import {
  AuctionPool,
  AuctionRoom,
  AuctionSession,
  AuditLog,
  Bid,
  Franchise,
  Player,
  PlayingXI,
  PurseTransaction,
  Retention,
  TeamEvaluation,
  Trade,
  UnsoldPlayer,
  User
} from '../models/index.js';

env.jwtSecret = env.jwtSecret || 'test-secret-ipl-auction-arena-key';
const testDbUri = 'mongodb://127.0.0.1:27017/ipl-auction-arena-test';

let server;
let ioServer;
let baseUrl;
let socketBaseUrl;

async function req(path, { method = 'GET', token = null, body = undefined } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

before(async () => {
  await connectDB(testDbUri);
  await Promise.all([
    User.deleteMany({}),
    AuctionRoom.deleteMany({}),
    Franchise.deleteMany({}),
    Player.deleteMany({}),
    AuctionPool.deleteMany({}),
    Retention.deleteMany({}),
    AuctionSession.deleteMany({}),
    Bid.deleteMany({}),
    UnsoldPlayer.deleteMany({}),
    Trade.deleteMany({}),
    PurseTransaction.deleteMany({}),
    PlayingXI.deleteMany({}),
    TeamEvaluation.deleteMany({}),
    AuditLog.deleteMany({})
  ]);

  const emitterRef = { emitRoomState: () => { } };
  const app = createApp({ emitter: emitterRef });
  server = http.createServer(app);
  ioServer = new SocketIOServer(server, {
    transports: ['websocket', 'polling'],
    perMessageDeflate: false
  });
  const emitter = attachSocketHandlers(ioServer);
  emitterRef.emitRoomState = emitter.emitRoomState;

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}/api`;
  socketBaseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (ioServer) await new Promise((resolve) => ioServer.close(resolve));
  else if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.connection.dropDatabase();
  await disconnectDB();
});

test('full end-to-end auction, auth, isolation, bidding, retention, trades, unsold recall, completion & XI validation', async () => {
  // 1. Register Organizer, 2 Owners, 1 Spectator
  const orgRes = await req('/auth/register', {
    method: 'POST',
    body: { name: 'Test Org', email: 'org@test.local', password: 'Password123!', role: 'organizer' }
  });
  assert.equal(orgRes.status, 201);
  const orgToken = orgRes.data.token;

  const owner1Res = await req('/auth/register', {
    method: 'POST',
    body: { name: 'Owner One', email: 'o1@test.local', password: 'Password123!', role: 'owner' }
  });
  const owner2Res = await req('/auth/register', {
    method: 'POST',
    body: { name: 'Owner Two', email: 'o2@test.local', password: 'Password123!', role: 'owner' }
  });
  const specRes = await req('/auth/register', {
    method: 'POST',
    body: { name: 'Spectator', email: 'spec@test.local', password: 'Password123!', role: 'spectator' }
  });
  const o1Token = owner1Res.data.token;
  const o2Token = owner2Res.data.token;
  const specToken = specRes.data.token;

  // 2. Role authorization & Private Room Isolation
  const ownerCreateAttempt = await req('/rooms', {
    method: 'POST',
    token: o1Token,
    body: { name: 'Unauthorized Room', isPublic: true }
  });
  assert.equal(ownerCreateAttempt.status, 403);

  const roomARes = await req('/rooms', {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Private Test Arena',
      isPublic: false,
      rules: { initialPurse: 150 * CRORE, minSquad: 11, maxSquad: 25, maxOverseas: 8 }
    }
  });
  assert.equal(roomARes.status, 201);
  const roomA = roomARes.data;

  // Private room access denied before joining
  const deniedSnap = await req(`/rooms/${roomA._id}`, { token: specToken });
  assert.equal(deniedSnap.status, 403);

  // Join via room code
  const joined = await req('/rooms/join', {
    method: 'POST',
    token: specToken,
    body: { code: roomA.code }
  });
  assert.equal(joined.status, 200);
  const allowedSnap = await req(`/rooms/${roomA._id}`, { token: specToken });
  assert.equal(allowedSnap.status, 200);

  // Room B isolation check
  const roomBRes = await req('/rooms', {
    method: 'POST',
    token: orgToken,
    body: { name: 'Second Isolated Room', isPublic: false }
  });
  const roomB = roomBRes.data;
  const isolatedCheck = await req(`/rooms/${roomB._id}`, { token: specToken });
  assert.equal(isolatedCheck.status, 403);

  // 3. Create 2 Franchises in Room A
  const f1Res = await req(`/rooms/${roomA._id}/franchises`, {
    method: 'POST',
    token: orgToken,
    body: { name: 'Chennai Kings', shortName: 'CK', ownerEmail: 'o1@test.local' }
  });
  const f2Res = await req(`/rooms/${roomA._id}/franchises`, {
    method: 'POST',
    token: orgToken,
    body: { name: 'Mumbai Stars', shortName: 'MS', ownerEmail: 'o2@test.local' }
  });
  assert.equal(f1Res.status, 201);
  assert.equal(f2Res.status, 201);
  const f1 = f1Res.data;
  const f2 = f2Res.data;

  // 4. Add Players (Retention candidates + Auction pool + Overseas + Uncapped)
  const addPlayer = async (payload) => {
    const res = await req(`/rooms/${roomA._id}/players`, {
      method: 'POST',
      token: orgToken,
      body: payload
    });
    assert.equal(res.status, 201);
    return res.data.added;
  };

  // Create 2 retention players for CK (1 capped, 1 uncapped)
  await addPlayer({ name: 'CK Star', role: 'Batter', nationality: 'India', capped: true, basePrice: 2 * CRORE, previousFranchise: 'CK' });
  await addPlayer({ name: 'CK Rookie', role: 'Fast bowler', nationality: 'India', capped: false, basePrice: 30 * LAKH, previousFranchise: 'CK' });
  // Create 1 overseas player + 2 Indian auction players
  await addPlayer({ name: 'OS Blaster', role: 'All-rounder', nationality: 'Australia', overseas: true, capped: true, basePrice: 95 * LAKH });
  await addPlayer({ name: 'Unsold Included', role: 'Spinner', nationality: 'India', capped: true, basePrice: 50 * LAKH });
  await addPlayer({ name: 'Unsold Excluded', role: 'Wicketkeeper', nationality: 'India', capped: true, basePrice: 50 * LAKH });

  // Load previous squads & submit retention for CK (18 Cr + 4 Cr = 22 Cr)
  const loadSq = await req(`/rooms/${roomA._id}/retention/load-squads`, { method: 'POST', token: orgToken });
  assert.equal(loadSq.status, 200);

  let snap = (await req(`/rooms/${roomA._id}`, { token: orgToken })).data;
  const ckStar = snap.players.find((p) => p.name === 'CK Star');
  const ckRookie = snap.players.find((p) => p.name === 'CK Rookie');

  const retRes = await req(`/rooms/${roomA._id}/retention`, {
    method: 'POST',
    token: o1Token,
    body: { playerIds: [ckStar._id, ckRookie._id] }
  });
  assert.equal(retRes.status, 200);
  assert.equal(retRes.data.totalCost, 22 * CRORE);

  const lockRes = await req(`/rooms/${roomA._id}/retention/lock`, { method: 'POST', token: orgToken });
  assert.equal(lockRes.status, 200);

  // Open Main Auction
  const mainRes = await req(`/rooms/${roomA._id}/transitions/main`, { method: 'POST', token: orgToken });
  assert.equal(mainRes.status, 200);

  // Verify retained player cannot be nominated
  const retainedNom = await req(`/rooms/${roomA._id}/nominate`, {
    method: 'POST',
    token: orgToken,
    body: { poolEntryId: ckStar._id }
  });
  assert.equal(retainedNom.status, 400);

  // 5. Nominate OS Blaster (base 95L) -> Start Bidding
  snap = (await req(`/rooms/${roomA._id}`, { token: orgToken })).data;
  const osBlaster = snap.players.find((p) => p.name === 'OS Blaster');
  assert.equal((await req(`/rooms/${roomA._id}/nominate`, { method: 'POST', token: orgToken, body: { poolEntryId: osBlaster._id } })).status, 200);
  assert.equal((await req(`/rooms/${roomA._id}/auction/start`, { method: 'POST', token: orgToken })).status, 200);

  // Spectator cannot bid
  const specBid = await req(`/rooms/${roomA._id}/bids`, {
    method: 'POST',
    token: specToken,
    body: { playerId: osBlaster.playerId, amount: 95 * LAKH, requestId: crypto.randomUUID() }
  });
  assert.equal(specBid.status, 403);

  // Opening bid at 95L by MS
  const openBid = await req(`/rooms/${roomA._id}/bids`, {
    method: 'POST',
    token: o2Token,
    body: { playerId: osBlaster.playerId, amount: 95 * LAKH, requestId: crypto.randomUUID() }
  });
  assert.equal(openBid.status, 200);

  // Simultaneous bidding race at ₹1 Cr: CK and MS both send 1 Cr concurrently -> ONLY 1 succeeds!
  const [race1, race2] = await Promise.all([
    req(`/rooms/${roomA._id}/bids`, {
      method: 'POST',
      token: o1Token,
      body: { playerId: osBlaster.playerId, amount: 1 * CRORE, requestId: crypto.randomUUID() }
    }),
    req(`/rooms/${roomA._id}/bids`, {
      method: 'POST',
      token: o2Token,
      body: { playerId: osBlaster.playerId, amount: 1 * CRORE, requestId: crypto.randomUUID() }
    })
  ]);
  const statuses = [race1.status, race2.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  // Quick Bid +₹2 Cr (from ₹1 Cr -> ₹3 Cr)
  const winnerIsO1 = race1.status === 200;
  const nextBidderToken = winnerIsO1 ? o2Token : o1Token;
  const qBid = await req(`/rooms/${roomA._id}/bids`, {
    method: 'POST',
    token: nextBidderToken,
    body: { playerId: osBlaster.playerId, amount: 3 * CRORE, quick: true, requestId: crypto.randomUUID() }
  });
  assert.equal(qBid.status, 200);
  assert.equal(qBid.data.price, 3 * CRORE);

  // Insufficient purse rejection (attempting invalid or disabled quick bid / huge jump)
  const badQuick = await req(`/rooms/${roomA._id}/bids`, {
    method: 'POST',
    token: winnerIsO1 ? o1Token : o2Token,
    body: { playerId: osBlaster.playerId, amount: 200 * CRORE, quick: true, requestId: crypto.randomUUID() }
  });
  assert.equal(badQuick.status, 409);

  // Settle OS Blaster SOLD
  const soldRes = await req(`/rooms/${roomA._id}/auction/settle`, {
    method: 'POST',
    token: orgToken,
    body: { outcome: 'sold' }
  });
  assert.equal(soldRes.status, 200);
  assert.equal(soldRes.data.outcome, 'sold');

  // 6. Unsold Pool & Single Recall Round Enforcement
  const unsoldInc = snap.players.find((p) => p.name === 'Unsold Included');
  const unsoldExc = snap.players.find((p) => p.name === 'Unsold Excluded');

  await req(`/rooms/${roomA._id}/nominate`, { method: 'POST', token: orgToken, body: { poolEntryId: unsoldInc._id } });
  await req(`/rooms/${roomA._id}/auction/start`, { method: 'POST', token: orgToken });
  await req(`/rooms/${roomA._id}/auction/settle`, { method: 'POST', token: orgToken, body: { outcome: 'unsold', addToUnsold: true } });

  await req(`/rooms/${roomA._id}/nominate`, { method: 'POST', token: orgToken, body: { poolEntryId: unsoldExc._id } });
  await req(`/rooms/${roomA._id}/auction/start`, { method: 'POST', token: orgToken });
  await req(`/rooms/${roomA._id}/auction/settle`, { method: 'POST', token: orgToken, body: { outcome: 'unsold', addToUnsold: false } });

  // Open Single Recall Round
  const recallOpen = await req(`/rooms/${roomA._id}/transitions/recall`, { method: 'POST', token: orgToken });
  assert.equal(recallOpen.status, 200);

  // Excluded unsold player cannot be nominated in recall
  const excludedNom = await req(`/rooms/${roomA._id}/nominate`, { method: 'POST', token: orgToken, body: { poolEntryId: unsoldExc._id } });
  assert.equal(excludedNom.status, 400);

  // Included unsold player CAN be nominated in recall
  const includedNom = await req(`/rooms/${roomA._id}/nominate`, { method: 'POST', token: orgToken, body: { poolEntryId: unsoldInc._id } });
  assert.equal(includedNom.status, 200);
  await req(`/rooms/${roomA._id}/auction/start`, { method: 'POST', token: orgToken });
  await req(`/rooms/${roomA._id}/bids`, {
    method: 'POST',
    token: o1Token,
    body: { playerId: unsoldInc.playerId, amount: 50 * LAKH, requestId: crypto.randomUUID() }
  });
  await req(`/rooms/${roomA._id}/auction/settle`, { method: 'POST', token: orgToken, body: { outcome: 'sold' } });

  // Close recall round
  assert.equal((await req(`/rooms/${roomA._id}/transitions/close-recall`, { method: 'POST', token: orgToken })).status, 200);

  // Verify no second recall round allowed
  const secondRecall = await req(`/rooms/${roomA._id}/transitions/recall`, { method: 'POST', token: orgToken });
  assert.equal(secondRecall.status, 400);

  // 7. Trading: Propose player-plus-cash trade (CK sends CK Rookie + ₹1 Cr to MS for OS Blaster if owned by MS, or vice versa)
  snap = (await req(`/rooms/${roomA._id}`, { token: orgToken })).data;
  const f1After = snap.franchises.find((f) => f._id === f1._id);
  const f2After = snap.franchises.find((f) => f._id === f2._id);

  // Ensure both teams have at least 1 player for trade test
  if (f2After.players.length > 0 && f1After.players.length > 0) {
    const tradeRes = await req(`/rooms/${roomA._id}/trades`, {
      method: 'POST',
      token: o1Token,
      body: {
        type: 'player_plus_cash',
        toFranchiseId: f2._id,
        offeredPlayerIds: [f1After.players[0]._id],
        requestedPlayerIds: [f2After.players[0]._id],
        cash: 1 * CRORE,
        cashDirection: 'from_to_to'
      }
    });
    assert.equal(tradeRes.status, 201);
    const tradeId = tradeRes.data._id;

    // Receiving franchise approves -> awaiting_organizer
    const recvApprove = await req(`/rooms/${roomA._id}/trades/${tradeId}/decide`, {
      method: 'POST',
      token: o2Token,
      body: { decision: 'approve' }
    });
    assert.equal(recvApprove.status, 200);
    assert.equal(recvApprove.data.status, 'awaiting_organizer');

    // Organizer approves -> executed atomically
    const orgApprove = await req(`/rooms/${roomA._id}/trades/${tradeId}/decide`, {
      method: 'POST',
      token: orgToken,
      body: { decision: 'approve' }
    });
    assert.equal(orgApprove.status, 200);
    assert.equal(orgApprove.data.status, 'executed');
  }

  // 8. Auction completion blocked when franchises have < 11 players
  const blockComplete = await req(`/rooms/${roomA._id}/transitions/playing-xi`, { method: 'POST', token: orgToken });
  assert.equal(blockComplete.status, 400);

  // 9. Enforce max squad (25), overseas (8), insufficient purse, Playing XI validation & AI Team Evaluation
  // Top up both squads cleanly via pool entries directly for rapid Playing XI + Limit tests
  const createBulkPlayers = async (team, count, overseas = false, startIndex = 0) => {
    const entries = [];
    for (let i = 0; i < count; i += 1) {
      const m = await Player.create({
        name: `${team.shortName}-Squad-${startIndex + i}`,
        nationality: overseas ? 'Australia' : 'India',
        overseas,
        role: i === 0 ? 'Wicketkeeper' : i < 5 ? 'Batter' : i < 8 ? 'All-rounder' : 'Fast bowler',
        capped: true,
        defaultBasePrice: 50 * LAKH
      });
      const entry = await AuctionPool.create({
        room: roomA._id,
        player: m._id,
        set: 'Batters',
        order: 100 + startIndex + i,
        basePrice: 50 * LAKH,
        originalBasePrice: 50 * LAKH,
        franchise: team._id,
        soldPrice: 50 * LAKH,
        acquiredType: 'auction',
        status: 'sold'
      });
      entries.push(entry._id);
    }
    await Franchise.updateOne({ _id: team._id }, { $push: { players: { $each: entries } } });
    return entries;
  };

  await createBulkPlayers(f1, 11, false, 1);
  await createBulkPlayers(f2, 11, false, 20);

  // Now completion to Playing XI succeeds!
  const xiOpen = await req(`/rooms/${roomA._id}/transitions/playing-xi`, { method: 'POST', token: orgToken });
  assert.equal(xiOpen.status, 200);

  // Playing XI validation: reject duplicate captain & vice-captain, and reject non-wicketkeeper in WK slot
  snap = (await req(`/rooms/${roomA._id}`, { token: o1Token })).data;
  const f1Squad = snap.franchises.find((f) => f._id === f1._id).players;
  const wkPlayer = f1Squad.find((p) => p.role === 'Wicketkeeper');
  const nonWkPlayers = f1Squad.filter((p) => p.role !== 'Wicketkeeper');
  const xiEntries = [wkPlayer, ...nonWkPlayers.slice(0, 10)];
  const xiIds = xiEntries.map((p) => p._id);

  const invalidXI = await req(`/rooms/${roomA._id}/playing-xi`, {
    method: 'POST',
    token: o1Token,
    body: {
      players: xiIds,
      captain: xiIds[0],
      viceCaptain: xiIds[1],
      wicketkeeper: nonWkPlayers[0]._id
    }
  });
  assert.equal(invalidXI.status, 400);

  const dupCapXI = await req(`/rooms/${roomA._id}/playing-xi`, {
    method: 'POST',
    token: o1Token,
    body: {
      players: xiIds,
      captain: xiIds[0],
      viceCaptain: xiIds[0],
      wicketkeeper: wkPlayer._id
    }
  });
  assert.equal(dupCapXI.status, 400);

  // Valid Playing XI submission
  const validXI = await req(`/rooms/${roomA._id}/playing-xi`, {
    method: 'POST',
    token: o1Token,
    body: {
      players: xiIds,
      captain: xiIds[1],
      viceCaptain: xiIds[2],
      wicketkeeper: wkPlayer._id
    }
  });
  assert.equal(validXI.status, 200);

  // 10. AI Team Evaluation (16 dimensions, stored in DB)
  const evalRes = await req(`/rooms/${roomA._id}/evaluations/run`, {
    method: 'POST',
    token: orgToken,
    body: { scope: 'all', target: 'squad' }
  });
  assert.equal(evalRes.status, 201);
  assert.equal(evalRes.data.results.length, 2);
  assert.equal(evalRes.data.results[0].dimensions.length, 16);
});

test('max squad (25), overseas limit (8), and insufficient purse reject bids cleanly', async () => {
  const org = await User.findOne({ email: 'org@test.local' });
  const o1 = await User.findOne({ email: 'o1@test.local' });
  const loginOrg = await req('/auth/login', { method: 'POST', body: { email: org.email, password: 'Password123!' } });
  const loginO1 = await req('/auth/login', { method: 'POST', body: { email: o1.email, password: 'Password123!' } });
  const orgToken = loginOrg.data.token;
  const o1Token = loginO1.data.token;

  const roomRes = await req('/rooms', {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Limit Enforcement Room',
      isPublic: true,
      rules: { initialPurse: 10 * CRORE, minSquad: 11, maxSquad: 25, maxOverseas: 8 }
    }
  });
  const roomId = roomRes.data._id;
  const fRes = await req(`/rooms/${roomId}/franchises`, {
    method: 'POST',
    token: orgToken,
    body: { name: 'Limit Kings', shortName: 'LK', ownerEmail: o1.email }
  });
  const team = fRes.data;

  // Give team 8 overseas players
  const osEntries = [];
  for (let i = 0; i < 8; i += 1) {
    const p = await Player.create({ name: `OS-${i}`, nationality: 'England', overseas: true, role: 'Batter' });
    const entry = await AuctionPool.create({
      room: roomId,
      player: p._id,
      set: 'Batters',
      order: i,
      basePrice: 50 * LAKH,
      originalBasePrice: 50 * LAKH,
      franchise: team._id,
      soldPrice: 50 * LAKH,
      acquiredType: 'auction',
      status: 'sold'
    });
    osEntries.push(entry._id);
  }
  await Franchise.updateOne({ _id: team._id }, { $set: { players: osEntries } });

  // Add an overseas player & expensive Indian player to pool
  const osCandidate = (await req(`/rooms/${roomId}/players`, {
    method: 'POST',
    token: orgToken,
    body: { name: 'Blocked Overseas', nationality: 'Australia', overseas: true, role: 'Fast bowler', basePrice: 1 * CRORE }
  })).data.added;

  const expIndian = (await req(`/rooms/${roomId}/players`, {
    method: 'POST',
    token: orgToken,
    body: { name: 'Too Expensive Indian', nationality: 'India', overseas: false, role: 'Batter', basePrice: 12 * CRORE }
  })).data.added;

  await req(`/rooms/${roomId}/transitions/main`, { method: 'POST', token: orgToken });

  let snap = (await req(`/rooms/${roomId}`, { token: orgToken })).data;
  const osEntry = snap.players.find((p) => p.name === 'Blocked Overseas');
  const indEntry = snap.players.find((p) => p.name === 'Too Expensive Indian');
  assert.ok(osCandidate && expIndian);

  // Test Overseas Limit Rejection
  await req(`/rooms/${roomId}/nominate`, { method: 'POST', token: orgToken, body: { poolEntryId: osEntry._id } });
  await req(`/rooms/${roomId}/auction/start`, { method: 'POST', token: orgToken });
  const osBid = await req(`/rooms/${roomId}/bids`, {
    method: 'POST',
    token: o1Token,
    body: { playerId: osEntry.playerId, amount: 1 * CRORE, requestId: crypto.randomUUID() }
  });
  assert.equal(osBid.status, 400);
  await req(`/rooms/${roomId}/auction/correct`, { method: 'POST', token: orgToken, body: { type: 'cancel_nomination', note: 'test cleanup' } });

  // Test Insufficient Purse Rejection
  await req(`/rooms/${roomId}/nominate`, { method: 'POST', token: orgToken, body: { poolEntryId: indEntry._id } });
  await req(`/rooms/${roomId}/auction/start`, { method: 'POST', token: orgToken });
  const poorBid = await req(`/rooms/${roomId}/bids`, {
    method: 'POST',
    token: o1Token,
    body: { playerId: indEntry.playerId, amount: 12 * CRORE, requestId: crypto.randomUUID() }
  });
  assert.equal(poorBid.status, 400);
  await req(`/rooms/${roomId}/auction/correct`, { method: 'POST', token: orgToken, body: { type: 'cancel_nomination', note: 'test cleanup' } });

  // Test Max Squad (25) Rejection even for Indian player
  const indEntries = [];
  for (let i = 0; i < 17; i += 1) {
    const p = await Player.create({ name: `IND-${i}`, nationality: 'India', overseas: false, role: 'Batter' });
    const entry = await AuctionPool.create({
      room: roomId,
      player: p._id,
      set: 'Batters',
      order: 20 + i,
      basePrice: 10 * LAKH,
      originalBasePrice: 10 * LAKH,
      franchise: team._id,
      soldPrice: 10 * LAKH,
      acquiredType: 'auction',
      status: 'sold'
    });
    indEntries.push(entry._id);
  }
  await Franchise.updateOne({ _id: team._id }, { $push: { players: { $each: indEntries } } });

  const affordableInd = (await req(`/rooms/${roomId}/players`, {
    method: 'POST',
    token: orgToken,
    body: { name: 'Affordable Indian', nationality: 'India', overseas: false, role: 'Batter', basePrice: 20 * LAKH }
  })).data;
  assert.ok(affordableInd);
  snap = (await req(`/rooms/${roomId}`, { token: orgToken })).data;
  const affEntry = snap.players.find((p) => p.name === 'Affordable Indian');

  await req(`/rooms/${roomId}/nominate`, { method: 'POST', token: orgToken, body: { poolEntryId: affEntry._id } });
  await req(`/rooms/${roomId}/auction/start`, { method: 'POST', token: orgToken });
  const maxSquadBid = await req(`/rooms/${roomId}/bids`, {
    method: 'POST',
    token: o1Token,
    body: { playerId: affEntry.playerId, amount: 20 * LAKH, requestId: crypto.randomUUID() }
  });
  assert.equal(maxSquadBid.status, 400);
});

test('guest players can join by room code without login, claim an available team, and bid', async () => {
  // Guest host creates room with 10 standard IPL teams
  const guestOrg = await req('/auth/guest', {
    method: 'POST',
    body: { name: 'Guest Host', role: 'organizer' }
  });
  assert.equal(guestOrg.status, 201);
  const hostToken = guestOrg.data.token;

  const hosted = await req('/rooms', {
    method: 'POST',
    token: hostToken,
    body: { name: 'No-Login Room', isPublic: true, seedStandardTeams: true, seedSamplePlayers: true }
  });
  assert.equal(hosted.status, 201);
  const room = hosted.data;
  assert.equal(room.status, 'retention');

  const hostSnap = (await req(`/rooms/${room._id}`, { token: hostToken })).data;
  assert.equal(hostSnap.franchises.length, 10);
  assert.equal(hostSnap.players.length, 272);
  const poolSquad = hostSnap.players.filter((p) => p.status === 'pool');
  const mainPool = hostSnap.players.filter((p) => p.status === 'available');
  assert.equal(poolSquad.length, 236);
  assert.equal(mainPool.length, 36);

  // Organizer conducts the auction and cannot claim a franchise
  const orgClaimAttempt = await req(`/rooms/${room._id}/franchises/${hostSnap.franchises[0]._id}/claim`, {
    method: 'POST',
    token: hostToken
  });
  assert.equal(orgClaimAttempt.status, 403);

  // Two guest players join via room code only (no email/password)
  const g1 = await req('/auth/guest', { method: 'POST', body: { name: 'Alice' } });
  const g2 = await req('/auth/guest', { method: 'POST', body: { name: 'Bob' } });
  await req('/rooms/join', { method: 'POST', token: g1.data.token, body: { code: room.code } });
  await req('/rooms/join', { method: 'POST', token: g2.data.token, body: { code: room.code } });

  const snap = (await req(`/rooms/${room._id}`, { token: g1.data.token })).data;
  const csk = snap.franchises.find((f) => f.shortName === 'CSK');
  assert.ok(csk && !csk.owner);

  // Alice claims CSK; Bob cannot steal CSK; Bob claims MI
  const claim1 = await req(`/rooms/${room._id}/franchises/${csk._id}/claim`, {
    method: 'POST',
    token: g1.data.token
  });
  assert.equal(claim1.status, 200);

  const claimConflict = await req(`/rooms/${room._id}/franchises/${csk._id}/claim`, {
    method: 'POST',
    token: g2.data.token
  });
  assert.equal(claimConflict.status, 409);

  const mi = snap.franchises.find((f) => f.shortName === 'MI');
  const claimMI = await req(`/rooms/${room._id}/franchises/${mi._id}/claim`, {
    method: 'POST',
    token: g2.data.token
  });
  assert.equal(claimMI.status, 200);

  // Alice selects a retention player from CSK's current squad
  const cskPlayers = snap.players.filter((p) => p.previousFranchise === 'CSK');
  assert.equal(cskPlayers.length, 25);
  const cskRetain = await req(`/rooms/${room._id}/retention`, {
    method: 'POST',
    token: g1.data.token,
    body: { playerIds: [cskPlayers[0]._id] }
  });
  assert.equal(cskRetain.status, 200);

  // Organizer locks retentions & opens main auction (remaining 25 CSK players + all unretained enter available pool)
  await req(`/rooms/${room._id}/retention/lock`, { method: 'POST', token: hostToken });
  await req(`/rooms/${room._id}/transitions/main`, { method: 'POST', token: hostToken });

  const mainSnap = (await req(`/rooms/${room._id}`, { token: g1.data.token })).data;
  // Retained player is excluded from available auction sets; unretained CSK players enter their exact sets
  const retainedInSnap = mainSnap.players.find((p) => p._id === cskPlayers[0]._id);
  assert.equal(retainedInSnap.status, 'retained');
  assert.equal(
    mainSnap.players.some((p) => p._id === cskPlayers[0]._id && p.status === 'available'),
    false
  );
  const unretainedCSK = mainSnap.players.find((p) => p.previousFranchise === 'CSK' && p.status === 'available');
  assert.ok(unretainedCSK);
  assert.ok(unretainedCSK.set);
  await req(`/rooms/${room._id}/nominate`, {
    method: 'POST',
    token: hostToken,
    body: { poolEntryId: unretainedCSK._id }
  });
  await req(`/rooms/${room._id}/auction/start`, { method: 'POST', token: hostToken });

  // Bob (MI) bids on unretained CSK player, and Alice (CSK) exercises RTM!
  const miBid = await req(`/rooms/${room._id}/bids`, {
    method: 'POST',
    token: g2.data.token,
    body: { playerId: unretainedCSK.playerId, amount: unretainedCSK.basePrice, requestId: crypto.randomUUID() }
  });
  assert.equal(miBid.status, 200);

  const rtmRes = await req(`/rooms/${room._id}/auction/rtm`, {
    method: 'POST',
    token: g1.data.token
  });
  assert.equal(rtmRes.status, 200);
  assert.equal(rtmRes.data.rtm, true);
  assert.equal(rtmRes.data.franchise.shortName, 'CSK');
});

test('automated auctioneer mode lets host pick a team, blocks manual player selection, and draws randomly by set', async () => {
  const autoHost = await req('/auth/guest', {
    method: 'POST',
    body: { name: 'Auto Host', role: 'organizer' }
  });
  const hostToken = autoHost.data.token;

  const hosted = await req('/rooms', {
    method: 'POST',
    token: hostToken,
    body: {
      name: 'Auto Auctioneer Room',
      isPublic: true,
      seedStandardTeams: true,
      seedSamplePlayers: true,
      rules: { auctioneerMode: 'auto' }
    }
  });
  assert.equal(hosted.status, 201);
  const room = hosted.data;
  assert.equal(room.rules.auctioneerMode, 'auto');

  let snap = (await req(`/rooms/${room._id}`, { token: hostToken })).data;
  const rcb = snap.franchises.find((f) => f.shortName === 'RCB');

  // Host CAN pick a team in Automated Auctioneer mode
  const hostClaim = await req(`/rooms/${room._id}/franchises/${rcb._id}/claim`, {
    method: 'POST',
    token: hostToken
  });
  assert.equal(hostClaim.status, 200);

  // Transitioning to main auto-picks a random player from Set 1 (Marquee Players) & starts live bidding
  const mainOpen = await req(`/rooms/${room._id}/transitions/main`, {
    method: 'POST',
    token: hostToken
  });
  assert.equal(mainOpen.status, 200);

  snap = (await req(`/rooms/${room._id}`, { token: hostToken })).data;
  const active = snap.room.auction.activeEntry;
  assert.ok(active);
  assert.equal(snap.room.auction.state, 'live');
  assert.equal(active.set, 'Marquee Players');

  // Manual player nomination is blocked in auto mode
  const anyAvailable = snap.players.find((p) => p.status === 'available');
  const manualNomAttempt = await req(`/rooms/${room._id}/nominate`, {
    method: 'POST',
    token: hostToken,
    body: { poolEntryId: anyAvailable._id }
  });
  assert.equal(manualNomAttempt.status, 400);

  // Host can pause and resume
  assert.equal((await req(`/rooms/${room._id}/auction/pause`, { method: 'POST', token: hostToken })).status, 200);
  assert.equal((await req(`/rooms/${room._id}/auction/resume`, { method: 'POST', token: hostToken })).status, 200);

  // Host can place a bid with their picked team (RCB)
  const hostBid = await req(`/rooms/${room._id}/bids`, {
    method: 'POST',
    token: hostToken,
    body: { playerId: active.playerId, amount: active.basePrice, requestId: crypto.randomUUID() }
  });
  assert.equal(hostBid.status, 200);

  // Organizer can end the automated auction at any time even with active lot & unprocessed players
  const forceEndAuto = await req(`/rooms/${room._id}/transitions/playing-xi`, {
    method: 'POST',
    token: hostToken,
    body: { force: true }
  });
  assert.equal(forceEndAuto.status, 200);
  assert.equal(forceEndAuto.data.status, 'playing-xi');
  assert.equal(forceEndAuto.data.auction.poolEntry, null);
});

test('automated mode ends automatically ONLY when participating squads fill maxSquad (25) players, and manual mode supports force end anytime', async () => {
  const orgRes = await req('/auth/guest', { method: 'POST', body: { name: 'AutoComplete Org', role: 'organizer' } });
  const orgToken = orgRes.data.token;

  // 1. Test Manual mode force-end anytime
  const manualRoomRes = await req('/rooms', {
    method: 'POST',
    token: orgToken,
    body: { name: 'Manual Early End', isPublic: true, seedStandardTeams: true, seedSamplePlayers: true, rules: { auctioneerMode: 'manual' } }
  });
  const manualRoom = manualRoomRes.data;
  await req(`/rooms/${manualRoom._id}/transitions/main`, { method: 'POST', token: orgToken });
  let mSnap = (await req(`/rooms/${manualRoom._id}`, { token: orgToken })).data;
  const firstPool = mSnap.players.find((p) => p.status === 'available');
  await req(`/rooms/${manualRoom._id}/nominate`, { method: 'POST', token: orgToken, body: { poolEntryId: firstPool._id } });
  const forceManualEnd = await req(`/rooms/${manualRoom._id}/transitions/playing-xi`, {
    method: 'POST',
    token: orgToken,
    body: { force: true }
  });
  assert.equal(forceManualEnd.status, 200);
  assert.equal(forceManualEnd.data.status, 'playing-xi');

  // 2. Test Automated mode auto-ends ONLY when participating teams fill 25 players
  const autoRoomRes = await req('/rooms', {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Auto 25 Squad End',
      isPublic: true,
      seedStandardTeams: true,
      seedSamplePlayers: true,
      rules: { auctioneerMode: 'auto', maxSquad: 25 }
    }
  });
  const autoRoom = autoRoomRes.data;
  let aSnap = (await req(`/rooms/${autoRoom._id}`, { token: orgToken })).data;
  const team = aSnap.franchises[0];
  await req(`/rooms/${autoRoom._id}/franchises/${team._id}/claim`, { method: 'POST', token: orgToken });

  // Give claimed team 24 players first -> still stays in main after settling 24th/any unsold
  const fillEntries = [];
  for (let i = 0; i < 24; i += 1) {
    const p = await Player.create({ name: `AutoFill-${i}`, nationality: 'India', overseas: false, role: 'Batter' });
    const entry = await AuctionPool.create({
      room: autoRoom._id,
      player: p._id,
      set: 'Batters',
      order: 1000 + i,
      basePrice: 50 * LAKH,
      originalBasePrice: 50 * LAKH,
      franchise: team._id,
      soldPrice: 50 * LAKH,
      acquiredType: 'auction',
      status: 'sold'
    });
    fillEntries.push(entry._id);
  }
  await Franchise.updateOne({ _id: team._id }, { $set: { players: fillEntries } });

  await req(`/rooms/${autoRoom._id}/transitions/main`, { method: 'POST', token: orgToken });
  aSnap = (await req(`/rooms/${autoRoom._id}`, { token: orgToken })).data;
  const activeLot = aSnap.room.auction.activeEntry;
  assert.ok(activeLot);

  // If settled UNSOLD at 24 players, does NOT auto-end
  await req(`/rooms/${autoRoom._id}/auction/settle`, {
    method: 'POST',
    token: orgToken,
    body: { outcome: 'unsold', addToUnsold: false }
  });
  let afterUnsold = (await req(`/rooms/${autoRoom._id}`, { token: orgToken })).data;
  assert.equal(afterUnsold.room.status, 'main');

  // Re-draw or pick next player (if not already auto-scheduled yet, wait briefly or trigger start if idle)
  if (!afterUnsold.room.auction.poolEntry) {
    await req(`/rooms/${autoRoom._id}/auction/start`, { method: 'POST', token: orgToken });
    afterUnsold = (await req(`/rooms/${autoRoom._id}`, { token: orgToken })).data;
  }
  const lot25 = afterUnsold.room.auction.activeEntry;
  assert.ok(lot25);

  // Bid with team -> 25th player settled SOLD -> automatically ends auction into playing-xi!
  await req(`/rooms/${autoRoom._id}/bids`, {
    method: 'POST',
    token: orgToken,
    body: { playerId: lot25.playerId, amount: lot25.basePrice, requestId: crypto.randomUUID() }
  });
  await req(`/rooms/${autoRoom._id}/auction/settle`, {
    method: 'POST',
    token: orgToken,
    body: { outcome: 'sold' }
  });

  const finalSnap = (await req(`/rooms/${autoRoom._id}`, { token: orgToken })).data;
  assert.equal(finalSnap.room.status, 'playing-xi');
  assert.equal(finalSnap.franchises.find((f) => f._id === team._id).players.length, 25);
});

test('players can switch teams before trade or auction start, but cannot release/switch after trading or starting auction', async () => {
  const orgRes = await req('/auth/guest', { method: 'POST', body: { name: 'Switch Lock Org', role: 'organizer' } });
  const orgToken = orgRes.data.token;
  const p1Res = await req('/auth/guest', { method: 'POST', body: { name: 'Trader Player' } });
  const p2Res = await req('/auth/guest', { method: 'POST', body: { name: 'Auction Player' } });
  const p1Token = p1Res.data.token;
  const p2Token = p2Res.data.token;

  const roomRes = await req('/rooms', {
    method: 'POST',
    token: orgToken,
    body: { name: 'Switch Lock Room', isPublic: true, seedStandardTeams: true, seedSamplePlayers: true }
  });
  const room = roomRes.data;
  await req('/rooms/join', { method: 'POST', token: p1Token, body: { code: room.code } });
  await req('/rooms/join', { method: 'POST', token: p2Token, body: { code: room.code } });

  const snap = (await req(`/rooms/${room._id}`, { token: p1Token })).data;
  const csk = snap.franchises.find((f) => f.shortName === 'CSK');
  const mi = snap.franchises.find((f) => f.shortName === 'MI');
  const rcb = snap.franchises.find((f) => f.shortName === 'RCB');

  // Before trade & before auction starts: p1 can pick CSK, release it, and switch to MI
  assert.equal((await req(`/rooms/${room._id}/franchises/${csk._id}/claim`, { method: 'POST', token: p1Token })).status, 200);
  assert.equal((await req(`/rooms/${room._id}/franchises/${csk._id}/release`, { method: 'POST', token: p1Token })).status, 200);
  assert.equal((await req(`/rooms/${room._id}/franchises/${mi._id}/claim`, { method: 'POST', token: p1Token })).status, 200);

  // p2 claims RCB and gets one retained player each for MI and RCB for pre-auction trade
  assert.equal((await req(`/rooms/${room._id}/franchises/${rcb._id}/claim`, { method: 'POST', token: p2Token })).status, 200);
  const miCandidate = snap.players.find((p) => p.previousFranchise === 'MI');
  await req(`/rooms/${room._id}/retention`, { method: 'POST', token: p1Token, body: { playerIds: [miCandidate._id] } });

  // p1 performs a trade operation (proposes player-for-cash trade to RCB)
  const tradeRes = await req(`/rooms/${room._id}/trades`, {
    method: 'POST',
    token: p1Token,
    body: {
      type: 'player_for_cash',
      toFranchiseId: rcb._id,
      offeredPlayerIds: [miCandidate._id],
      requestedPlayerIds: [],
      cash: 1 * CRORE,
      cashDirection: 'to_from'
    }
  });
  assert.equal(tradeRes.status, 201);

  // After trade operation, p1 CANNOT release MI
  const relAfterTrade = await req(`/rooms/${room._id}/franchises/${mi._id}/release`, { method: 'POST', token: p1Token });
  assert.equal(relAfterTrade.status, 403);

  // p2 (RCB) hasn't acted on the trade yet, so before auction starts p2 can still release & switch back
  assert.equal((await req(`/rooms/${room._id}/franchises/${rcb._id}/release`, { method: 'POST', token: p2Token })).status, 200);
  assert.equal((await req(`/rooms/${room._id}/franchises/${csk._id}/claim`, { method: 'POST', token: p2Token })).status, 200);

  // Start Main Auction -> now p2 CANNOT release CSK after auction has started
  assert.equal((await req(`/rooms/${room._id}/transitions/main`, { method: 'POST', token: orgToken })).status, 200);
  const relAfterStart = await req(`/rooms/${room._id}/franchises/${csk._id}/release`, { method: 'POST', token: p2Token });
  assert.equal(relAfterStart.status, 403);
});

test('real-time Socket.IO bidding broadcasts deltas directly, calibrates server clock, and serializes simultaneous bids', async () => {
  const orgRes = await req('/auth/guest', { method: 'POST', body: { name: 'Socket Host', role: 'organizer' } });
  const p1Res = await req('/auth/guest', { method: 'POST', body: { name: 'Socket P1' } });
  const p2Res = await req('/auth/guest', { method: 'POST', body: { name: 'Socket P2' } });
  const orgToken = orgRes.data.token;
  const p1Token = p1Res.data.token;
  const p2Token = p2Res.data.token;

  const roomRes = await req('/rooms', {
    method: 'POST',
    token: orgToken,
    body: { name: 'Socket Speed Room', isPublic: true, seedStandardTeams: true, seedSamplePlayers: true }
  });
  const room = roomRes.data;
  await req('/rooms/join', { method: 'POST', token: p1Token, body: { code: room.code } });
  await req('/rooms/join', { method: 'POST', token: p2Token, body: { code: room.code } });

  const snap = (await req(`/rooms/${room._id}`, { token: p1Token })).data;
  const csk = snap.franchises.find((f) => f.shortName === 'CSK');
  const mi = snap.franchises.find((f) => f.shortName === 'MI');
  await req(`/rooms/${room._id}/franchises/${csk._id}/claim`, { method: 'POST', token: p1Token });
  await req(`/rooms/${room._id}/franchises/${mi._id}/claim`, { method: 'POST', token: p2Token });
  await req(`/rooms/${room._id}/transitions/main`, { method: 'POST', token: orgToken });

  const liveSnap = (await req(`/rooms/${room._id}`, { token: orgToken })).data;
  const target = liveSnap.players.find((p) => p.status === 'available');
  await req(`/rooms/${room._id}/nominate`, { method: 'POST', token: orgToken, body: { poolEntryId: target._id } });
  await req(`/rooms/${room._id}/auction/start`, { method: 'POST', token: orgToken });

  const s1 = ioClient(socketBaseUrl, { auth: { token: p1Token }, transports: ['websocket'] });
  const s2 = ioClient(socketBaseUrl, { auth: { token: p2Token }, transports: ['websocket'] });

  let dirtyCountOnS2 = 0;
  s2.on('state:dirty', () => {
    dirtyCountOnS2 += 1;
  });

  await Promise.all([
    new Promise((resolve) => {
      s1.on('state', resolve);
      s1.on('connect', () => s1.emit('room:join', { roomId: room._id }));
    }),
    new Promise((resolve) => {
      s2.on('state', resolve);
      s2.on('connect', () => s2.emit('room:join', { roomId: room._id }));
    })
  ]);

  // Verify NTP clock ping responds with serverNow
  const sent = Date.now();
  const pong = await new Promise((resolve) => s1.emit('time:ping', { clientSentAt: sent }, resolve));
  assert.equal(pong.clientSentAt, sent);
  assert.ok(typeof pong.serverNow === 'number' && pong.serverNow > 0);

  // Place opening bid via WebSocket and verify instant broadcast to s2 with zero state:dirty storm
  const bidReceivedPromise = new Promise((resolve) => s2.once('auction:bid', resolve));
  const ack1 = await new Promise((resolve) =>
    s1.emit(
      'bid:place',
      {
        roomId: room._id,
        playerId: target.playerId,
        poolEntryId: target._id,
        amount: target.basePrice,
        quick: false,
        requestId: crypto.randomUUID()
      },
      resolve
    )
  );
  assert.equal(ack1.ok, true);
  assert.equal(ack1.data.price, target.basePrice);

  const bcast = await bidReceivedPromise;
  assert.equal(bcast.price, target.basePrice);
  assert.equal(bcast.leader.shortName, 'CSK');
  assert.ok(typeof bcast.serverNow === 'number');
  assert.equal(dirtyCountOnS2, 0);

  // Simultaneous bid race on socket s2 vs HTTP POST fallback -> only 1 succeeds at next increment!
  const nextAmt = nextNormalBid({ currentPrice: target.basePrice, basePrice: target.basePrice, hasLeader: true });
  const [wsRace, httpRace] = await Promise.all([
    new Promise((resolve) =>
      s2.emit(
        'bid:place',
        {
          roomId: room._id,
          playerId: target.playerId,
          poolEntryId: target._id,
          amount: nextAmt,
          quick: false,
          requestId: crypto.randomUUID()
        },
        resolve
      )
    ),
    req(`/rooms/${room._id}/bids`, {
      method: 'POST',
      token: p2Token,
      body: {
        playerId: target.playerId,
        poolEntryId: target._id,
        amount: nextAmt,
        quick: false,
        requestId: crypto.randomUUID()
      }
    })
  ]);
  const outcomes = [wsRace.ok ? 200 : 409, httpRace.status].sort();
  assert.deepEqual(outcomes, [200, 409]);

  s1.disconnect();
  s2.disconnect();
});

test('organizer and player reconnecting/refreshing via token and Socket.IO retain exact role, room organizer status, and claimed franchise', async () => {
  const orgRes = await req('/auth/guest', { method: 'POST', body: { name: 'RejoinHost', role: 'organizer' } });
  const orgToken = orgRes.data.token;
  const orgUser = orgRes.data.user;

  const pRes = await req('/auth/guest', { method: 'POST', body: { name: 'RejoinPlayer' } });
  const pToken = pRes.data.token;
  const pUser = pRes.data.user;

  const roomRes = await req('/rooms', {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Refresh Persist Room',
      isPublic: true,
      seedStandardTeams: true,
      seedSamplePlayers: true,
      rules: { auctioneerMode: 'auto' }
    }
  });
  assert.equal(roomRes.status, 201);
  const room = roomRes.data;

  // Organizer claims CSK in auto mode; Player joins and claims MI
  await req('/rooms/join', { method: 'POST', token: pToken, body: { code: room.code } });
  const initSnap = (await req(`/rooms/${room._id}`, { token: orgToken })).data;
  const csk = initSnap.franchises.find((f) => f.shortName === 'CSK');
  const mi = initSnap.franchises.find((f) => f.shortName === 'MI');
  assert.equal((await req(`/rooms/${room._id}/franchises/${csk._id}/claim`, { method: 'POST', token: orgToken })).status, 200);
  assert.equal((await req(`/rooms/${room._id}/franchises/${mi._id}/claim`, { method: 'POST', token: pToken })).status, 200);

  // Start Main Auction
  assert.equal((await req(`/rooms/${room._id}/transitions/main`, { method: 'POST', token: orgToken })).status, 200);

  // Simulate Organizer & Player refreshing the page (/auth/me + GET /rooms/:id + fresh Socket.IO room:join)
  const [orgMe, pMe, orgRefreshSnap, pRefreshSnap] = await Promise.all([
    req('/auth/me', { token: orgToken }),
    req('/auth/me', { token: pToken }),
    req(`/rooms/${room._id}`, { token: orgToken }),
    req(`/rooms/${room._id}`, { token: pToken })
  ]);

  assert.equal(orgMe.status, 200);
  assert.equal(orgMe.data.user.role, 'organizer');
  assert.equal(String(orgMe.data.user._id), String(orgUser._id));
  assert.equal(String(orgRefreshSnap.data.room.organizer._id), String(orgUser._id));
  assert.equal(String(orgRefreshSnap.data.currentUserFranchise), String(csk._id));

  assert.equal(pMe.status, 200);
  assert.equal(String(pMe.data.user._id), String(pUser._id));
  assert.equal(String(pRefreshSnap.data.currentUserFranchise), String(mi._id));

  // Verify fresh Socket.IO reconnect restores exact personalized currentUserFranchise too
  const sOrg = ioClient(socketBaseUrl, { auth: { token: orgToken }, transports: ['websocket'] });
  const sPlayer = ioClient(socketBaseUrl, { auth: { token: pToken }, transports: ['websocket'] });
  const [sockOrgSnap, sockPSnap] = await Promise.all([
    new Promise((resolve) => {
      sOrg.on('state', resolve);
      sOrg.on('connect', () => sOrg.emit('room:join', { roomId: room._id }));
    }),
    new Promise((resolve) => {
      sPlayer.on('state', resolve);
      sPlayer.on('connect', () => sPlayer.emit('room:join', { roomId: room._id }));
    })
  ]);
  assert.equal(String(sockOrgSnap.currentUserFranchise), String(csk._id));
  assert.equal(String(sockPSnap.currentUserFranchise), String(mi._id));

  sOrg.disconnect();
  sPlayer.disconnect();
});

test('emergency name-matching entry restores existing Organizer and Player accounts in the same room without creating duplicates', async () => {
  const orgRes = await req('/auth/guest', { method: 'POST', body: { name: 'BalajiHost', role: 'organizer' } });
  const orgToken = orgRes.data.token;
  const orgUser = orgRes.data.user;

  const pRes = await req('/auth/guest', { method: 'POST', body: { name: 'ViratPlayer' } });
  const pToken = pRes.data.token;
  const pUser = pRes.data.user;

  const roomRes = await req('/rooms', {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Name Match Recovery Room',
      isPublic: true,
      seedStandardTeams: true,
      seedSamplePlayers: true,
      rules: { auctioneerMode: 'auto' }
    }
  });
  const room = roomRes.data;
  await req('/rooms/join', { method: 'POST', token: pToken, body: { code: room.code } });
  const snap = (await req(`/rooms/${room._id}`, { token: orgToken })).data;
  const csk = snap.franchises.find((f) => f.shortName === 'CSK');
  const mi = snap.franchises.find((f) => f.shortName === 'MI');
  await req(`/rooms/${room._id}/franchises/${csk._id}/claim`, { method: 'POST', token: orgToken });
  await req(`/rooms/${room._id}/franchises/${mi._id}/claim`, { method: 'POST', token: pToken });

  // Organizer lost storage/token and re-enters via /rooms/enter with case-insensitive name
  const recoverOrg = await req('/rooms/enter', {
    method: 'POST',
    body: { name: 'balajihost', roomId: room._id }
  });
  assert.equal(recoverOrg.status, 200);
  assert.equal(recoverOrg.data.matchedExisting, true);
  assert.equal(String(recoverOrg.data.user._id), String(orgUser._id));
  assert.equal(recoverOrg.data.user.role, 'organizer');
  const orgSnapAfter = (await req(`/rooms/${room._id}`, { token: recoverOrg.data.token })).data;
  assert.equal(String(orgSnapAfter.currentUserFranchise), String(csk._id));

  // Player lost storage/token and re-enters via inviteToken/code with matching name
  const recoverPlayer = await req('/rooms/enter', {
    method: 'POST',
    body: { name: '  viratplayer ', code: room.code }
  });
  assert.equal(recoverPlayer.status, 200);
  assert.equal(recoverPlayer.data.matchedExisting, true);
  assert.equal(String(recoverPlayer.data.user._id), String(pUser._id));
  const pSnapAfter = (await req(`/rooms/${room._id}`, { token: recoverPlayer.data.token })).data;
  assert.equal(String(pSnapAfter.currentUserFranchise), String(mi._id));

  // Unmatched name joins cleanly as a new spectator guest
  const freshJoin = await req('/rooms/enter', {
    method: 'POST',
    body: { name: 'FreshFriend', inviteToken: room.inviteToken }
  });
  assert.equal(freshJoin.status, 200);
  assert.equal(freshJoin.data.matchedExisting, false);
  assert.equal(freshJoin.data.user.role, 'spectator');
  assert.equal(freshJoin.data.user.name, 'FreshFriend');
});

test('organizer can move current auction pool to unsold/recall pool, shortlist players manually, and automated recall auctions only shortlisted players', async () => {
  const orgRes = await req('/auth/guest', { method: 'POST', body: { name: 'RecallOrg', role: 'organizer' } });
  const orgToken = orgRes.data.token;

  const roomRes = await req('/rooms', {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'Auto Pool To Recall Room',
      isPublic: true,
      seedStandardTeams: true,
      seedSamplePlayers: true,
      rules: { auctioneerMode: 'auto' }
    }
  });
  const room = roomRes.data;
  await req(`/rooms/${room._id}/transitions/main`, { method: 'POST', token: orgToken });

  // Move entire remaining main auction pool (plus active unsettled lot) to Unsold list, excluded by default for manual selection
  const moveRes = await req(`/rooms/${room._id}/unsold/move-pool`, {
    method: 'POST',
    token: orgToken,
    body: { moveAll: true, includeInRecall: false }
  });
  assert.equal(moveRes.status, 200);
  assert.ok(moveRes.data.movedCount >= 250);

  let snap = (await req(`/rooms/${room._id}`, { token: orgToken })).data;
  assert.equal(snap.players.filter((p) => p.status === 'available').length, 0);
  assert.equal(snap.room.auction.poolEntry, null);

  // Pick 2 specific players to include in Recall Pool manually
  const chosenTwo = snap.unsoldPlayers.slice(0, 2).map((u) => u.poolEntry._id);
  const skippedOne = snap.unsoldPlayers[2].poolEntry._id;
  // Non-organizer cannot shortlist recall players
  const playerUserRes = await req('/auth/guest', { method: 'POST', body: { name: 'NonOrgRecallCheck' } });
  const nonOrgBulk = await req(`/rooms/${room._id}/unsold/bulk`, {
    method: 'POST',
    token: playerUserRes.data.token,
    body: { poolEntryIds: chosenTwo, addToUnsoldPool: true }
  });
  assert.equal(nonOrgBulk.status, 403);

  const bulkRes = await req(`/rooms/${room._id}/unsold/bulk`, {
    method: 'POST',
    token: orgToken,
    body: { poolEntryIds: chosenTwo, addToUnsoldPool: true }
  });
  assert.equal(bulkRes.status, 200);
  assert.equal(bulkRes.data.updatedCount, 2);

  // Opening Single Recall Round in auto mode immediately auto-draws from organizer-shortlisted recall players
  const recallRes = await req(`/rooms/${room._id}/transitions/recall`, { method: 'POST', token: orgToken });
  assert.equal(recallRes.status, 200);
  assert.equal(recallRes.data.status, 'recall');

  const recallSnap = (await req(`/rooms/${room._id}`, { token: orgToken })).data;
  const autoPickedRecallId = String(recallSnap.room.auction.poolEntry?._id || recallSnap.room.auction.poolEntry);
  assert.ok(chosenTwo.map(String).includes(autoPickedRecallId));
  assert.notEqual(autoPickedRecallId, String(skippedOne));

  // Excluded unsold player cannot be nominated even if requested manually
  await req(`/rooms/${room._id}/auction/settle`, {
    method: 'POST',
    token: orgToken,
    body: { outcome: 'unsold', addToUnsold: false }
  });
  const badNom = await req(`/rooms/${room._id}/nominate`, {
    method: 'POST',
    token: orgToken,
    body: { poolEntryId: skippedOne }
  });
  assert.equal(badNom.status, 400);

  // Starting next automated recall pick draws the remaining shortlisted player automatically
  const nextAutoRecall = await req(`/rooms/${room._id}/auction/start`, {
    method: 'POST',
    token: orgToken
  });
  assert.equal(nextAutoRecall.status, 200);
  const secondRecallId = String(nextAutoRecall.data.poolEntry);
  assert.ok(chosenTwo.map(String).includes(secondRecallId));
  assert.notEqual(secondRecallId, autoPickedRecallId);
});

test('updated Master Player DB roles/sets load cleanly, organizer can skip pool, and interactive 3-stage RTM workflow completes both Yes and No paths', async () => {
  const orgRes = await req('/auth/guest', { method: 'POST', body: { name: 'RTMFlowOrg', role: 'organizer' } });
  const cskRes = await req('/auth/guest', { method: 'POST', body: { name: 'CSKManager' } });
  const miRes = await req('/auth/guest', { method: 'POST', body: { name: 'MIManager' } });
  const orgToken = orgRes.data.token;
  const cskToken = cskRes.data.token;
  const miToken = miRes.data.token;

  const roomRes = await req('/rooms', {
    method: 'POST',
    token: orgToken,
    body: {
      name: 'V2 RTM & Skip Room',
      isPublic: true,
      seedStandardTeams: true,
      seedSamplePlayers: true,
      rules: { auctioneerMode: 'manual' }
    }
  });
  const room = roomRes.data;
  await req('/rooms/join', { method: 'POST', token: cskToken, body: { code: room.code } });
  await req('/rooms/join', { method: 'POST', token: miToken, body: { code: room.code } });

  let snap = (await req(`/rooms/${room._id}`, { token: orgToken })).data;
  // Verify v2 Master Player DB updates (Bumrah -> Fast bowler, Noor Ahmad -> Spinner, Uncapped IPL Spin Bowlers set)
  const bumrah = snap.players.find((p) => p.name === 'Jasprit Bumrah');
  const noor = snap.players.find((p) => p.name === 'Noor Ahmad');
  const gopal = snap.players.find((p) => p.name === 'Shreyas Gopal');
  assert.equal(bumrah.role, 'Fast bowler');
  assert.equal(noor.role, 'Spinner');
  assert.equal(gopal.set, 'Uncapped IPL Spin Bowlers');

  const csk = snap.franchises.find((f) => f.shortName === 'CSK');
  const mi = snap.franchises.find((f) => f.shortName === 'MI');
  await req(`/rooms/${room._id}/franchises/${csk._id}/claim`, { method: 'POST', token: cskToken });
  await req(`/rooms/${room._id}/franchises/${mi._id}/claim`, { method: 'POST', token: miToken });
  await req(`/rooms/${room._id}/retention/lock`, { method: 'POST', token: orgToken });
  await req(`/rooms/${room._id}/transitions/main`, { method: 'POST', token: orgToken });

  // Skip first set ('Marquee Players') -> moves remaining players out of Upcoming Players and advances to 'Capped Batsmen'
  const skipRes = await req(`/rooms/${room._id}/pool/skip-set`, { method: 'POST', token: orgToken });
  assert.equal(skipRes.status, 200);
  assert.equal(skipRes.data.skippedSet, 'Marquee Players');
  assert.equal(skipRes.data.nextSet, 'Capped Batsmen');
  assert.ok(skipRes.data.movedCount >= 35);

  snap = (await req(`/rooms/${room._id}`, { token: orgToken })).data;
  assert.equal(
    snap.players.filter((p) => p.set === 'Marquee Players' && p.status === 'available').length,
    0
  );
  const cskPlayers = snap.players.filter((p) => p.previousFranchise === 'CSK' && p.status === 'available');
  assert.ok(cskPlayers.length >= 2);
  const lot1 = cskPlayers[0];
  const lot2 = cskPlayers[1];

  // Mid-auction check: teams can complete a trade while bidding is live (if they hold sold/retained players)
  // Path A: MI wins lot1 -> triggers 5s rtm_offer -> CSK uses RTM -> ONLY MI (winning bidder) can hike -> CSK confirms YES (sold to CSK via RTM, uses 1 card!)
  await req(`/rooms/${room._id}/nominate`, { method: 'POST', token: orgToken, body: { poolEntryId: lot1._id } });
  await req(`/rooms/${room._id}/auction/start`, { method: 'POST', token: orgToken });
  await req(`/rooms/${room._id}/bids`, {
    method: 'POST',
    token: miToken,
    body: { playerId: lot1.playerId, amount: lot1.basePrice, requestId: crypto.randomUUID() }
  });

  const settle1 = await req(`/rooms/${room._id}/auction/settle`, {
    method: 'POST',
    token: orgToken,
    body: { outcome: 'sold' }
  });
  assert.equal(settle1.status, 200);
  assert.equal(settle1.data.pendingRtm, true);
  assert.equal(settle1.data.rtmState, 'rtm_offer');

  // Winning bidder (MI) cannot answer Team A's RTM offer prompt
  const badOfferByMi = await req(`/rooms/${room._id}/auction/rtm-respond`, {
    method: 'POST',
    token: miToken,
    body: { action: 'offer', useRtm: false }
  });
  assert.equal(badOfferByMi.status, 403);

  const rtmOffer1 = await req(`/rooms/${room._id}/auction/rtm-respond`, {
    method: 'POST',
    token: cskToken,
    body: { action: 'offer', useRtm: true }
  });
  assert.equal(rtmOffer1.status, 200);
  assert.equal(rtmOffer1.data.rtmState, 'rtm_hike');

  // RTM user (CSK) & Organizer CANNOT enter the hike amount — ONLY winning bidder (MI) can hike!
  const hikedPrice1 = lot1.basePrice + 1 * CRORE;
  const badHikeByRtmUser = await req(`/rooms/${room._id}/auction/rtm-respond`, {
    method: 'POST',
    token: cskToken,
    body: { action: 'hike', amount: hikedPrice1 }
  });
  assert.equal(badHikeByRtmUser.status, 403);
  const badHikeByOrg = await req(`/rooms/${room._id}/auction/rtm-respond`, {
    method: 'POST',
    token: orgToken,
    body: { action: 'hike', amount: hikedPrice1 }
  });
  assert.equal(badHikeByOrg.status, 403);

  const rtmHike1 = await req(`/rooms/${room._id}/auction/rtm-respond`, {
    method: 'POST',
    token: miToken,
    body: { action: 'hike', amount: hikedPrice1 }
  });
  assert.equal(rtmHike1.status, 200);
  assert.equal(rtmHike1.data.rtmState, 'rtm_confirm');
  assert.equal(rtmHike1.data.auction.rtm.hikeAmount, hikedPrice1);

  // Winning bidder (MI) CANNOT confirm CSK's final RTM Yes/No
  const badConfirmByMi = await req(`/rooms/${room._id}/auction/rtm-respond`, {
    method: 'POST',
    token: miToken,
    body: { action: 'confirm', accept: true }
  });
  assert.equal(badConfirmByMi.status, 403);

  const rtmConfirmYes = await req(`/rooms/${room._id}/auction/rtm-respond`, {
    method: 'POST',
    token: cskToken,
    body: { action: 'confirm', accept: true }
  });
  assert.equal(rtmConfirmYes.status, 200);
  assert.equal(rtmConfirmYes.data.settled.outcome, 'sold');
  assert.equal(rtmConfirmYes.data.settled.rtm, true);
  assert.equal(rtmConfirmYes.data.settled.franchise.shortName, 'CSK');
  assert.equal(rtmConfirmYes.data.settled.price, hikedPrice1);

  // Path B: MI wins lot2 -> CSK uses RTM -> MI hikes +50L -> CSK answers NO -> sold to MI at hikedPrice2!
  // Also nominate a 3rd player live & execute a mid-auction trade between CSK & MI while live bidding runs!
  await req(`/rooms/${room._id}/nominate`, { method: 'POST', token: orgToken, body: { poolEntryId: lot2._id } });
  await req(`/rooms/${room._id}/auction/start`, { method: 'POST', token: orgToken });
  await req(`/rooms/${room._id}/bids`, {
    method: 'POST',
    token: miToken,
    body: { playerId: lot2.playerId, amount: lot2.basePrice, requestId: crypto.randomUUID() }
  });
  await req(`/rooms/${room._id}/auction/settle`, { method: 'POST', token: orgToken, body: { outcome: 'sold' } });
  await req(`/rooms/${room._id}/auction/rtm-respond`, { method: 'POST', token: cskToken, body: { action: 'offer', useRtm: true } });
  const hikedPrice2 = lot2.basePrice + 50 * LAKH;
  await req(`/rooms/${room._id}/auction/rtm-respond`, { method: 'POST', token: miToken, body: { action: 'hike', amount: hikedPrice2 } });
  const rtmConfirmNo = await req(`/rooms/${room._id}/auction/rtm-respond`, {
    method: 'POST',
    token: cskToken,
    body: { action: 'confirm', accept: false }
  });
  assert.equal(rtmConfirmNo.status, 200);
  assert.equal(rtmConfirmNo.data.settled.outcome, 'sold');
  assert.equal(rtmConfirmNo.data.settled.rtm, false);
  assert.equal(rtmConfirmNo.data.settled.franchise.shortName, 'MI');
  assert.equal(rtmConfirmNo.data.settled.price, hikedPrice2);

  // Mid-auction trade during live bidding (CSK swaps lot1 for MI's lot2 while lot3 is live)
  const lot3 = cskPlayers[2];
  await req(`/rooms/${room._id}/nominate`, { method: 'POST', token: orgToken, body: { poolEntryId: lot3._id } });
  await req(`/rooms/${room._id}/auction/start`, { method: 'POST', token: orgToken });
  const midTrade = await req(`/rooms/${room._id}/trades`, {
    method: 'POST',
    token: cskToken,
    body: {
      type: 'player_for_player',
      toFranchiseId: mi._id,
      offeredPlayerIds: [lot1._id],
      requestedPlayerIds: [lot2._id],
      cash: 0
    }
  });
  assert.equal(midTrade.status, 201);
  const accTrade = await req(`/rooms/${room._id}/trades/${midTrade.data._id}/decide`, {
    method: 'POST',
    token: miToken,
    body: { decision: 'approve' }
  });
  assert.equal(accTrade.status, 200);
  const orgExecTrade = await req(`/rooms/${room._id}/trades/${midTrade.data._id}/decide`, {
    method: 'POST',
    token: orgToken,
    body: { decision: 'approve' }
  });
  assert.equal(orgExecTrade.status, 200);
  assert.equal(orgExecTrade.data.status, 'executed');
});
