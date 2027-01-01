import mongoose from 'mongoose';
import {
  DEFAULT_AUCTION_SETS,
  DEFAULT_EVALUATION_PROMPT,
  DEFAULT_INITIAL_PURSE,
  DEFAULT_QUICK_BIDS,
  DEFAULT_RETENTION_SLABS_2025,
  DEFAULT_XI_CONSTRAINTS
} from '../config/constants.js';

const { Schema } = mongoose;

const quickBidSchema = new Schema(
  {
    amount: { type: Number, required: true },
    enabled: { type: Boolean, default: true },
    label: { type: String, default: '' }
  },
  { _id: false }
);

const auctionRoomSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 3, maxlength: 100 },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
    inviteToken: { type: String, required: true, unique: true, index: true },
    isPublic: { type: Boolean, default: true, index: true },
    organizer: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    members: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    status: {
      type: String,
      enum: ['setup', 'retention', 'main', 'recall', 'playing-xi', 'complete'],
      default: 'setup',
      index: true
    },
    rules: {
      auctioneerMode: { type: String, enum: ['manual', 'auto'], default: 'manual' },
      initialPurse: { type: Number, default: DEFAULT_INITIAL_PURSE },
      minSquad: { type: Number, default: 11 },
      maxSquad: { type: Number, default: 25 },
      maxOverseas: { type: Number, default: 8 },
      recallRounds: { type: Number, default: 1, max: 1, min: 1 },
      trading: { type: Boolean, default: true },
      allowPreAuctionTrades: { type: Boolean, default: true },
      allowPostAuctionTrades: { type: Boolean, default: true },
      allowCashOnlyTrades: { type: Boolean, default: true },
      requireOrganizerTradeApproval: { type: Boolean, default: true },
      tradeDeadline: { type: Date, default: null },
      rtmEnabled: { type: Boolean, default: false },
      timerSeconds: { type: Number, default: 15, min: 5, max: 120 },
      quickBids: { type: [quickBidSchema], default: () => DEFAULT_QUICK_BIDS },
      retentionSlabs: {
        preset: { type: String, default: DEFAULT_RETENTION_SLABS_2025.preset },
        capped: { type: [Number], default: () => [...DEFAULT_RETENTION_SLABS_2025.capped] },
        uncapped: { type: Number, default: DEFAULT_RETENTION_SLABS_2025.uncapped },
        maxCapped: { type: Number, default: DEFAULT_RETENTION_SLABS_2025.maxCapped },
        maxUncapped: { type: Number, default: DEFAULT_RETENTION_SLABS_2025.maxUncapped },
        maxTotal: { type: Number, default: DEFAULT_RETENTION_SLABS_2025.maxTotal }
      },
      sets: { type: [String], default: () => [...DEFAULT_AUCTION_SETS] },
      xiConstraints: {
        maxOverseas: { type: Number, default: DEFAULT_XI_CONSTRAINTS.maxOverseas },
        minWicketkeepers: { type: Number, default: DEFAULT_XI_CONSTRAINTS.minWicketkeepers },
        minBowlers: { type: Number, default: DEFAULT_XI_CONSTRAINTS.minBowlers }
      }
    },
    retentionLocked: { type: Boolean, default: false },
    recallOpened: { type: Boolean, default: false },
    recallClosed: { type: Boolean, default: false },
    recallRoundUsed: { type: Boolean, default: false },
    auction: {
      sessionId: { type: Schema.Types.ObjectId, ref: 'AuctionSession', default: null },
      round: { type: String, enum: ['main', 'recall'], default: 'main' },
      state: {
        type: String,
        enum: ['idle', 'live', 'paused', 'rtm_offer', 'rtm_hike', 'rtm_confirm'],
        default: 'idle'
      },
      poolEntry: { type: Schema.Types.ObjectId, ref: 'AuctionPool', default: null },
      player: { type: Schema.Types.ObjectId, ref: 'Player', default: null },
      price: { type: Number, default: 0 },
      leader: { type: Schema.Types.ObjectId, ref: 'Franchise', default: null },
      rtm: {
        rtmFranchise: { type: Schema.Types.ObjectId, ref: 'Franchise', default: null },
        winningFranchise: { type: Schema.Types.ObjectId, ref: 'Franchise', default: null },
        initialPrice: { type: Number, default: 0 },
        hikeAmount: { type: Number, default: 0 }
      },
      bids: [
        {
          franchise: { type: Schema.Types.ObjectId, ref: 'Franchise' },
          amount: { type: Number, required: true },
          isQuickBid: { type: Boolean, default: false },
          at: { type: Date, default: Date.now }
        }
      ],
      startedAt: { type: Date, default: null },
      endsAt: { type: Date, default: null },
      remainingMs: { type: Number, default: 0 }
    },
    evaluationPrompt: { type: String, default: DEFAULT_EVALUATION_PROMPT }
  },
  { timestamps: true }
);

auctionRoomSchema.index({ 'rules.auctioneerMode': 1, status: 1, 'auction.state': 1, 'auction.endsAt': 1 });

export const AuctionRoom = mongoose.model('AuctionRoom', auctionRoomSchema);
