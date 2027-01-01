export const LAKH = 100_000;
export const CRORE = 10_000_000;

export const DEFAULT_INITIAL_PURSE = 150 * CRORE; // ₹150 Cr = 1,500,000,000

export const PLAYER_ROLES = [
  'Batter',
  'Wicketkeeper',
  'All-rounder',
  'Bowler',
  'Fast bowler',
  'Spinner'
];

export const DEFAULT_AUCTION_SETS = [
  'Marquee Players',
  'Capped Batsmen',
  'Capped Wicketkeepers',
  'Capped All-Rounders',
  'Capped Fast Bowlers',
  'Capped Spin Bowlers',
  'Uncapped IPL Batsmen',
  'Uncapped IPL Wicketkeepers',
  'Uncapped IPL All-Rounders',
  'Uncapped IPL Fast Bowlers',
  'Uncapped IPL Spin Bowlers',
  'Uncapped IPL Bowlers',
  'New Uncapped Batsmen',
  'New Uncapped Wicketkeepers',
  'New Uncapped All-Rounders',
  'New Uncapped Bowlers'
];

export const DEFAULT_RETENTION_SLABS_2025 = {
  preset: 'ipl-2025',
  capped: [18 * CRORE, 14 * CRORE, 11 * CRORE, 18 * CRORE, 14 * CRORE],
  uncapped: 4 * CRORE,
  maxCapped: 5,
  maxUncapped: 2,
  maxTotal: 6
};

export const DEFAULT_QUICK_BIDS = [
  { amount: 2 * CRORE, enabled: true, label: '+₹2 Cr' },
  { amount: 5 * CRORE, enabled: true, label: '+₹5 Cr' },
  { amount: 10 * CRORE, enabled: true, label: '+₹10 Cr' }
];

export const DEFAULT_XI_CONSTRAINTS = {
  maxOverseas: 4,
  minWicketkeepers: 1,
  minBowlers: 5
};

export const DEFAULT_ROOM_RULES = {
  auctioneerMode: 'manual',
  initialPurse: DEFAULT_INITIAL_PURSE,
  minSquad: 11,
  maxSquad: 25,
  maxOverseas: 8,
  recallRounds: 1,
  trading: true,
  allowPreAuctionTrades: true,
  allowPostAuctionTrades: true,
  allowCashOnlyTrades: true,
  requireOrganizerTradeApproval: true,
  tradeDeadline: null,
  rtmEnabled: true,
  timerSeconds: 15,
  quickBids: DEFAULT_QUICK_BIDS,
  retentionSlabs: DEFAULT_RETENTION_SLABS_2025,
  sets: DEFAULT_AUCTION_SETS,
  xiConstraints: DEFAULT_XI_CONSTRAINTS
};

export const EVALUATION_DIMENSIONS = [
  { key: 'overallStrength', label: 'Overall Strength' },
  { key: 'battingStrength', label: 'Batting Strength' },
  { key: 'powerplayBatting', label: 'Powerplay Batting' },
  { key: 'middleOverBatting', label: 'Middle-Over Batting' },
  { key: 'deathOverBatting', label: 'Death-Over Batting' },
  { key: 'powerplayBowling', label: 'Powerplay Bowling' },
  { key: 'middleOverBowling', label: 'Middle-Over Bowling' },
  { key: 'deathOverBowling', label: 'Death-Over Bowling' },
  { key: 'paceDepth', label: 'Pace Depth' },
  { key: 'spinDepth', label: 'Spin Depth' },
  { key: 'allRounderStrength', label: 'All-Rounder Strength' },
  { key: 'wicketkeeping', label: 'Wicketkeeping' },
  { key: 'overseasUtilization', label: 'Overseas Utilization' },
  { key: 'squadBalance', label: 'Squad Balance' },
  { key: 'benchStrength', label: 'Bench Strength' },
  { key: 'weaknessesAndImprovements', label: 'Weaknesses & Improvements' }
];

export const DEFAULT_EVALUATION_PROMPT = `Evaluate each IPL franchise's squad and/or Playing XI strictly on player roles, phase coverage (Powerplay, Middle Overs, Death Overs), bowling depth (pace and spin), all-rounder balance, wicketkeeping security, overseas slot efficiency, and bench strength. Highlight actionable weaknesses and trade/auction improvements.`;
