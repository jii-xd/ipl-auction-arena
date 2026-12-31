import { AuditLog } from '../models/index.js';
import { sessionOpt } from '../utils/transaction.js';

export async function recordAudit(
  { room, actor = null, actorRole = 'system', action, targetType = '', targetId = null, details = {} },
  session = null
) {
  const payload = [{ room, actor, actorRole, action, targetType, targetId, details }];
  const [entry] = await AuditLog.create(payload, sessionOpt(session));
  return entry;
}

export async function getRoomActivity(roomId, limit = 100) {
  return AuditLog.find({ room: roomId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate('actor', 'name role')
    .lean();
}
