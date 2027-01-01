import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { LAKH } from './constants.js';
import { parseCSV } from '../utils/csvXlsx.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const STANDARD_IPL_TEAMS = [
  ['Chennai Super Kings', 'CSK', '#eab308', '/logos/CSK.png'],
  ['Mumbai Indians', 'MI', '#3b82f6', '/logos/MI.png'],
  ['Royal Challengers Bengaluru', 'RCB', '#ef4444', '/logos/RCB.png'],
  ['Kolkata Knight Riders', 'KKR', '#a855f7', '/logos/KKR.png'],
  ['Sunrisers Hyderabad', 'SRH', '#f97316', '/logos/SRH.png'],
  ['Rajasthan Royals', 'RR', '#ec4899', '/logos/RR.png'],
  ['Delhi Capitals', 'DC', '#06b6d4', '/logos/DC.png'],
  ['Punjab Kings', 'PBKS', '#f43f5e', '/logos/PBKS.png'],
  ['Gujarat Titans', 'GT', '#38bdf8', '/logos/GT.png'],
  ['Lucknow Super Giants', 'LSG', '#22c55e', '/logos/LSG.png']
];

function mapRole(rawRole, auctionSet = '') {
  const r = String(rawRole || '').trim().toLowerCase();
  const s = String(auctionSet || '').trim().toLowerCase();
  if (r.includes('wicket')) return 'Wicketkeeper';
  if (r.includes('all')) return 'All-rounder';
  if (r.includes('fast') || s.includes('fast')) return 'Fast bowler';
  if (r.includes('spin') || s.includes('spin')) return 'Spinner';
  if (r === 'bowler' || r.includes('bowl')) return 'Bowler';
  return 'Batter';
}

let cachedPlayers = null;

export function getSamplePlayers500() {
  if (cachedPlayers) return cachedPlayers;

  const csvPath = path.join(__dirname, 'players_500.csv');
  const rows = parseCSV(fs.readFileSync(csvPath, 'utf8'));

  cachedPlayers = rows.map((row, idx) => {
    const externalId = Number(row.player_id || idx + 1);
    const isCurrentSquad = String(row.ipl_experience || '').toLowerCase().includes('current ipl squad');
    const rawFranchise = (row.ipl_franchise || '').trim();
    const previousFranchise = rawFranchise === 'None' ? '' : rawFranchise;
    const role = mapRole(row.role, row.auction_set);
    const capped = String(row.status || '').trim().toLowerCase() === 'capped';
    const overseas = String(row.origin || '').trim().toLowerCase() === 'overseas';
    const basePrice = Math.max(10 * LAKH, Number(row.base_price_inr_lakhs || 30) * LAKH);

    return {
      externalId,
      name: row.player_name,
      nationality: row.country || 'India',
      overseas,
      role,
      capped,
      defaultBasePrice: basePrice,
      previousFranchise,
      iplExperience: row.ipl_experience || '',
      isCurrentSquad,
      defaultSet: row.auction_set || 'Marquee Players',
      battingStyle: 'Right-hand bat',
      bowlingStyle:
        role === 'Fast bowler'
          ? 'Right-arm fast'
          : role === 'Spinner'
            ? 'Right-arm spin'
            : role === 'Bowler' || role === 'All-rounder'
              ? 'Right-arm bowler'
              : 'None',
      skillset: [
        row.auction_set || '',
        capped ? 'Capped' : 'Uncapped',
        isCurrentSquad ? `2027 Squad (${previousFranchise})` : row.ipl_experience || 'Auction Pool'
      ].filter(Boolean),
      stats: {},
      statsSource: 'sample',
      sampleStats: true
    };
  });

  return cachedPlayers;
}

export async function syncMasterPlayersCatalog(PlayerModel) {
  const allPlayers = getSamplePlayers500();
  if (!allPlayers.length) return;
  const validNames = allPlayers.map((p) => p.name);

  // Remove any stale extra seeded players outside the 272-player Excel set catalog
  const stalePlayers = await PlayerModel.find({
    sampleStats: true,
    name: { $nin: validNames }
  })
    .select('_id')
    .lean();

  if (stalePlayers.length) {
    const staleIds = stalePlayers.map((p) => p._id);
    const PoolModel = mongoose.models.AuctionPool;
    if (PoolModel) {
      await PoolModel.deleteMany({
        player: { $in: staleIds },
        status: { $in: ['pool', 'available', 'removed'] }
      });
    }
    await PlayerModel.deleteMany({ _id: { $in: staleIds } });
  }

  await PlayerModel.bulkWrite(
    allPlayers.map((p) => ({
      updateOne: {
        filter: { name: p.name },
        update: {
          $set: {
            nationality: p.nationality,
            overseas: p.overseas,
            role: p.role,
            capped: p.capped,
            defaultBasePrice: p.defaultBasePrice,
            previousFranchise: p.previousFranchise,
            iplExperience: p.iplExperience,
            isCurrentSquad: p.isCurrentSquad,
            defaultSet: p.defaultSet,
            bowlingStyle: p.bowlingStyle,
            skillset: p.skillset,
            externalId: p.externalId
          },
          $setOnInsert: {
            name: p.name,
            battingStyle: p.battingStyle,
            stats: p.stats,
            statsSource: p.statsSource,
            sampleStats: p.sampleStats
          }
        },
        upsert: true
      }
    }))
  );
}
