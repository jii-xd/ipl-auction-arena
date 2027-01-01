import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Receipt, Users } from 'lucide-react';
import { PlayerProfileModal } from '../../components/PlayerProfileModal.jsx';
import { TeamLogo } from '../../components/TeamLogo.jsx';
import { useRoom } from '../../context/RoomContext.jsx';
import { api } from '../../services/api.js';
import { formatRupees, formatTime, initials, titleCase } from '../../utils/format.js';

export function FranchisesPage() {
  const { id } = useParams();
  const { room, franchises, players, myFranchise } = useRoom();
  const [selectedProfile, setSelectedProfile] = useState(null);
  const [transactions, setTransactions] = useState([]);

  useEffect(() => {
    api.get(`/rooms/${id}/transactions`).then(({ data }) => setTransactions(data)).catch(() => {});
  }, [id, franchises]);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Franchise Dashboards</p>
        <h1 className="font-display text-3xl font-bold text-white">All Franchises, Purses & Squads</h1>
        <p className="text-xs text-slate-400 mt-1">
          Every participant can inspect all franchise purses, retention/auction/trade expenses, overseas slots, and full rosters.
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-5">
        {franchises.map((f) => {
          const maxSq = room?.rules?.maxSquad || 25;
          const maxOs = room?.rules?.maxOverseas || 8;
          const roles = f.roleBreakdown || {};
          const isMine = myFranchise && String(myFranchise._id) === String(f._id);
          return (
            <article
              key={f._id}
              className={`rounded-2xl border p-5 space-y-4 ${
                isMine ? 'border-emerald-400/60 bg-[#0f172a] shadow-[0_0_24px_rgba(16,185,129,0.12)]' : 'border-slate-800 bg-[#0f172a]'
              }`}
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <TeamLogo franchise={f} size="lg" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-2xl font-bold text-white">{f.name}</h2>
                      {isMine && (
                        <span className="rounded-md border border-emerald-400/50 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                          Your Team
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-slate-400">Player:</span>
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 font-bold ${
                          f.owner?.name
                            ? 'border-amber-400/50 bg-amber-400/15 text-amber-200 shadow-sm'
                            : 'border-slate-700 bg-slate-900 text-slate-400'
                        }`}
                      >
                        {f.owner?.name || 'Unassigned'}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">Remaining Purse</span>
                  <div className="font-display text-2xl font-extrabold text-emerald-400">{formatRupees(f.remaining)}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-2.5">
                  <span className="text-[10px] text-slate-400 block">Initial Purse</span>
                  <strong className="text-white">{formatRupees(f.initialPurse)}</strong>
                </div>
                <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-2.5">
                  <span className="text-[10px] text-slate-400 block">Retention Spend</span>
                  <strong className="text-sky-300">{formatRupees(f.retentionSpend)}</strong>
                </div>
                <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-2.5">
                  <span className="text-[10px] text-slate-400 block">Auction Spend</span>
                  <strong className="text-amber-300">{formatRupees(f.auctionSpend)}</strong>
                </div>
                <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-2.5">
                  <span className="text-[10px] text-slate-400 block">Trade Cash Net</span>
                  <strong className={f.tradeAdjustment >= 0 ? 'text-emerald-300' : 'text-red-300'}>
                    {f.tradeAdjustment >= 0 ? '+' : ''}
                    {formatRupees(f.tradeAdjustment)}
                  </strong>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-slate-800 pb-3">
                <div className="flex gap-4">
                  <span>
                    Squad: <strong className="text-white">{f.players.length}/{maxSq}</strong>{' '}
                    <span className="text-slate-400">({maxSq - f.players.length} open)</span>
                  </span>
                  <span>
                    Overseas: <strong className="text-white">{f.overseasCount}/{maxOs}</strong>{' '}
                    <span className="text-slate-400">({maxOs - f.overseasCount} open)</span>
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  {['Batter', 'Wicketkeeper', 'All-rounder', 'Bowler'].map((role) => {
                    const count =
                      role === 'Bowler'
                        ? (roles.Bowler || 0) + (roles['Fast bowler'] || 0) + (roles.Spinner || 0)
                        : roles[role] || 0;
                    return (
                      <span key={role} className="rounded bg-slate-900 border border-slate-800 px-2 py-0.5 text-slate-300">
                        {role.split(' ')[0]}: {count}
                      </span>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {f.players.length === 0 ? (
                  (() => {
                    const preRetentionSquad = players.filter(
                      (p) =>
                        p.status === 'pool' &&
                        ((p.previousFranchise || '').toLowerCase() === (f.shortName || '').toLowerCase() ||
                          (p.previousFranchise || '').toLowerCase() === (f.name || '').toLowerCase())
                    );
                    if (preRetentionSquad.length > 0) {
                      return (
                        <div className="space-y-1.5">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
                            Current Squad ({preRetentionSquad.length}) — Pending Retention
                          </div>
                          {preRetentionSquad.map((p) => (
                            <button
                              key={p._id}
                              type="button"
                              onClick={() => setSelectedProfile(p)}
                              className="w-full flex items-center justify-between rounded-xl border border-sky-500/20 bg-slate-950/60 px-3 py-2 text-left hover:border-sky-400/50 transition"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="h-7 w-7 rounded-md bg-slate-800 grid place-items-center text-xs font-bold text-sky-300">
                                  {initials(p.name)}
                                </span>
                                <div className="min-w-0">
                                  <div className="text-xs sm:text-sm font-bold text-amber-200 truncate">
                                    {p.name} {p.overseas && <span className="text-[10px] text-amber-300">(OS)</span>}
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    {p.role} · {p.capped ? 'Capped' : 'Uncapped'}
                                  </div>
                                </div>
                              </div>
                              <span className="text-[10px] font-semibold text-sky-300">Retention Eligible</span>
                            </button>
                          ))}
                        </div>
                      );
                    }
                    return (
                      <p className="text-xs text-slate-500 py-3 inline-flex items-center gap-1.5">
                        <Users size={13} /> No players acquired yet.
                      </p>
                    );
                  })()
                ) : (
                  f.players.map((p) => (
                    <button
                      key={p._id}
                      type="button"
                      onClick={() => setSelectedProfile(p)}
                      className="w-full flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-left hover:border-slate-600 transition"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="h-7 w-7 rounded-md bg-slate-800 grid place-items-center text-xs font-bold text-emerald-300">
                          {initials(p.name)}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold text-emerald-200 truncate">
                            {p.name} {p.overseas && <span className="text-[10px] text-amber-300">(OS)</span>}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {p.role} · {titleCase(p.acquiredType || p.status)}
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-amber-300 flex-shrink-0">
                        {formatRupees(p.soldPrice || p.basePrice)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Purse Transaction Ledger */}
      <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-3">
        <h2 className="font-display text-2xl font-bold text-white inline-flex items-center gap-2">
          <Receipt size={18} className="text-emerald-400" /> Financial Purse Transaction Ledger
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-2 pr-4">Franchise</th>
                <th className="py-2 pr-4">Type</th>
                <th className="py-2 pr-4">Description</th>
                <th className="py-2 pr-4">Amount</th>
                <th className="py-2 pr-4">Balance After</th>
                <th className="py-2">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {transactions.map((tx) => (
                <tr key={tx._id}>
                  <td className="py-2 pr-4 font-semibold text-white">{tx.franchise?.shortName || tx.franchise?.name}</td>
                  <td className="py-2 pr-4 text-slate-300">{titleCase(tx.type)}</td>
                  <td className="py-2 pr-4 text-slate-300">{tx.description}</td>
                  <td className={`py-2 pr-4 font-bold ${tx.amount >= 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {tx.amount >= 0 ? '+' : ''}
                    {formatRupees(tx.amount)}
                  </td>
                  <td className="py-2 pr-4 text-slate-200">{formatRupees(tx.balanceAfter)}</td>
                  <td className="py-2 text-slate-500">{formatTime(tx.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <PlayerProfileModal player={selectedProfile} onClose={() => setSelectedProfile(null)} />
    </div>
  );
}
