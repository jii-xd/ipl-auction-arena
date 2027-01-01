import 'dotenv/config';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { connectDB, disconnectDB } from './config/db.js';
import { env } from './config/env.js';
import { DEFAULT_ROOM_RULES } from './config/constants.js';
import { getSamplePlayers500, STANDARD_IPL_TEAMS } from './config/samplePlayers.js';
import {
  AuctionPool,
  AuctionResult,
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
} from './models/index.js';

await connectDB(env.mongoUri);

const passwordHash = await bcrypt.hash('Arena2025!', 12);

async function upsertUser(name, email, role) {
  return User.findOneAndUpdate(
    { email },
    { name, email, role, password: passwordHash },
    { upsert: true, new: true }
  );
}

const organizer = await upsertUser('Arena Organizer', 'organizer@arena.local', 'organizer');
const spectator = await upsertUser('Cricket Fan', 'spectator@arena.local', 'spectator');

const owners = await Promise.all(
  STANDARD_IPL_TEAMS.map(([teamName], idx) =>
    upsertUser(`${teamName.split(' ')[0]} Owner`, `owner${idx + 1}@arena.local`, 'owner')
  )
);

const existingRoom = await AuctionRoom.findOne({ code: 'ARENA25' });
if (existingRoom) {
  await Promise.all([
    Franchise.deleteMany({ room: existingRoom._id }),
    AuctionPool.deleteMany({ room: existingRoom._id }),
    Retention.deleteMany({ room: existingRoom._id }),
    AuctionSession.deleteMany({ room: existingRoom._id }),
    Bid.deleteMany({ room: existingRoom._id }),
    AuctionResult.deleteMany({ room: existingRoom._id }),
    UnsoldPlayer.deleteMany({ room: existingRoom._id }),
    Trade.deleteMany({ room: existingRoom._id }),
    PurseTransaction.deleteMany({ room: existingRoom._id }),
    PlayingXI.deleteMany({ room: existingRoom._id }),
    TeamEvaluation.deleteMany({ room: existingRoom._id }),
    AuditLog.deleteMany({ room: existingRoom._id }),
    AuctionRoom.deleteOne({ _id: existingRoom._id })
  ]);
}

// Start ARENA25 in retention phase with all 10 IPL franchises unclaimed,
// 236 current-squad players loaded into 'pool' (retention & RTM eligible),
// and remaining 36 players loaded into 'available' auction pool (272 total Excel set players).
const room = await AuctionRoom.create({
  name: 'IPL Auction Arena · 272-Player Mock',
  code: 'ARENA25',
  inviteToken: crypto.createHash('sha256').update('ARENA25-INVITE').digest('hex').slice(0, 24),
  isPublic: true,
  organizer: organizer._id,
  members: [organizer._id, spectator._id, ...owners.map((o) => o._id)],
  status: 'retention',
  rules: DEFAULT_ROOM_RULES
});

const initialRtm = room.rules.rtmEnabled ? room.rules.retentionSlabs?.maxTotal ?? 6 : 0;

for (const [name, shortName, color, logo] of STANDARD_IPL_TEAMS) {
  const franchise = await Franchise.create({
    room: room._id,
    name,
    shortName,
    color,
    logo: logo || '',
    owner: null,
    initialPurse: room.rules.initialPurse,
    rtmCardsRemaining: initialRtm
  });

  await PurseTransaction.create({
    room: room._id,
    franchise: franchise._id,
    type: 'initial',
    amount: room.rules.initialPurse,
    balanceAfter: room.rules.initialPurse,
    refModel: 'Franchise',
    refId: franchise._id,
    description: `Initial purse allocated for ${franchise.name}`,
    actor: organizer._id
  });
}

const allPlayers = getSamplePlayers500();
await Player.bulkWrite(
  allPlayers.map((p) => ({
    updateOne: {
      filter: { name: p.name },
      update: { $set: { ...p, createdBy: organizer._id } },
      upsert: true
    }
  }))
);

const masterDocs = await Player.find({ name: { $in: allPlayers.map((p) => p.name) } }).lean();
const masterByName = new Map(masterDocs.map((m) => [m.name, m]));

const poolDocs = allPlayers.map((p, idx) => {
  const master = masterByName.get(p.name);
  return {
    room: room._id,
    player: master._id,
    set: p.defaultSet,
    order: idx,
    basePrice: p.defaultBasePrice,
    originalBasePrice: p.defaultBasePrice,
    previousFranchise: p.previousFranchise,
    isCurrentSquad: p.isCurrentSquad,
    status: p.isCurrentSquad ? 'pool' : 'available',
    history: [
      {
        type: 'added',
        round: p.isCurrentSquad ? 'retention' : 'setup',
        price: p.defaultBasePrice,
        note: p.isCurrentSquad
          ? `Current ${p.previousFranchise} squad (retention & RTM eligible)`
          : 'Loaded into main auction pool'
      }
    ]
  };
});

await AuctionPool.insertMany(poolDocs);

const currentSquadCount = allPlayers.filter((p) => p.isCurrentSquad).length;
await AuditLog.create({
  room: room._id,
  actor: organizer._id,
  actorRole: 'organizer',
  action: 'room.seeded',
  details: {
    franchises: STANDARD_IPL_TEAMS.length,
    totalPlayers: allPlayers.length,
    currentSquadPlayers: currentSquadCount,
    auctionPoolPlayers: allPlayers.length - currentSquadCount,
    status: 'retention'
  }
});

console.log('Seed complete!');
console.log(
  `Room code: ARENA25 (10 unclaimed franchises, ${currentSquadCount} current-squad players for retention/RTM, ${
    allPlayers.length - currentSquadCount
  } in main auction pool)`
);
await disconnectDB();
