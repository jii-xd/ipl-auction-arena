import {
  AuctionPool,
  AuditLog,
  Franchise,
  PurseTransaction,
  Retention,
  Trade,
  UnsoldPlayer
} from '../models/index.js';
import { computeFranchiseSummary, serializePoolEntry } from './roomService.js';

export async function getRoomStatistics(roomId) {
  const [franchises, poolEntries, retentions, unsoldCount, transactions, tradesCount, recentAudit] =
    await Promise.all([
      Franchise.find({ room: roomId })
        .populate('owner', 'name')
        .populate({ path: 'players', populate: { path: 'player' } })
        .lean(),
      AuctionPool.find({ room: roomId, status: { $ne: 'removed' } })
        .populate('player')
        .populate('franchise', 'name shortName color')
        .lean(),
      Retention.find({ room: roomId }).lean(),
      UnsoldPlayer.countDocuments({ room: roomId }),
      PurseTransaction.find({ room: roomId })
        .sort({ createdAt: -1 })
        .limit(50)
        .populate('franchise', 'name shortName color')
        .lean(),
      Trade.countDocuments({ room: roomId, status: 'executed' }),
      AuditLog.find({ room: roomId })
        .sort({ createdAt: -1 })
        .limit(40)
        .populate('actor', 'name role')
        .lean()
    ]);

  const teamSummaries = franchises.map(computeFranchiseSummary);
  const serializedEntries = poolEntries.map(serializePoolEntry);

  const soldPlayers = serializedEntries
    .filter((p) => p.status === 'sold')
    .sort((a, b) => (b.soldPrice || 0) - (a.soldPrice || 0));

  const retainedPlayers = serializedEntries
    .filter((p) => p.status === 'retained')
    .sort((a, b) => (b.soldPrice || 0) - (a.soldPrice || 0));

  const highestSpend =
    [...teamSummaries].sort((a, b) => b.totalSpent - a.totalSpent)[0] || null;

  const statusCounts = serializedEntries.reduce((acc, p) => {
    acc[p.status] = (acc[p.status] || 0) + 1;
    return acc;
  }, {});

  const categorySpend = serializedEntries
    .filter((p) => ['sold', 'retained'].includes(p.status))
    .reduce((acc, p) => {
      acc[p.role] = (acc[p.role] || 0) + (p.soldPrice || 0);
      return acc;
    }, {});

  return {
    teams: teamSummaries,
    mostExpensiveSold: soldPlayers.slice(0, 12),
    topRetentions: retainedPlayers.slice(0, 10),
    highestSpend,
    counts: {
      totalPlayers: serializedEntries.length,
      sold: statusCounts.sold || 0,
      retained: statusCounts.retained || 0,
      available: statusCounts.available || 0,
      unsold: statusCounts.unsold || 0,
      unsoldPoolTracked: unsoldCount,
      retentions: retentions.length,
      executedTrades: tradesCount
    },
    categorySpend,
    transactions,
    recentAudit
  };
}

export async function getFranchiseTransactions(roomId, franchiseId = null) {
  const filter = { room: roomId };
  if (franchiseId) filter.franchise = franchiseId;
  return PurseTransaction.find(filter)
    .sort({ createdAt: -1 })
    .limit(100)
    .populate('franchise', 'name shortName color')
    .populate('actor', 'name')
    .lean();
}
