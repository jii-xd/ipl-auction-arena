import mongoose from 'mongoose';

const { Schema } = mongoose;

const auditLogSchema = new Schema(
  {
    room: { type: Schema.Types.ObjectId, ref: 'AuctionRoom', required: true, index: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorRole: { type: String, default: 'system' },
    action: { type: String, required: true, index: true },
    targetType: { type: String, default: '' },
    targetId: { type: Schema.Types.ObjectId, default: null },
    details: { type: Schema.Types.Mixed, default: {} }
  },
  { timestamps: true }
);

auditLogSchema.index({ room: 1, createdAt: -1 });

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
