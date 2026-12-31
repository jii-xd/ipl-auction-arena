import mongoose from 'mongoose';

const { Schema } = mongoose;

const retentionSchema = new Schema(
  {
    room: { type: Schema.Types.ObjectId, ref: 'AuctionRoom', required: true, index: true },
    franchise: { type: Schema.Types.ObjectId, ref: 'Franchise', required: true, index: true },
    player: { type: Schema.Types.ObjectId, ref: 'Player', required: true },
    poolEntry: { type: Schema.Types.ObjectId, ref: 'AuctionPool', required: true },
    slotNumber: { type: Number, required: true, min: 1 },
    slotType: { type: String, enum: ['capped', 'uncapped'], required: true },
    slotLabel: { type: String, required: true },
    cost: { type: Number, required: true, min: 0 },
    rtmEligible: { type: Boolean, default: false },
    locked: { type: Boolean, default: false },
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    lockedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null }
  },
  { timestamps: true }
);

retentionSchema.index({ room: 1, poolEntry: 1 }, { unique: true });
retentionSchema.index({ room: 1, franchise: 1, slotNumber: 1 });

export const Retention = mongoose.model('Retention', retentionSchema);
