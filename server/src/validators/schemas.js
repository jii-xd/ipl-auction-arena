import { z } from 'zod';
import { PLAYER_ROLES } from '../config/constants.js';

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  role: z.enum(['organizer', 'owner', 'spectator']).default('spectator')
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1)
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  favoriteTeam: z.string().trim().max(80).optional(),
  bio: z.string().trim().max(300).optional(),
  avatar: z.string().trim().max(500).optional(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8).max(128).optional()
});

const quickBidItemSchema = z.object({
  amount: z.number().int().positive(),
  enabled: z.boolean(),
  label: z.string().max(30).optional()
});

export const roomRulesPatchSchema = z.object({
  auctioneerMode: z.enum(['manual', 'auto']).optional(),
  initialPurse: z.number().int().positive().optional(),
  minSquad: z.number().int().min(1).max(25).optional(),
  maxSquad: z.number().int().min(11).max(30).optional(),
  maxOverseas: z.number().int().min(0).max(15).optional(),
  trading: z.boolean().optional(),
  allowPreAuctionTrades: z.boolean().optional(),
  allowPostAuctionTrades: z.boolean().optional(),
  allowCashOnlyTrades: z.boolean().optional(),
  requireOrganizerTradeApproval: z.boolean().optional(),
  tradeDeadline: z.string().datetime().nullable().optional(),
  rtmEnabled: z.boolean().optional(),
  timerSeconds: z.number().int().min(5).max(120).optional(),
  quickBids: z.array(quickBidItemSchema).min(1).max(6).optional(),
  retentionSlabs: z
    .object({
      preset: z.string().optional(),
      capped: z.array(z.number().int().nonnegative()).min(1).max(6).optional(),
      uncapped: z.number().int().nonnegative().optional(),
      maxCapped: z.number().int().min(0).max(6).optional(),
      maxUncapped: z.number().int().min(0).max(6).optional(),
      maxTotal: z.number().int().min(0).max(8).optional()
    })
    .optional(),
  sets: z.array(z.string().trim().min(1).max(60)).min(1).max(20).optional(),
  xiConstraints: z
    .object({
      maxOverseas: z.number().int().min(0).max(11).optional(),
      minWicketkeepers: z.number().int().min(0).max(5).optional(),
      minBowlers: z.number().int().min(0).max(11).optional()
    })
    .optional()
});

export const createRoomSchema = z.object({
  name: z.string().trim().min(3).max(100),
  isPublic: z.boolean().default(true),
  seedStandardTeams: z.boolean().default(false),
  seedSamplePlayers: z.boolean().default(false),
  rules: roomRulesPatchSchema.optional()
});

export const joinRoomSchema = z.object({
  code: z.string().trim().min(4).max(12).optional(),
  inviteToken: z.string().trim().min(6).max(64).optional()
});

export const createFranchiseSchema = z.object({
  name: z.string().trim().min(2).max(80),
  shortName: z.string().trim().min(2).max(8).optional(),
  color: z.string().trim().max(20).optional(),
  logo: z.string().trim().max(500).optional(),
  ownerEmail: z.string().trim().email().optional()
});

export const assignOwnerSchema = z.object({
  email: z.string().trim().email().nullable()
});

const playerStatsSchema = z.object({
  matches: z.number().int().nonnegative().optional(),
  innings: z.number().int().nonnegative().optional(),
  runs: z.number().int().nonnegative().optional(),
  highScore: z.string().max(15).optional(),
  battingAvg: z.number().nonnegative().optional(),
  strikeRate: z.number().nonnegative().optional(),
  hundreds: z.number().int().nonnegative().optional(),
  fifties: z.number().int().nonnegative().optional(),
  wickets: z.number().int().nonnegative().optional(),
  economy: z.number().nonnegative().optional(),
  bowlingAvg: z.number().nonnegative().optional(),
  bestBowling: z.string().max(15).optional(),
  catches: z.number().int().nonnegative().optional(),
  stumpings: z.number().int().nonnegative().optional()
});

export const masterPlayerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  photo: z.string().trim().max(500).optional(),
  nationality: z.string().trim().min(2).max(60).default('India'),
  overseas: z.boolean().optional(),
  role: z.enum(PLAYER_ROLES),
  battingStyle: z.string().trim().max(60).optional(),
  bowlingStyle: z.string().trim().max(60).optional(),
  skillset: z.array(z.string().trim().min(1).max(40)).default([]),
  capped: z.boolean().default(true),
  defaultBasePrice: z.number().int().positive().default(2_000_000),
  previousFranchise: z.string().trim().max(60).optional(),
  defaultSet: z.string().trim().max(60).optional(),
  stats: playerStatsSchema.optional(),
  statsSource: z.enum(['sample', 'verified']).default('sample'),
  sampleStats: z.boolean().optional(),
  bio: z.string().trim().max(500).optional()
});

export const addToPoolSchema = z.object({
  playerIds: z.array(z.string()).min(1).max(200),
  set: z.string().trim().min(1).max(60).optional(),
  basePrice: z.number().int().positive().optional(),
  previousFranchise: z.string().trim().max(60).optional()
});

export const updatePoolEntrySchema = z.object({
  set: z.string().trim().min(1).max(60).optional(),
  order: z.number().int().nonnegative().optional(),
  basePrice: z.number().int().positive().optional(),
  previousFranchise: z.string().trim().max(60).optional()
});

export const reorderPoolSchema = z.object({
  orderedIds: z.array(z.string()).min(1)
});

export const submitRetentionSchema = z.object({
  franchiseId: z.string().optional(),
  playerIds: z.array(z.string()).max(8)
});

export const nominateSchema = z.object({
  poolEntryId: z.string()
});

export const bidSchema = z.object({
  playerId: z.string(),
  poolEntryId: z.string().optional(),
  amount: z.number().int().positive(),
  quick: z.boolean().default(false),
  requestId: z.string().min(6).max(120)
});

export const settleSchema = z.object({
  outcome: z.enum(['sold', 'unsold']),
  addToUnsold: z.boolean().optional()
});

export const correctionSchema = z.object({
  type: z.enum(['undo_last_bid', 'revert_last_settlement', 'cancel_nomination']),
  note: z.string().trim().min(3).max(300)
});

export const unsoldDecisionSchema = z.object({
  addToUnsoldPool: z.boolean(),
  recallBasePrice: z.number().int().positive().optional()
});

export const movePoolToUnsoldSchema = z.object({
  moveAll: z.boolean().default(false),
  poolEntryIds: z.array(z.string()).default([]),
  set: z.string().trim().max(60).optional(),
  includeInRecall: z.boolean().default(false)
});

export const bulkUnsoldDecisionSchema = z.object({
  poolEntryIds: z.array(z.string()).min(1).max(600),
  addToUnsoldPool: z.boolean()
});

export const proposeTradeSchema = z.object({
  type: z.enum(['player_for_player', 'player_plus_cash', 'multi_player', 'player_for_cash']),
  toFranchiseId: z.string(),
  offeredPlayerIds: z.array(z.string()).default([]),
  requestedPlayerIds: z.array(z.string()).default([]),
  cash: z.number().int().nonnegative().default(0),
  cashDirection: z.enum(['from_to_to', 'to_from']).default('from_to_to'),
  note: z.string().trim().max(400).optional()
});

export const tradeDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject', 'cancel']),
  reason: z.string().trim().max(300).optional()
});

export const submitXISchema = z.object({
  players: z.array(z.string()).length(11),
  captain: z.string(),
  viceCaptain: z.string(),
  wicketkeeper: z.string()
});

export const rtmRespondSchema = z.object({
  action: z.enum(['offer', 'hike', 'confirm']),
  useRtm: z.boolean().optional(),
  amount: z.number().int().positive().optional(),
  accept: z.boolean().optional()
});

export const runEvaluationSchema = z.object({
  scope: z.enum(['all', 'franchise']).default('all'),
  target: z.enum(['squad', 'playing_xi']).default('squad'),
  franchiseId: z.string().optional(),
  prompt: z.string().trim().max(12000).optional(),
  apiKey: z.string().trim().max(300).optional(),
  model: z.string().trim().max(80).optional()
});
