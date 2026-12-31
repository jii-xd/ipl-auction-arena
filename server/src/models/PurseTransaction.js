import mongoose from 'mongoose';

const { Schema } = mongoose;

const purseTransactionSchema = new Schema(
  {
    room: { type: Schema.Types.ObjectId, ref: 'AuctionRoom', required: true, index: true },
    franchise: { type: Schema.Types.ObjectId, ref: 'Franchise', required: true, index: true },
    type: {
      type: String,
      enum: ['initial', 'retention', 'auction_buy', 'recall_buy', 'trade_debit', 'trade_credit', 'correction'],
      required: true
    },
    amount: { type: Number, required: true }, // signed integer rupees: negative = debit, positive = credit
    balanceAfter: { type: Number, required: true },
    refModel: { type: String, default: '' },
    refId: { type: Schema.Types.ObjectId, default: null },
    description: { type: String, required: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User', default: null }
  },
  { timestamps: true }
);

purseTransactionSchema.index({ room: 1, franchise: 1, createdAt: -1 });

export const PurseTransaction = mongoose.model('PurseTransaction', purseTransactionSchema);
