import mongoose from 'mongoose';
import { PLAYER_ROLES } from '../config/constants.js';

const { Schema } = mongoose;

const playerStatsSchema = new Schema(
  {
    matches: { type: Number, default: 0 },
    innings: { type: Number, default: 0 },
    runs: { type: Number, default: 0 },
    highScore: { type: String, default: '0' },
    battingAvg: { type: Number, default: 0 },
    strikeRate: { type: Number, default: 0 },
    hundreds: { type: Number, default: 0 },
    fifties: { type: Number, default: 0 },
    wickets: { type: Number, default: 0 },
    economy: { type: Number, default: 0 },
    bowlingAvg: { type: Number, default: 0 },
    bestBowling: { type: String, default: '0/0' },
    catches: { type: Number, default: 0 },
    stumpings: { type: Number, default: 0 }
  },
  { _id: false }
);

const playerSchema = new Schema(
  {
    externalId: { type: Number, index: true },
    name: { type: String, required: true, trim: true, index: true },
    photo: { type: String, default: '' },
    nationality: { type: String, default: 'India', trim: true },
    overseas: { type: Boolean, default: false, index: true },
    role: { type: String, enum: PLAYER_ROLES, required: true, index: true },
    battingStyle: { type: String, default: 'Right-hand bat' },
    bowlingStyle: { type: String, default: 'None' },
    skillset: { type: [String], default: [] },
    capped: { type: Boolean, default: true, index: true },
    defaultBasePrice: { type: Number, default: 2_000_000 },
    previousFranchise: { type: String, default: '' },
    iplExperience: { type: String, default: '' },
    isCurrentSquad: { type: Boolean, default: false },
    defaultSet: { type: String, default: 'Capped Batters' },
    stats: { type: playerStatsSchema, default: () => ({}) },
    statsSource: { type: String, enum: ['sample', 'verified'], default: 'sample' },
    sampleStats: { type: Boolean, default: true },
    bio: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null }
  },
  { timestamps: true }
);

playerSchema.index({ name: 'text', nationality: 'text', previousFranchise: 'text' });

export const Player = mongoose.model('Player', playerSchema);
