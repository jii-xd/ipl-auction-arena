import mongoose from 'mongoose';

const { Schema } = mongoose;

const unsoldPlayerSchema = new Schema(
  {
    room: { type: Schema.Types.ObjectId, ref: 'AuctionRoom', required: true, index: true },
    poolEntry: { type: Schema.Types.ObjectId, ref: 'AuctionPool', required: true },
    player: { type: Schema.Types.ObjectId, ref: 'Player', required: true },
    addedToUnsoldPool: { type: Boolean, required: true, default: false },
    originalBasePrice: { type: Number, required: true },
    recallBasePrice: { type: Number, required: true },
    recalled: { type: Boolean, default: false },
    recallOutcome: {
      type: String,
      enum: ['pending', 'excluded', 'nominated', 'sold', 'unsold'],
      default: 'pending'
    },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null }
  },
  { timestamps: true }
);

unsoldPlayerSchema.index({ room: 1, poolEntry: 1 }, { unique: true });

export const UnsoldPlayer = mongoose.model('UnsoldPlayer', unsoldPlayerSchema);
