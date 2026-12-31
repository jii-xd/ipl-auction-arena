import mongoose from 'mongoose';

const { Schema } = mongoose;

const poolHistorySchema = new Schema(
  {
    type: {
      type: String,
      enum: ['added', 'nominated', 'sold', 'unsold', 'recall_added', 'recall_excluded', 'retained', 'rtm', 'trade', 'corrected'],
      required: true
    },
    round: { type: String, enum: ['setup', 'retention', 'main', 'recall', 'trade', 'correction'], default: 'main' },
    price: { type: Number, default: 0 },
    franchise: { type: Schema.Types.ObjectId, ref: 'Franchise', default: null },
    fromFranchise: { type: Schema.Types.ObjectId, ref: 'Franchise', default: null },
    toFranchise: { type: Schema.Types.ObjectId, ref: 'Franchise', default: null },
    recallEligible: { type: Boolean, default: false },
    note: { type: String, default: '' },
    at: { type: Date, default: Date.now }
  },
  { _id: false }
);

const auctionPoolSchema = new Schema(
  {
    room: { type: Schema.Types.ObjectId, ref: 'AuctionRoom', required: true, index: true },
    player: { type: Schema.Types.ObjectId, ref: 'Player', required: true, index: true },
    set: { type: String, default: 'Batters', index: true },
    order: { type: Number, default: 0 },
    basePrice: { type: Number, required: true, default: 2_000_000 },
    originalBasePrice: { type: Number, required: true, default: 2_000_000 },
    previousFranchise: { type: String, default: '' },
    isCurrentSquad: { type: Boolean, default: false },
    franchise: { type: Schema.Types.ObjectId, ref: 'Franchise', default: null, index: true },
    soldPrice: { type: Number, default: 0 },
    acquiredType: { type: String, enum: ['none', 'retained', 'rtm', 'auction', 'recall', 'trade'], default: 'none' },
    status: {
      type: String,
      enum: ['pool', 'retained', 'available', 'active', 'sold', 'unsold', 'removed'],
      default: 'available',
      index: true
    },
    recallAttempted: { type: Boolean, default: false },
    history: { type: [poolHistorySchema], default: [] }
  },
  { timestamps: true }
);

// Guarantees each master player appears at most once in a room's auction pool (no duplicates across pools)
auctionPoolSchema.index({ room: 1, player: 1 }, { unique: true });
auctionPoolSchema.index({ room: 1, status: 1, set: 1, order: 1 });

export const AuctionPool = mongoose.model('AuctionPool', auctionPoolSchema);
