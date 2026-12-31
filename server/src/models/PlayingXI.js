import mongoose from 'mongoose';

const { Schema } = mongoose;

const playingXISchema = new Schema(
  {
    room: { type: Schema.Types.ObjectId, ref: 'AuctionRoom', required: true, index: true },
    franchise: { type: Schema.Types.ObjectId, ref: 'Franchise', required: true },
    players: [{ type: Schema.Types.ObjectId, ref: 'AuctionPool' }],
    bench: [{ type: Schema.Types.ObjectId, ref: 'AuctionPool' }],
    captain: { type: Schema.Types.ObjectId, ref: 'AuctionPool', required: true },
    viceCaptain: { type: Schema.Types.ObjectId, ref: 'AuctionPool', required: true },
    wicketkeeper: { type: Schema.Types.ObjectId, ref: 'AuctionPool', required: true },
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }
  },
  { timestamps: true }
);

playingXISchema.index({ room: 1, franchise: 1 }, { unique: true });

export const PlayingXI = mongoose.model('PlayingXI', playingXISchema);
