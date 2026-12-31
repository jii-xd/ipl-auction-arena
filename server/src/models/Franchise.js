import mongoose from 'mongoose';
import { DEFAULT_INITIAL_PURSE } from '../config/constants.js';

const { Schema } = mongoose;

const franchiseSchema = new Schema(
  {
    room: { type: Schema.Types.ObjectId, ref: 'AuctionRoom', required: true, index: true },
    name: { type: String, required: true, trim: true },
    shortName: { type: String, trim: true, uppercase: true, maxlength: 8 },
    logo: { type: String, default: '' },
    color: { type: String, default: '#38d399' },
    owner: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    initialPurse: { type: Number, default: DEFAULT_INITIAL_PURSE },
    retentionSpend: { type: Number, default: 0 },
    auctionSpend: { type: Number, default: 0 },
    tradeAdjustment: { type: Number, default: 0 },
    players: [{ type: Schema.Types.ObjectId, ref: 'AuctionPool' }],
    retentionSubmitted: { type: Boolean, default: false },
    retentionLocked: { type: Boolean, default: false },
    rtmCardsRemaining: { type: Number, default: 0 }
  },
  { timestamps: true }
);

franchiseSchema.index({ room: 1, name: 1 }, { unique: true });

export const Franchise = mongoose.model('Franchise', franchiseSchema);
