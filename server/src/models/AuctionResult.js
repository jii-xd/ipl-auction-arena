import mongoose from 'mongoose';

const { Schema } = mongoose;

const auctionResultSchema = new Schema(
  {
    room: { type: Schema.Types.ObjectId, ref: 'AuctionRoom', required: true, index: true },
    auctionSession: { type: Schema.Types.ObjectId, ref: 'AuctionSession', required: true },
    poolEntry: { type: Schema.Types.ObjectId, ref: 'AuctionPool', required: true },
    player: { type: Schema.Types.ObjectId, ref: 'Player', required: true },
    round: { type: String, enum: ['main', 'recall'], required: true },
    outcome: { type: String, enum: ['sold', 'unsold'], required: true },
    winningFranchise: { type: Schema.Types.ObjectId, ref: 'Franchise', default: null },
    finalPrice: { type: Number, default: 0 },
    settledBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    corrected: { type: Boolean, default: false },
    correctionNote: { type: String, default: '' }
  },
  { timestamps: true }
);

auctionResultSchema.index({ room: 1, createdAt: -1 });

export const AuctionResult = mongoose.model('AuctionResult', auctionResultSchema);
