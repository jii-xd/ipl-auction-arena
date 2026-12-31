import mongoose from 'mongoose';

const { Schema } = mongoose;

const tradeSchema = new Schema(
  {
    room: { type: Schema.Types.ObjectId, ref: 'AuctionRoom', required: true, index: true },
    type: {
      type: String,
      enum: ['player_for_player', 'player_plus_cash', 'multi_player', 'player_for_cash'],
      required: true
    },
    phase: { type: String, enum: ['pre_auction', 'post_auction'], required: true },
    from: { type: Schema.Types.ObjectId, ref: 'Franchise', required: true },
    to: { type: Schema.Types.ObjectId, ref: 'Franchise', required: true },
    offeredPlayers: [{ type: Schema.Types.ObjectId, ref: 'AuctionPool' }],
    requestedPlayers: [{ type: Schema.Types.ObjectId, ref: 'AuctionPool' }],
    cash: { type: Number, default: 0, min: 0 },
    cashDirection: { type: String, enum: ['from_to_to', 'to_from'], default: 'from_to_to' },
    note: { type: String, default: '', maxlength: 400 },
    status: {
      type: String,
      enum: ['proposed', 'awaiting_organizer', 'approved', 'executed', 'rejected', 'cancelled'],
      default: 'proposed',
      index: true
    },
    proposedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    receivingApprovedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    organizerApprovedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    rejectionReason: { type: String, default: '' },
    executedAt: { type: Date, default: null },
    approvals: [
      {
        user: { type: Schema.Types.ObjectId, ref: 'User' },
        role: String,
        at: { type: Date, default: Date.now }
      }
    ]
  },
  { timestamps: true }
);

tradeSchema.index({ room: 1, status: 1, createdAt: -1 });

export const Trade = mongoose.model('Trade', tradeSchema);
