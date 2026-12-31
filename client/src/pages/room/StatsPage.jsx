import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Award, BarChart3, CircleDollarSign, Users } from 'lucide-react';
import { TeamLogo } from '../../components/TeamLogo.jsx';
import { useRoom } from '../../context/RoomContext.jsx';
import { api } from '../../services/api.js';
import { formatRupees } from '../../utils/format.js';

export function StatsPage() {
  const { id } = useParams();
  const { franchises } = useRoom();
  const [stats, setStats] = useState(null);

  useEffect(() => {
    api.get(`/rooms/${id}/stats`).then(({ data }) => setStats(data)).catch(() => {});
  }, [id, franchises]);

  if (!stats) {
    return <div className="p-8 text-center text-sm text-slate-400">Loading auction statistics…</div>;
  }

  const maxSpend = Math.max(1, ...stats.teams.map((t) => Math.max(0, t.totalSpent)));

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Auction Analytics</p>
        <h1 className="font-display text-3xl font-bold text-white">Statistics & Purse Comparison</h1>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4 space-y-1">
          <Users size={17} className="text-emerald-400" />
          <div className="text-[10px] uppercase tracking-wider text-slate-400 pt-1">Players Sold</div>
          <div className="font-display text-3xl font-bold text-white">{stats.counts.sold}</div>
          <div className="text-[11px] text-slate-400">{stats.counts.retained} retained · {stats.counts.unsold} unsold</div>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4 space-y-1">
          <CircleDollarSign size={17} className="text-amber-400" />
          <div className="text-[10px] uppercase tracking-wider text-slate-400 pt-1">Highest Spending Team</div>
          <div className="font-display text-3xl font-bold text-white">
            {stats.highestSpend?.shortName || stats.highestSpend?.name || '—'}
          </div>
          <div className="text-[11px] text-amber-300">
            {stats.highestSpend ? formatRupees(stats.highestSpend.totalSpent) : '₹0'}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4 space-y-1">
          <Award size={17} className="text-amber-300" />
          <div className="text-[10px] uppercase tracking-wider text-slate-400 pt-1">Top Auction Buy</div>
          <div className="font-display text-2xl font-bold text-white truncate">
            {stats.mostExpensiveSold[0]?.name || '—'}
          </div>
          <div className="text-[11px] text-emerald-300">
            {stats.mostExpensiveSold[0] ? formatRupees(stats.mostExpensiveSold[0].soldPrice) : '—'}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4 space-y-1">
          <BarChart3 size={17} className="text-sky-400" />
          <div className="text-[10px] uppercase tracking-wider text-slate-400 pt-1">Completed Trades</div>
          <div className="font-display text-3xl font-bold text-white">{stats.counts.executedTrades}</div>
          <div className="text-[11px] text-slate-400">{stats.counts.available} remaining in pool</div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-3">
          <h2 className="font-display text-2xl font-bold text-white">Franchise Purse & Acquisition Comparison</h2>
          <div className="space-y-3">
            {stats.teams.map((t) => (
              <div key={t._id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-2 font-semibold text-white">
                    <TeamLogo franchise={t} size="xs" />
                    {t.shortName} · <span className="text-slate-400">{t.players.length} players</span>
                  </span>
                  <span className="text-slate-300">
                    Spent <strong className="text-amber-300">{formatRupees(t.totalSpent)}</strong> · Left{' '}
                    <strong className="text-emerald-300">{formatRupees(t.remaining)}</strong>
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, Math.max(2, (t.totalSpent / maxSpend) * 100))}%`,
                      background: t.color || '#38d399'
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-3">
          <h2 className="font-display text-2xl font-bold text-white">Most Expensive Auction Signings</h2>
          {stats.mostExpensiveSold.length === 0 ? (
            <p className="text-xs text-slate-500">No players sold yet.</p>
          ) : (
            <div className="space-y-2">
              {stats.mostExpensiveSold.map((p, idx) => (
                <div key={p._id} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs">
                  <div>
                    <span className="font-mono text-slate-500 mr-2">#{idx + 1}</span>
                    <strong className="text-white">{p.name}</strong>
                    <span className="text-slate-400 ml-2">{p.role} · {p.franchise?.shortName}</span>
                  </div>
                  <strong className="text-amber-300">{formatRupees(p.soldPrice)}</strong>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
