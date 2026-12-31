import mongoose from 'mongoose';

const { Schema } = mongoose;

const bidSchema = new Schema(
  {
    room: { type: Schema.Types.ObjectId, ref: 'AuctionRoom', required: true, index: true },
    auctionSession: { type: Schema.Types.ObjectId, ref: 'AuctionSession', required: true, index: true },
    poolEntry: { type: Schema.Types.ObjectId, ref: 'AuctionPool', required: true },
    player: { type: Schema.Types.ObjectId, ref: 'Player', required: true },
    franchise: { type: Schema.Types.ObjectId, ref: 'Franchise', required: true },
    amount: { type: Number, required: true, min: 0 },
    incrementUsed: { type: Number, required: true, min: 0 },
    isQuickBid: { type: Boolean, default: false },
    requestId: { type: String, required: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User', required: true }
  },
  { timestamps: true }
);

// Prevent duplicate requestId within a room and preserve immutable chronological bid history
bidSchema.index({ room: 1, requestId: 1 }, { unique: true });
bidSchema.index({ room: 1, auctionSession: 1, createdAt: -1 });

export const Bid = mongoose.model('Bid', bidSchema);
