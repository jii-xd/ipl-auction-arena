import { AuctionPool, AuctionRoom, UnsoldPlayer } from '../models/index.js';
import { fail } from '../utils/errors.js';
import { recordAudit } from './auditService.js';
import { serializePoolEntry } from './roomService.js';

export async function listUnsoldPool(roomId, { role = '', nationality = '', overseas = '', maxPrice = '', includedOnly = '' } = {}) {
  const query = { room: roomId };
  if (includedOnly === 'true' || includedOnly === true) {
    query.addedToUnsoldPool = true;
  }

  const docs = await UnsoldPlayer.find(query)
    .populate('player')
    .populate('poolEntry')
    .sort({ createdAt: -1 })
    .lean();

  return docs
    .map((doc) => ({
      ...doc,
      entry: doc.poolEntry ? serializePoolEntry({ ...doc.poolEntry, player: doc.player }) : null
    }))
    .filter((item) => {
      const p = item.entry;
      if (!p) return false;
      if (role && p.role !== role) return false;
      if (nationality && !p.nationality.toLowerCase().includes(nationality.toLowerCase())) return false;
      if (overseas === 'true' && !p.overseas) return false;
      if (overseas === 'false' && p.overseas) return false;
      if (maxPrice && item.recallBasePrice > Number(maxPrice)) return false;
      return true;
    });
}

export async function updateUnsoldDecision(roomId, poolEntryId, { addToUnsoldPool, recallBasePrice }, actorId) {
  const room = await AuctionRoom.findById(roomId);
  if (!room) throw fail('Room not found', 404);
  if (room.recallClosed) {
    throw fail('The recall round has already been closed', 400);
  }

  const entry = await AuctionPool.findOne({ _id: poolEntryId, room: roomId }).populate('player');
  if (!entry) throw fail('Player not found in this room', 404);
  if (entry.status === 'sold') {
    throw fail('Sold players can never be added to the unsold recall pool', 400);
  }
  if (entry.status !== 'unsold') {
    throw fail('Only unsold players can be configured for the recall pool', 400);
  }

  const unsold = await UnsoldPlayer.findOne({ room: roomId, poolEntry: entry._id });
  if (!unsold) throw fail('Unsold record not found', 404);
  if (unsold.recalled) {
    throw fail('This player has already been recalled in the single recall round', 400);
  }

  unsold.addedToUnsoldPool = addToUnsoldPool;
  unsold.recallOutcome = addToUnsoldPool ? 'pending' : 'excluded';
  if (recallBasePrice !== undefined) {
    unsold.recallBasePrice = recallBasePrice;
    entry.basePrice = recallBasePrice;
    await entry.save();
  }
  unsold.decidedBy = actorId;
  await unsold.save();

  await recordAudit({
    room: roomId,
    actor: actorId,
    actorRole: 'organizer',
    action: addToUnsoldPool ? 'unsold.added-to-pool' : 'unsold.excluded-from-pool',
    targetType: 'UnsoldPlayer',
    targetId: unsold._id,
    details: { playerName: entry.player?.name, recallBasePrice: unsold.recallBasePrice }
  });

  return unsold;
}
