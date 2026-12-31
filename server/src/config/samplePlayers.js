import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAKH } from './constants.js';
import { parseCSV } from '../utils/csvXlsx.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const STANDARD_IPL_TEAMS = [
  ['Chennai Super Kings', 'CSK', '#eab308', 'crest:csk'],
  ['Mumbai Indians', 'MI', '#3b82f6', 'crest:mi'],
  ['Royal Challengers Bengaluru', 'RCB', '#ef4444', 'crest:rcb'],
  ['Kolkata Knight Riders', 'KKR', '#a855f7', 'crest:kkr'],
  ['Sunrisers Hyderabad', 'SRH', '#f97316', 'crest:srh'],
  ['Rajasthan Royals', 'RR', '#ec4899', 'crest:rr'],
  ['Delhi Capitals', 'DC', '#06b6d4', 'crest:dc'],
  ['Punjab Kings', 'PBKS', '#f43f5e', 'crest:pbks'],
  ['Gujarat Titans', 'GT', '#38bdf8', 'crest:gt'],
  ['Lucknow Super Giants', 'LSG', '#22c55e', 'crest:lsg']
];

function mapRole(rawRole, auctionSet = '') {
  const r = String(rawRole || '').trim().toLowerCase();
  const s = String(auctionSet || '').trim().toLowerCase();
  if (r.includes('wicket')) return 'Wicketkeeper';
  if (r.includes('all')) return 'All-rounder';
  if (r === 'bowler' || r.includes('bowl')) {
    if (s.includes('fast')) return 'Fast bowler';
    if (s.includes('spin')) return 'Spinner';
    return 'Bowler';
  }
  if (r.includes('fast')) return 'Fast bowler';
  if (r.includes('spin')) return 'Spinner';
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
