import { CRORE, PLAYER_ROLES } from '../config/constants.js';
import { AuctionPool, AuctionRoom, Player } from '../models/index.js';
import { parseCurrencyToRupees } from '../utils/currency.js';
import { parseCSV, parseXLSX } from '../utils/csvXlsx.js';
import { fail } from '../utils/errors.js';
import { recordAudit } from './auditService.js';
import { serializePoolEntry } from './roomService.js';

export async function listMasterPlayers({ search = '', role = '', nationality = '', overseas = '', capped = '', previousFranchise = '' } = {}) {
  const filter = {};
  if (role) filter.role = role;
  if (nationality) filter.nationality = new RegExp(nationality, 'i');
  if (previousFranchise) filter.previousFranchise = new RegExp(previousFranchise, 'i');
  if (overseas === 'true' || overseas === true) filter.overseas = true;
  if (overseas === 'false' || overseas === false) filter.overseas = false;
  if (capped === 'true' || capped === true) filter.capped = true;
  if (capped === 'false' || capped === false) filter.capped = false;
  if (search) {
    const regex = new RegExp(search.trim(), 'i');
    filter.$or = [{ name: regex }, { nationality: regex }, { previousFranchise: regex }, { skillset: regex }];
  }

  return Player.find(filter).sort({ createdAt: -1, name: 1 }).lean();
}

export async function getPlayerDetail(playerId, roomId = null) {
  const player = await Player.findById(playerId).lean();
  if (!player) throw fail('Player not found', 404);

  let poolEntry = null;
  if (roomId) {
    const rawPool = await AuctionPool.findOne({ room: roomId, player: playerId })
      .populate('player')
      .populate('franchise', 'name shortName color')
      .populate('history.franchise', 'name shortName color')
      .populate('history.fromFranchise', 'name shortName color')
      .populate('history.toFranchise', 'name shortName color')
      .lean();
    if (rawPool) {
      poolEntry = serializePoolEntry(rawPool);
    }
  }

  return { player, poolEntry };
}

export async function createMasterPlayer(input, userId) {
  const overseas =
    input.overseas !== undefined ? input.overseas : input.nationality.toLowerCase() !== 'india';
  const sampleStats = input.sampleStats !== undefined ? input.sampleStats : input.statsSource !== 'verified';

  return Player.create({
    ...input,
    overseas,
    sampleStats,
    defaultSet: input.defaultSet || defaultSetForPlayer({ ...input, overseas }),
    createdBy: userId
  });
}

export async function updateMasterPlayer(playerId, patch) {
  const player = await Player.findById(playerId);
  if (!player) throw fail('Master player not found', 404);

  Object.assign(player, patch);
  if (patch.nationality && patch.overseas === undefined) {
    player.overseas = patch.nationality.toLowerCase() !== 'india';
  }
  if (patch.statsSource) {
    player.sampleStats = patch.statsSource !== 'verified';
  }
  await player.save();
  return player;
}

export async function deleteMasterPlayer(playerId) {
  const usedInActiveRoom = await AuctionPool.exists({
    player: playerId,
    status: { $in: ['retained', 'active', 'sold'] }
  });
  if (usedInActiveRoom) {
    throw fail('Cannot delete a player currently retained, active, or sold in an auction room', 400);
  }
  await AuctionPool.deleteMany({ player: playerId });
  const deleted = await Player.findByIdAndDelete(playerId);
  if (!deleted) throw fail('Master player not found', 404);
  return { deleted: true };
}

function defaultSetForPlayer(player) {
  if (!player.capped) return 'Uncapped Players';
  if (player.role === 'Batter') return 'Batters';
  if (player.role === 'Wicketkeeper') return 'Wicketkeepers';
  if (player.role === 'All-rounder') return 'All-Rounders';
  if (player.role === 'Fast bowler') return 'Fast Bowlers';
  if (player.role === 'Spinner') return 'Spinners';
  return 'Batters';
}

function normalizeImportedRole(raw) {
  const val = String(raw || '').trim().toLowerCase();
  if (val.includes('wicket') || val === 'wk') return 'Wicketkeeper';
  if (val.includes('all')) return 'All-rounder';
  if (val === 'bowler') return 'Bowler';
  if (val.includes('fast') || val.includes('pace') || val.includes('seam')) return 'Fast bowler';
  if (val.includes('spin')) return 'Spinner';
  if (val.includes('bat')) return 'Batter';
  return PLAYER_ROLES.includes(raw) ? raw : 'Batter';
}

function parseBool(val, fallback = false) {
  if (typeof val === 'boolean') return val;
  const s = String(val ?? '').trim().toLowerCase();
  if (!s) return fallback;
  return ['true', '1', 'yes', 'y', 'overseas', 'capped'].includes(s);
}

export async function importPlayersFromBuffer({ buffer, filename, text, userId, roomId = null }) {
  let rows = [];
  const lower = (filename || '').toLowerCase();
  if (lower.endsWith('.xlsx')) {
    rows = parseXLSX(buffer);
  } else {
    const csvText = text ?? buffer?.toString('utf8') ?? '';
    rows = parseCSV(csvText);
  }

  if (!rows.length) {
    throw fail('No valid player rows found in uploaded file', 400);
  }

  const created = [];
  const updated = [];
  const skipped = [];

  for (const row of rows) {
    const name = (row.name || row.player_name || row.player || '').trim();
    if (!name) {
      skipped.push({ row, reason: 'Missing player name' });
      continue;
    }

    const nationality = (row.nationality || row.country || 'India').trim() || 'India';
    const overseas =
      row.overseas !== undefined && row.overseas !== ''
        ? parseBool(row.overseas)
        : nationality.toLowerCase() !== 'india';
    const role = normalizeImportedRole(row.role || row.primary_role);
    const capped =
      row.capped !== undefined && row.capped !== '' ? parseBool(row.capped, true) : true;
    const basePrice =
      parseCurrencyToRupees(row.base_price || row.baseprice || row.price) ||
      (capped ? 2 * CRORE : 3_000_000);
    const skillset = String(row.skillset || row.skills || '')
      .split(/[;|,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const statsSource = String(row.stats_source || row.statssource || '').toLowerCase() === 'verified' ? 'verified' : 'sample';

    const payload = {
      name,
      photo: row.photo || row.image || '',
      nationality,
      overseas,
      role,
      battingStyle: row.batting_style || row.battingstyle || 'Right-hand bat',
      bowlingStyle: row.bowling_style || row.bowlingstyle || 'None',
      skillset,
      capped,
      defaultBasePrice: basePrice,
      previousFranchise: row.previous_franchise || row.previousfranchise || row.team || '',
      defaultSet: row.set || row.auction_set || defaultSetForPlayer({ role, capped, overseas }),
      stats: {
        matches: Number(row.matches || 0) || 0,
        runs: Number(row.runs || 0) || 0,
        battingAvg: Number(row.batting_avg || row.avg || 0) || 0,
        strikeRate: Number(row.strike_rate || row.sr || 0) || 0,
        wickets: Number(row.wickets || 0) || 0,
        economy: Number(row.economy || row.econ || 0) || 0
      },
      statsSource,
      sampleStats: statsSource !== 'verified',
      createdBy: userId
    };

    let doc = await Player.findOne({ name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
    if (doc) {
      Object.assign(doc, payload);
      await doc.save();
      updated.push(doc);
    } else {
      doc = await Player.create(payload);
      created.push(doc);
    }

    if (roomId) {
      const existsInPool = await AuctionPool.exists({ room: roomId, player: doc._id });
      if (!existsInPool) {
        const count = await AuctionPool.countDocuments({ room: roomId });
        await AuctionPool.create({
          room: roomId,
          player: doc._id,
          set: payload.defaultSet,
          order: count,
          basePrice: payload.defaultBasePrice,
          originalBasePrice: payload.defaultBasePrice,
          previousFranchise: payload.previousFranchise,
          status: 'available',
          history: [{ type: 'added', round: 'setup', price: payload.defaultBasePrice, note: 'Imported via CSV/XLSX' }]
        });
      }
    }
  }

  if (roomId) {
    await recordAudit({
      room: roomId,
      actor: userId,
      actorRole: 'organizer',
      action: 'pool.imported',
      details: { created: created.length, updated: updated.length, skipped: skipped.length }
    });
  }

  return { createdCount: created.length, updatedCount: updated.length, skippedCount: skipped.length, skipped };
}

export async function addPlayersToRoomPool(roomId, { playerIds, set, basePrice, previousFranchise }, actorId) {
  const room = await AuctionRoom.findById(roomId);
  if (!room) throw fail('Room not found', 404);

  const players = await Player.find({ _id: { $in: playerIds } }).lean();
  if (!players.length) throw fail('No matching master players found', 404);

  let orderBase = await AuctionPool.countDocuments({ room: roomId });
  const initialStatus = room.status === 'retention' || room.status === 'setup' ? 'available' : 'available';
  const added = [];
  const skipped = [];

  for (const player of players) {
    const existing = await AuctionPool.findOne({ room: roomId, player: player._id });
    if (existing && existing.status !== 'removed') {
      skipped.push({ playerId: player._id, name: player.name, reason: 'Already in room pool' });
      continue;
    }

    const effectiveBasePrice = basePrice || player.defaultBasePrice || 2_000_000;
    const effectiveSet = set || player.defaultSet || defaultSetForPlayer(player);
    const prevTeam = previousFranchise !== undefined ? previousFranchise : player.previousFranchise || '';

    if (existing && existing.status === 'removed') {
      existing.status = initialStatus;
      existing.set = effectiveSet;
      existing.basePrice = effectiveBasePrice;
      existing.originalBasePrice = effectiveBasePrice;
      existing.previousFranchise = prevTeam;
      existing.order = orderBase++;
      existing.history.push({ type: 'added', round: 'setup', price: effectiveBasePrice, note: 'Re-added to pool' });
      await existing.save();
      added.push(existing);
    } else {
      const entry = await AuctionPool.create({
        room: roomId,
        player: player._id,
        set: effectiveSet,
        order: orderBase++,
        basePrice: effectiveBasePrice,
        originalBasePrice: effectiveBasePrice,
        previousFranchise: prevTeam,
        status: initialStatus,
        history: [{ type: 'added', round: 'setup', price: effectiveBasePrice, note: 'Added to auction pool' }]
      });
      added.push(entry);
    }
  }

  await recordAudit({
    room: roomId,
    actor: actorId,
    actorRole: 'organizer',
    action: 'pool.players-added',
    details: { addedCount: added.length, skippedCount: skipped.length }
  });

  return { addedCount: added.length, skippedCount: skipped.length, skipped };
}

export async function updatePoolEntry(roomId, poolEntryId, patch, actorId) {
  const entry = await AuctionPool.findOne({ _id: poolEntryId, room: roomId });
  if (!entry) throw fail('Auction pool entry not found', 404);
  if (['sold', 'active', 'retained'].includes(entry.status)) {
    throw fail(`Cannot edit a player whose status is ${entry.status}`, 400);
  }

  if (patch.set !== undefined) entry.set = patch.set;
  if (patch.order !== undefined) entry.order = patch.order;
  if (patch.basePrice !== undefined) entry.basePrice = patch.basePrice;
  if (patch.previousFranchise !== undefined) entry.previousFranchise = patch.previousFranchise;
  await entry.save();

  await recordAudit({
    room: roomId,
    actor: actorId,
    actorRole: 'organizer',
    action: 'pool.entry-updated',
    targetType: 'AuctionPool',
    targetId: entry._id,
    details: patch
  });

  return entry;
}

export async function removePoolEntry(roomId, poolEntryId, actorId) {
  const entry = await AuctionPool.findOne({ _id: poolEntryId, room: roomId });
  if (!entry) throw fail('Pool entry not found', 404);
  if (['sold', 'active', 'retained'].includes(entry.status)) {
    throw fail(`Cannot remove a player who is currently ${entry.status}`, 400);
  }

  await AuctionPool.deleteOne({ _id: entry._id });
  await recordAudit({
    room: roomId,
    actor: actorId,
    actorRole: 'organizer',
    action: 'pool.entry-removed',
    targetType: 'AuctionPool',
    targetId: entry._id
  });
  return { removed: true };
}

export async function reorderPoolEntries(roomId, orderedIds, actorId) {
  await Promise.all(
    orderedIds.map((id, index) =>
      AuctionPool.updateOne({ _id: id, room: roomId }, { $set: { order: index } })
    )
  );
  await recordAudit({
    room: roomId,
    actor: actorId,
    actorRole: 'organizer',
    action: 'pool.reordered',
    details: { count: orderedIds.length }
  });
  return { reordered: orderedIds.length };
}
