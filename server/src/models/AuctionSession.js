import mongoose from 'mongoose';

const { Schema } = mongoose;

const auctionSessionSchema = new Schema(
  {
    room: { type: Schema.Types.ObjectId, ref: 'AuctionRoom', required: true, index: true },
    round: { type: String, enum: ['main', 'recall'], default: 'main' },
    poolEntry: { type: Schema.Types.ObjectId, ref: 'AuctionPool', required: true },
    player: { type: Schema.Types.ObjectId, ref: 'Player', required: true },
    startingPrice: { type: Number, required: true },
    currentPrice: { type: Number, required: true },
    leadingFranchise: { type: Schema.Types.ObjectId, ref: 'Franchise', default: null },
    state: { type: String, enum: ['idle', 'live', 'paused', 'settled', 'cancelled'], default: 'idle', index: true },
    startedAt: { type: Date, default: null },
    pausedAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    outcome: { type: String, enum: ['pending', 'sold', 'unsold', 'corrected'], default: 'pending' },
    winningFranchise: { type: Schema.Types.ObjectId, ref: 'Franchise', default: null },
    finalPrice: { type: Number, default: 0 },
    settledAt: { type: Date, default: null },
    nominatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null }
  },
  { timestamps: true }
);

auctionSessionSchema.index({ room: 1, createdAt: -1 });

export const AuctionSession = mongoose.model('AuctionSession', auctionSessionSchema);
