import crypto from 'node:crypto';
import {
  DEFAULT_AUCTION_SETS,
  DEFAULT_QUICK_BIDS,
  DEFAULT_RETENTION_SLABS_2025,
  DEFAULT_ROOM_RULES,
  DEFAULT_XI_CONSTRAINTS
} from '../config/constants.js';
import { getSamplePlayers500, STANDARD_IPL_TEAMS } from '../config/samplePlayers.js';
import {
  AuctionPool,
  AuctionRoom,
  Bid,
  Franchise,
  Player,
  PlayingXI,
  PurseTransaction,
  Retention,
  Trade,
  UnsoldPlayer,
  User
} from '../models/index.js';
import { fail } from '../utils/errors.js';
import { runAtomic, sessionOpt } from '../utils/transaction.js';
import { recordAudit } from './auditService.js';
import { createGuestSession, sanitizeUser } from './authService.js';
import { signToken } from '../middleware/auth.js';

export function serializePoolEntry(entry) {
  if (!entry) return null;
  const p = entry.player && typeof entry.player === 'object' && entry.player.name ? entry.player : null;
  return {
    _id: entry._id,
    poolEntryId: entry._id,
    playerId: p ? p._id : entry.player,
    room: entry.room,
    name: p?.name || 'Unknown Player',
    photo: p?.photo || '',
    nationality: p?.nationality || 'India',
    overseas: Boolean(p?.overseas),
    role: p?.role || 'Batter',
    battingStyle: p?.battingStyle || '',
    bowlingStyle: p?.bowlingStyle || '',
    skillset: p?.skillset || [],
    capped: p?.capped ?? true,
    stats: p?.stats || {},
    statsSource: p?.statsSource || 'sample',
    sampleStats: p?.sampleStats ?? true,
    bio: p?.bio || '',
    set: entry.set,
    order: entry.order,
    basePrice: entry.basePrice,
    originalBasePrice: entry.originalBasePrice,
    previousFranchise: entry.previousFranchise || p?.previousFranchise || '',
    isCurrentSquad: Boolean(entry.isCurrentSquad || p?.isCurrentSquad),
    iplExperience: p?.iplExperience || '',
    externalId: p?.externalId || null,
    franchise: entry.franchise,
    soldPrice: entry.soldPrice || 0,
    acquiredType: entry.acquiredType || 'none',
    status: entry.status,
    recallAttempted: Boolean(entry.recallAttempted),
    history: entry.history || []
  };
}

export function computeFranchiseSummary(franchise) {
  const players = (franchise.players || []).map(serializePoolEntry);
  const totalSpent =
    (franchise.retentionSpend || 0) +
    (franchise.auctionSpend || 0) -
    (franchise.tradeAdjustment || 0);
  const remaining = (franchise.initialPurse || 0) - totalSpent;
  const overseasCount = players.filter((p) => p.overseas).length;
  const roleBreakdown = players.reduce((acc, p) => {
    acc[p.role] = (acc[p.role] || 0) + 1;
    return acc;
  }, {});

  return {
    ...franchise,
    players,
    totalSpent,
    remaining,
    overseasCount,
    roleBreakdown
  };
}

async function generateUniqueRoomCode() {
  let code;
  do {
    code = crypto.randomBytes(3).toString('hex').toUpperCase();
  } while (await AuctionRoom.exists({ code }));
  return code;
}

export async function listRoomsForUser(user) {
  const assignedRooms = await Franchise.find({ owner: user._id }).distinct('room');
  return AuctionRoom.find({
    $or: [
      { isPublic: true },
      { organizer: user._id },
      { members: user._id },
      { _id: { $in: assignedRooms } }
    ]
  })
    .select('-auction.bids')
    .populate('organizer', 'name email')
    .sort({ updatedAt: -1 })
    .lean();
}

export async function listPublicRooms() {
  return AuctionRoom.find({ isPublic: true })
    .select('name code isPublic status rules.initialPurse rules.minSquad rules.maxSquad organizer updatedAt')
    .populate('organizer', 'name')
    .sort({ updatedAt: -1 })
    .limit(30)
    .lean();
}

export async function createRoom({
  name,
  isPublic,
  rules = {},
  seedStandardTeams = false,
  seedSamplePlayers = false,
  organizerId
}) {
  const code = await generateUniqueRoomCode();
  const inviteToken = crypto.randomBytes(12).toString('hex');

  const mergedRules = {
    ...DEFAULT_ROOM_RULES,
    ...rules,
    recallRounds: 1,
    quickBids: rules.quickBids?.length ? rules.quickBids : DEFAULT_QUICK_BIDS,
    retentionSlabs: {
      ...DEFAULT_RETENTION_SLABS_2025,
      ...(rules.retentionSlabs || {})
    },
    sets: rules.sets?.length ? rules.sets : DEFAULT_AUCTION_SETS,
    xiConstraints: {
      ...DEFAULT_XI_CONSTRAINTS,
      ...(rules.xiConstraints || {})
    }
  };

  if (mergedRules.minSquad > mergedRules.maxSquad) {
    throw fail('Minimum squad size cannot exceed maximum squad size', 400);
  }

  const startInRetention = Boolean(seedStandardTeams && seedSamplePlayers);

  const room = await AuctionRoom.create({
    name,
    code,
    inviteToken,
    isPublic,
    organizer: organizerId,
    members: [organizerId],
    status: startInRetention ? 'retention' : 'setup',
    rules: mergedRules
  });

  if (seedStandardTeams) {
    const initialRtm = room.rules.rtmEnabled ? room.rules.retentionSlabs?.maxTotal ?? 6 : 0;
    for (const [teamName, shortName, color, logo] of STANDARD_IPL_TEAMS) {
      const franchise = await Franchise.create({
        room: room._id,
        name: teamName,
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
        actor: organizerId
      });
    }
  }

  if (seedSamplePlayers) {
    const allPlayers = getSamplePlayers500();
    const existingMasters = await Player.find({ name: { $in: allPlayers.map((p) => p.name) } }).lean();
    const masterByName = new Map(existingMasters.map((m) => [m.name, m]));

    const toInsertMasters = allPlayers.filter((p) => !masterByName.has(p.name));
    if (toInsertMasters.length) {
      const inserted = await Player.insertMany(
        toInsertMasters.map((p) => ({ ...p, createdBy: organizerId }))
      );
      for (const m of inserted) masterByName.set(m.name, m);
    }

    const poolDocs = allPlayers.map((p, idx) => {
      const master = masterByName.get(p.name);
      const inCurrentSquad = Boolean(startInRetention && p.isCurrentSquad);
      return {
        room: room._id,
        player: master._id,
        set: p.defaultSet,
        order: idx,
        basePrice: p.defaultBasePrice,
        originalBasePrice: p.defaultBasePrice,
        previousFranchise: p.previousFranchise,
        isCurrentSquad: p.isCurrentSquad,
        status: inCurrentSquad ? 'pool' : 'available',
        history: [
          {
            type: 'added',
            round: inCurrentSquad ? 'retention' : 'setup',
            price: p.defaultBasePrice,
            note: inCurrentSquad
              ? `Loaded into ${p.previousFranchise} 2027 current squad (retention/RTM eligible)`
              : 'Added to main auction pool'
          }
        ]
      };
    });

    await AuctionPool.insertMany(poolDocs);
  }

  await recordAudit({
    room: room._id,
    actor: organizerId,
    actorRole: 'organizer',
    action: 'room.created',
    targetType: 'AuctionRoom',
    targetId: room._id,
    details: { name: room.name, code: room.code, isPublic: room.isPublic }
  });

  return room;
}

export async function joinRoom({ code, inviteToken, userId }) {
  let room = null;
  if (inviteToken) {
    room = await AuctionRoom.findOne({ inviteToken });
  } else if (code) {
    room = await AuctionRoom.findOne({ code: code.toUpperCase().trim() });
  }
  if (!room) {
    throw fail('Auction room not found for that code or invitation link', 404, 'ROOM_NOT_FOUND');
  }

  await AuctionRoom.updateOne({ _id: room._id }, { $addToSet: { members: userId } });
  await recordAudit({
    room: room._id,
    actor: userId,
    actorRole: 'member',
    action: 'room.joined',
    targetType: 'AuctionRoom',
    targetId: room._id,
    details: { via: inviteToken ? 'inviteLink' : 'code' }
  });
  return room;
}

/**
 * Emergency/frictionless room entry by name:
 * If the entered name matches an existing guest participant already in the room
 * (checking Organizer first, then Franchise owners, then room members),
 * log back into that exact user account instead of creating a duplicate user.
 */
export async function enterRoomByName({ name, code, inviteToken, roomId }) {
  const cleanName = (name || '').trim();
  if (cleanName.length < 2) {
    throw fail('Please enter your name (at least 2 characters)', 400);
  }

  let room = null;
  if (inviteToken) {
    room = await AuctionRoom.findOne({ inviteToken }).populate('organizer').populate('members');
  } else if (code) {
    room = await AuctionRoom.findOne({ code: code.toUpperCase().trim() }).populate('organizer').populate('members');
  } else if (roomId) {
    room = await AuctionRoom.findById(roomId).populate('organizer').populate('members');
  }

  if (!room) {
    throw fail('Auction room not found for that code or invitation link', 404, 'ROOM_NOT_FOUND');
  }

  const normalized = cleanName.toLowerCase();
  const franchises = await Franchise.find({ room: room._id, owner: { $ne: null } }).populate('owner');
  const candidates = [];
  if (room.organizer) candidates.push(room.organizer);
  for (const f of franchises) {
    if (f.owner) candidates.push(f.owner);
  }
  for (const m of room.members || []) {
    if (m) candidates.push(m);
  }

  const matchedUser = candidates.find(
    (u) =>
      u &&
      typeof u.name === 'string' &&
      u.name.trim().toLowerCase() === normalized &&
      String(u.email || '').endsWith('@guest.arena.local')
  );

  if (matchedUser) {
    await AuctionRoom.updateOne({ _id: room._id }, { $addToSet: { members: matchedUser._id } });
    return {
      token: signToken(matchedUser),
      user: sanitizeUser(matchedUser),
      room,
      matchedExisting: true
    };
  }

  if (roomId && !room.isPublic && !code && !inviteToken) {
    throw fail('Join this private room with its room code or invitation link first', 403, 'ROOM_FORBIDDEN');
  }

  const created = await createGuestSession({ name: cleanName, role: 'spectator' });
  await AuctionRoom.updateOne({ _id: room._id }, { $addToSet: { members: created.user._id } });
  await recordAudit({
    room: room._id,
    actor: created.user._id,
    actorRole: 'member',
    action: 'room.joined',
    targetType: 'AuctionRoom',
    targetId: room._id,
    details: { via: inviteToken ? 'inviteLink' : code ? 'code' : 'direct', name: cleanName }
  });

  return {
    token: created.token,
    user: created.user,
    room,
    matchedExisting: false
  };
}

export async function updateRoomRules(roomId, patch, actorId) {
  const room = await AuctionRoom.findById(roomId);
  if (!room) throw fail('Room not found', 404);
  if (room.auction.state === 'live') {
    throw fail('Pause or settle live bidding before modifying room rules', 400);
  }

  const nextRules = {
    ...room.rules.toObject(),
    ...patch,
    recallRounds: 1
  };
  if (patch.retentionSlabs) {
    nextRules.retentionSlabs = {
      ...room.rules.retentionSlabs.toObject(),
      ...patch.retentionSlabs
    };
  }
  if (patch.xiConstraints) {
    nextRules.xiConstraints = {
      ...room.rules.xiConstraints.toObject(),
      ...patch.xiConstraints
    };
  }
  if (nextRules.minSquad > nextRules.maxSquad) {
    throw fail('Minimum squad size cannot exceed maximum squad size', 400);
  }

  // If in setup or retention before any spending, sync franchise initialPurse if changed
  if (patch.initialPurse && ['setup', 'retention'].includes(room.status)) {
    const anySpend = await Franchise.exists({
      room: roomId,
      $or: [{ retentionSpend: { $gt: 0 } }, { auctionSpend: { $gt: 0 } }]
    });
    if (!anySpend) {
      await Franchise.updateMany({ room: roomId }, { initialPurse: patch.initialPurse });
    }
  }

  room.rules = nextRules;
  await room.save();

  await recordAudit({
    room: roomId,
    actor: actorId,
    actorRole: 'organizer',
    action: 'room.rules-updated',
    targetType: 'AuctionRoom',
    targetId: roomId,
    details: { patch }
  });

  return room;
}

export async function createFranchise(roomId, input, actorId) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);

    let owner = null;
    if (input.ownerEmail) {
      owner = await User.findOne({ email: input.ownerEmail.toLowerCase(), role: 'owner' }).session(session);
      if (!owner) {
        throw fail('Register a user with the Franchise Owner role for that email first', 404);
      }
      const alreadyOwns = await Franchise.exists({ room: roomId, owner: owner._id }).session(session);
      if (alreadyOwns) {
        throw fail('That owner is already assigned to a franchise in this room', 409);
      }
    }

    const shortName =
      input.shortName ||
      input.name
        .split(/\s+/)
        .map((w) => w[0])
        .join('')
        .slice(0, 4)
        .toUpperCase();

    const [franchise] = await Franchise.create(
      [
        {
          room: roomId,
          name: input.name,
          shortName,
          color: input.color || '#38d399',
          logo: input.logo || '',
          owner: owner?._id || null,
          initialPurse: room.rules.initialPurse,
          rtmCardsRemaining: room.rules.rtmEnabled ? 1 : 0
        }
      ],
      sessionOpt(session)
    );

    if (owner) {
      await AuctionRoom.updateOne(
        { _id: roomId },
        { $addToSet: { members: owner._id } },
        sessionOpt(session)
      );
    }

    await PurseTransaction.create(
      [
        {
          room: roomId,
          franchise: franchise._id,
          type: 'initial',
          amount: room.rules.initialPurse,
          balanceAfter: room.rules.initialPurse,
          refModel: 'Franchise',
          refId: franchise._id,
          description: `Initial purse allocated for ${franchise.name}`,
          actor: actorId
        }
      ],
      sessionOpt(session)
    );

    await recordAudit(
      {
        room: roomId,
        actor: actorId,
        actorRole: 'organizer',
        action: 'franchise.created',
        targetType: 'Franchise',
        targetId: franchise._id,
        details: { name: franchise.name, shortName: franchise.shortName, ownerEmail: input.ownerEmail || null }
      },
      session
    );

    return franchise;
  }, `room:${roomId}`);
}

async function hasUserOrFranchiseTradeActivity(roomId, userId, franchiseId = null, session = null) {
  const or = [
    { proposedBy: userId },
    { receivingApprovedBy: userId },
    { 'approvals.user': userId }
  ];
  if (franchiseId) {
    or.push(
      { from: franchiseId, status: { $in: ['proposed', 'awaiting_organizer', 'approved', 'executed'] } },
      { to: franchiseId, status: { $in: ['awaiting_organizer', 'approved', 'executed'] } }
    );
  }
  return Boolean(await Trade.exists({ room: roomId, $or: or }).session(session));
}

export async function claimFranchise(roomId, franchiseId, userId, actorName = '') {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);

    if (room.organizer.equals(userId) && room.rules?.auctioneerMode !== 'auto') {
      throw fail('In manual mode, the organizer conducts the auction and cannot pick a team', 403);
    }

    const existingOwn = await Franchise.findOne({
      room: roomId,
      owner: userId,
      _id: { $ne: franchiseId }
    }).session(session);

    if (existingOwn) {
      throw fail(`You already picked ${existingOwn.name}. Release it before picking another team.`, 409);
    }

    const hasTraded = await hasUserOrFranchiseTradeActivity(roomId, userId, null, session);
    if (hasTraded) {
      throw fail('You cannot switch to another team after performing a trade operation', 403, 'TEAM_SWITCH_LOCKED');
    }

    const claimed = await Franchise.findOneAndUpdate(
      {
        _id: franchiseId,
        room: roomId,
        owner: null
      },
      { $set: { owner: userId } },
      { new: true, ...(session ? { session } : {}) }
    ).populate('owner', 'name email');

    if (!claimed) {
      throw fail('This team has already been picked by another player', 409);
    }

    await AuctionRoom.updateOne(
      { _id: roomId },
      { $addToSet: { members: userId } },
      sessionOpt(session)
    );

    await recordAudit(
      {
        room: roomId,
        actor: userId,
        actorRole: 'owner',
        action: 'franchise.claimed',
        targetType: 'Franchise',
        targetId: claimed._id,
        details: { franchiseName: claimed.name, shortName: claimed.shortName, playerName: actorName }
      },
      session
    );

    return claimed;
  }, `room:${roomId}`);
}

export async function releaseFranchise(roomId, franchiseId, actor) {
  return runAtomic(async (session) => {
    const room = await AuctionRoom.findById(roomId).session(session);
    if (!room) throw fail('Room not found', 404);

    const team = await Franchise.findOne({ _id: franchiseId, room: roomId }).session(session);
    if (!team) throw fail('Franchise not found', 404);

    const isOrg = actor.role === 'organizer' && room.organizer.equals(actor._id);
    const isCurrentOwner = team.owner && team.owner.equals(actor._id);
    if (!isOrg && !isCurrentOwner) {
      throw fail('You cannot release a franchise you do not control', 403);
    }

    if (!['setup', 'retention'].includes(room.status) && (isCurrentOwner || !isOrg)) {
      throw fail('Cannot release or switch teams after the auction has started', 403, 'TEAM_SWITCH_LOCKED');
    }

    const hasTraded = await hasUserOrFranchiseTradeActivity(roomId, actor._id, team._id, session);
    if (hasTraded && (isCurrentOwner || !isOrg)) {
      throw fail('Cannot release or switch teams after performing a trade operation', 403, 'TEAM_SWITCH_LOCKED');
    }

    team.owner = null;
    await team.save(sessionOpt(session));

    await recordAudit(
      {
        room: roomId,
        actor: actor._id,
        actorRole: actor.role,
        action: 'franchise.released',
        targetType: 'Franchise',
        targetId: team._id,
        details: { franchiseName: team.name }
      },
      session
    );

    return team;
  }, `room:${roomId}`);
}

export async function assignFranchiseOwner(roomId, franchiseId, email, actorId) {
  let owner = null;
  if (email) {
    owner = await User.findOne({ email: email.toLowerCase(), role: 'owner' });
    if (!owner) {
      throw fail('No Franchise Owner account found with that email', 404);
    }
    const existing = await Franchise.findOne({ room: roomId, owner: owner._id, _id: { $ne: franchiseId } });
    if (existing) {
      throw fail(`This owner is already assigned to ${existing.name}`, 409);
    }
  }

  const franchise = await Franchise.findOneAndUpdate(
    { _id: franchiseId, room: roomId },
    { owner: owner?._id || null },
    { new: true }
  ).populate('owner', 'name email');

  if (!franchise) throw fail('Franchise not found in this room', 404);

  if (owner) {
    await AuctionRoom.updateOne({ _id: roomId }, { $addToSet: { members: owner._id } });
  }

  await recordAudit({
    room: roomId,
    actor: actorId,
    actorRole: 'organizer',
    action: 'franchise.owner-assigned',
    targetType: 'Franchise',
    targetId: franchise._id,
    details: { ownerId: owner?._id || null, email: email || null }
  });

  return franchise;
}

export async function getSharedRoomSnapshot(roomId) {
  const room = await AuctionRoom.findById(roomId)
    .populate('organizer', 'name email')
    .populate('auction.player')
    .populate('auction.poolEntry')
    .populate('auction.leader', 'name shortName color logo')
    .lean();

  if (!room) throw fail('Room not found', 404);

  const [franchises, poolEntries, retentions, unsoldEntries, trades, playingXIs, bids] = await Promise.all([
    Franchise.find({ room: roomId })
      .populate('owner', 'name email')
      .populate({
        path: 'players',
        populate: { path: 'player' }
      })
      .sort({ createdAt: 1 })
      .lean(),
    AuctionPool.find({ room: roomId, status: { $ne: 'removed' } })
      .populate('player')
      .populate('franchise', 'name shortName color logo')
      .sort({ order: 1, createdAt: 1 })
      .lean(),
    Retention.find({ room: roomId })
      .populate('player')
      .populate('franchise', 'name shortName color')
      .sort({ slotNumber: 1 })
      .lean(),
    UnsoldPlayer.find({ room: roomId })
      .populate('player')
      .populate('poolEntry')
      .sort({ createdAt: -1 })
      .lean(),
    Trade.find({ room: roomId })
      .populate('from', 'name shortName color logo owner')
      .populate('to', 'name shortName color logo owner')
      .populate({ path: 'offeredPlayers', populate: { path: 'player' } })
      .populate({ path: 'requestedPlayers', populate: { path: 'player' } })
      .sort({ createdAt: -1 })
      .lean(),
    PlayingXI.find({ room: roomId })
      .populate('franchise', 'name shortName color logo')
      .populate({ path: 'players', populate: { path: 'player' } })
      .populate({ path: 'bench', populate: { path: 'player' } })
      .populate({ path: 'captain', populate: { path: 'player' } })
      .populate({ path: 'viceCaptain', populate: { path: 'player' } })
      .populate({ path: 'wicketkeeper', populate: { path: 'player' } })
      .lean(),
    room.auction?.sessionId
      ? Bid.find({ room: roomId, auctionSession: room.auction.sessionId })
          .sort({ createdAt: -1 })
          .limit(30)
          .populate('franchise', 'name shortName color logo')
          .lean()
      : Promise.resolve([])
  ]);

  const activePoolSerialized = room.auction?.poolEntry
    ? serializePoolEntry({
        ...room.auction.poolEntry,
        player: room.auction.player
      })
    : null;

  return {
    room: {
      ...room,
      auction: {
        ...room.auction,
        activeEntry: activePoolSerialized
      }
    },
    franchises: franchises.map(computeFranchiseSummary),
    players: poolEntries.map(serializePoolEntry),
    retentions,
    unsoldPlayers: unsoldEntries.map((u) => ({
      ...u,
      poolEntry: u.poolEntry ? serializePoolEntry({ ...u.poolEntry, player: u.player }) : null,
      offeredOffered: undefined
    })),
    trades: trades.map((t) => ({
      ...t,
      offeredPlayers: (t.offeredPlayers || []).map(serializePoolEntry),
      requestedPlayers: (t.requestedPlayers || []).map(serializePoolEntry)
    })),
    playingXIs: playingXIs.map((xi) => ({
      ...xi,
      players: (xi.players || []).map(serializePoolEntry),
      bench: (xi.bench || []).map(serializePoolEntry),
      captain: serializePoolEntry(xi.captain),
      viceCaptain: serializePoolEntry(xi.viceCaptain),
      wicketkeeper: serializePoolEntry(xi.wicketkeeper)
    })),
    bids,
    serverNow: new Date().toISOString()
  };
}

export function personalizeSnapshot(sharedSnap, userId) {
  const currentUserFranchise =
    sharedSnap.franchises.find((f) => f.owner && String(f.owner._id || f.owner) === String(userId))?._id || null;
  return {
    ...sharedSnap,
    currentUserFranchise
  };
}

export async function getRoomSnapshot(roomId, userId) {
  const shared = await getSharedRoomSnapshot(roomId);
  return personalizeSnapshot(shared, userId);
}
