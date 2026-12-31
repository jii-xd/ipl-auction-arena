import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Gavel, RotateCcw, Search } from 'lucide-react';
import { StatusBadge } from '../../components/Brand.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useRoom } from '../../context/RoomContext.jsx';
import { api, getErrorMessage } from '../../services/api.js';
import { formatRupees, LAKH } from '../../utils/format.js';

export function UnsoldPoolPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { notify } = useAuth();
  const { room, unsoldPlayers, isOrganizer, refresh } = useRoom();

  const [roleFilter, setRoleFilter] = useState('all');
  const [originFilter, setOriginFilter] = useState('all');
  const [maxPriceCr, setMaxPriceCr] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    return unsoldPlayers.filter((u) => {
      const p = u.poolEntry;
      if (!p) return false;
      if (search && !`${p.name} ${p.nationality}`.toLowerCase().includes(search.toLowerCase())) return false;
      if (roleFilter !== 'all' && p.role !== roleFilter) return false;
      if (originFilter === 'indian' && p.overseas) return false;
      if (originFilter === 'overseas' && !p.overseas) return false;
      if (maxPriceCr && u.recallBasePrice > Number(maxPriceCr) * 10_000_000) return false;
      return true;
    });
  }, [unsoldPlayers, search, roleFilter, originFilter, maxPriceCr]);

  const runAction = async (fn, msg) => {
    setBusy(true);
    try {
      await fn();
      if (msg) notify(msg);
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err, 'Action failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Single Recall Round</p>
          <h1 className="font-display text-3xl font-bold text-white">Unsold Pool</h1>
          <p className="text-xs text-slate-400 mt-1">
            Only explicitly added unsold players can return for ONE recall round. Sold players can never return.
          </p>
        </div>

        {isOrganizer && (
          <div className="flex flex-wrap gap-2">
            {room?.status === 'main' && !room?.recallRoundUsed && (
              <button
                type="button"
                disabled={busy}
                onClick={() => runAction(() => api.post(`/rooms/${id}/transitions/recall`), 'Single recall round opened!')}
                className="rounded-xl bg-violet-500 px-4 py-2 text-xs font-bold text-white hover:bg-violet-400 inline-flex items-center gap-1.5"
              >
                <RotateCcw size={14} /> Open Single Recall Round
              </button>
            )}
            {room?.status === 'recall' && !room?.recallClosed && (
              <button
                type="button"
                disabled={busy}
                onClick={() => runAction(() => api.post(`/rooms/${id}/transitions/close-recall`), 'Recall round closed permanently')}
                className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950"
              >
                Close Recall Round
              </button>
            )}
          </div>
        )}
      </div>

      <div className="grid sm:grid-cols-4 gap-3">
        <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#0f172a] px-3 py-2">
          <Search size={14} className="text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search unsold…" className="w-full bg-transparent text-xs text-white outline-none" />
        </div>
        <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="rounded-xl border border-slate-800 bg-[#0f172a] px-3 py-2 text-xs text-slate-200">
          <option value="all">All Roles</option>
          {['Batter', 'Wicketkeeper', 'All-rounder', 'Bowler', 'Fast bowler', 'Spinner'].map((r) => <option key={r}>{r}</option>)}
        </select>
        <select value={originFilter} onChange={(e) => setOriginFilter(e.target.value)} className="rounded-xl border border-slate-800 bg-[#0f172a] px-3 py-2 text-xs text-slate-200">
          <option value="all">Indian & Overseas</option>
          <option value="indian">Indian</option>
          <option value="overseas">Overseas</option>
        </select>
        <input
          type="number"
          min={0}
          step="0.5"
          value={maxPriceCr}
          onChange={(e) => setMaxPriceCr(e.target.value)}
          placeholder="Max price (₹ Cr)"
          className="rounded-xl border border-slate-800 bg-[#0f172a] px-3 py-2 text-xs text-white"
        />
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#0f172a]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-4 py-3">Player</th>
              <th className="px-4 py-3">Role & Country</th>
              <th className="px-4 py-3">Original Base</th>
              <th className="px-4 py-3">Recall Base</th>
              <th className="px-4 py-3">Recall Pool</th>
              <th className="px-4 py-3">Outcome</th>
              {isOrganizer && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {filtered.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-500">No unsold players recorded yet.</td></tr>
            ) : (
              filtered.map((u) => {
                const p = u.poolEntry;
                return (
                  <tr key={u._id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold text-white">{p.name}</td>
                    <td className="px-4 py-3 text-slate-300">{p.role} · {p.nationality}</td>
                    <td className="px-4 py-3 text-slate-400">{formatRupees(u.originalBasePrice)}</td>
                    <td className="px-4 py-3 font-semibold text-emerald-300">
                      {isOrganizer && !u.recalled && !room?.recallClosed ? (
                        <button
                          type="button"
                          className="underline decoration-dotted"
                          onClick={() => {
                            const val = window.prompt('Edit recall base price (Lakhs):', String(Math.round(u.recallBasePrice / LAKH)));
                            if (val && Number(val) > 0) {
                              runAction(
                                () =>
                                  api.patch(`/rooms/${id}/unsold/${p._id}`, {
                                    addToUnsoldPool: u.addedToUnsoldPool,
                                    recallBasePrice: Math.round(Number(val) * LAKH)
                                  }),
                                'Recall base price updated'
                              );
                            }
                          }}
                        >
                          {formatRupees(u.recallBasePrice)}
                        </button>
                      ) : (
                        formatRupees(u.recallBasePrice)
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold border ${u.addedToUnsoldPool ? 'border-emerald-500/40 text-emerald-300' : 'border-red-500/40 text-red-300'}`}>
                        {u.addedToUnsoldPool ? 'Included' : 'Excluded'}
                      </span>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={u.recallOutcome} /></td>
                    {isOrganizer && (
                      <td className="px-4 py-3 text-right space-x-2">
                        {!u.recalled && !room?.recallClosed && p.status === 'unsold' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                () => api.patch(`/rooms/${id}/unsold/${p._id}`, { addToUnsoldPool: !u.addedToUnsoldPool }),
                                u.addedToUnsoldPool ? 'Removed from recall pool' : 'Added to recall pool'
                              )
                            }
                            className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:border-emerald-400"
                          >
                            {u.addedToUnsoldPool ? 'Exclude' : 'Include'}
                          </button>
                        )}
                        {room?.status === 'recall' && !room?.recallClosed && u.addedToUnsoldPool && !u.recalled && p.status === 'unsold' && !room?.auction?.poolEntry && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(async () => {
                                await api.post(`/rooms/${id}/nominate`, { poolEntryId: p._id });
                                navigate(`/room/${id}`);
                              }, 'Player nominated for recall!')
                            }
                            className="rounded-lg bg-emerald-400 px-2.5 py-1 text-[11px] font-bold text-slate-950 inline-flex items-center gap-1"
                          >
                            <Gavel size={12} /> Nominate
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
