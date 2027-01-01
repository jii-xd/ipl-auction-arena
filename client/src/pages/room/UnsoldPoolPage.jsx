import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRightLeft, CheckSquare, Gavel, RotateCcw, Search, Square } from 'lucide-react';
import { StatusBadge } from '../../components/Brand.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useRoom } from '../../context/RoomContext.jsx';
import { api, getErrorMessage } from '../../services/api.js';
import { formatRupees, LAKH } from '../../utils/format.js';

export function UnsoldPoolPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { notify } = useAuth();
  const { room, players, unsoldPlayers, isOrganizer, refresh } = useRoom();

  const [roleFilter, setRoleFilter] = useState('all');
  const [originFilter, setOriginFilter] = useState('all');
  const [setFilter, setSetFilter] = useState('all');
  const [recallFilter, setRecallFilter] = useState('all');
  const [maxPriceCr, setMaxPriceCr] = useState('');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [moveSet, setMoveSet] = useState('ALL');
  const [busy, setBusy] = useState(false);

  const remainingMainPool = useMemo(
    () => (players || []).filter((p) => p.status === 'available'),
    [players]
  );

  const mainPoolSets = useMemo(
    () => [...new Set(remainingMainPool.map((p) => p.set).filter(Boolean))],
    [remainingMainPool]
  );

  const allSets = useMemo(
    () => [...new Set([...(room?.rules?.sets || []), ...(unsoldPlayers || []).map((u) => u.poolEntry?.set).filter(Boolean)])],
    [room?.rules?.sets, unsoldPlayers]
  );

  const filtered = useMemo(() => {
    return unsoldPlayers.filter((u) => {
      const p = u.poolEntry;
      if (!p) return false;
      if (search && !`${p.name} ${p.nationality} ${p.set}`.toLowerCase().includes(search.toLowerCase())) return false;
      if (roleFilter !== 'all' && p.role !== roleFilter) return false;
      if (setFilter !== 'all' && p.set !== setFilter) return false;
      if (originFilter === 'indian' && p.overseas) return false;
      if (originFilter === 'overseas' && !p.overseas) return false;
      if (recallFilter === 'included' && !u.addedToUnsoldPool) return false;
      if (recallFilter === 'excluded' && u.addedToUnsoldPool) return false;
      if (maxPriceCr && u.recallBasePrice > Number(maxPriceCr) * 10_000_000) return false;
      return true;
    });
  }, [unsoldPlayers, search, roleFilter, setFilter, originFilter, recallFilter, maxPriceCr]);

  const selectableVisibleIds = useMemo(
    () =>
      filtered
        .filter((u) => !u.recalled && !room?.recallClosed && u.poolEntry?.status === 'unsold')
        .map((u) => u.poolEntry._id),
    [filtered, room?.recallClosed]
  );

  const allVisibleSelected =
    selectableVisibleIds.length > 0 && selectableVisibleIds.every((pid) => selectedIds.includes(pid));

  const includedCount = useMemo(
    () => unsoldPlayers.filter((u) => u.addedToUnsoldPool && !u.recalled).length,
    [unsoldPlayers]
  );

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

  const toggleSelect = (poolEntryId) => {
    setSelectedIds((prev) =>
      prev.includes(poolEntryId) ? prev.filter((x) => x !== poolEntryId) : [...prev, poolEntryId]
    );
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(selectableVisibleIds);
      setSelectedIds((prev) => prev.filter((x) => !visibleSet.has(x)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...selectableVisibleIds])]);
    }
  };

  const bulkDecision = (addToUnsoldPool) => {
    const targetIds = selectedIds.filter((x) => selectableVisibleIds.includes(x) || unsoldPlayers.some((u) => u.poolEntry?._id === x));
    if (!targetIds.length) return;
    runAction(async () => {
      await api.post(`/rooms/${id}/unsold/bulk`, { poolEntryIds: targetIds, addToUnsoldPool });
      setSelectedIds([]);
    }, addToUnsoldPool ? `Added ${targetIds.length} player(s) to Recall Pool` : `Excluded ${targetIds.length} player(s) from Recall Pool`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Single Recall Round</p>
          <h1 className="font-display text-3xl font-bold text-white">Unsold & Recall Pool Management</h1>
          <p className="text-xs text-slate-400 mt-1">
            Choose exactly which unsold players return for ONE recall round ({includedCount} ready in Recall List). Sold players can never return.
          </p>
        </div>

        {isOrganizer && (
          <div className="flex flex-wrap gap-2">
            {room?.status === 'main' && !room?.recallRoundUsed && (
              <button
                type="button"
                disabled={busy || remainingMainPool.length > 0 || Boolean(room?.auction?.poolEntry)}
                title={remainingMainPool.length > 0 ? 'Move remaining main pool players below before opening Recall Round' : ''}
                onClick={() => runAction(() => api.post(`/rooms/${id}/transitions/recall`), 'Single recall round opened!')}
                className="rounded-xl bg-violet-500 px-4 py-2 text-xs font-bold text-white hover:bg-violet-400 disabled:opacity-40 inline-flex items-center gap-1.5"
              >
                <RotateCcw size={14} /> Open Single Recall Round ({includedCount})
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

      {/* Move Remaining Current Auction Pool into Unsold/Recall Pool (for Automated & Manual after First Call) */}
      {isOrganizer && room?.status === 'main' && !room?.recallRoundUsed && (remainingMainPool.length > 0 || room?.auction?.poolEntry) && (
        <section className="rounded-2xl border border-violet-500/40 bg-violet-500/10 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-violet-300">After First Call Auction</p>
              <h2 className="font-display text-xl font-bold text-white">
                Move Current Auction Pool to Unsold / Recall Pool ({remainingMainPool.length} remaining)
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
              {room?.rules?.auctioneerMode === 'auto'
                ? 'Move un-auctioned players from the main pool so ONLY the Organizer manually picks which players enter the Automated Recall Round.'
                : 'Move un-auctioned players from the main pool so you can manually pick which players to include in the Recall Round.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={moveSet}
              onChange={(e) => setMoveSet(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              <option value="ALL">All Remaining Main Pool ({remainingMainPool.length})</option>
              {mainPoolSets.map((s) => (
                <option key={s} value={s}>
                  Set: {s} ({remainingMainPool.filter((p) => p.set === s).length})
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runAction(
                  () =>
                    api.post(`/rooms/${id}/unsold/move-pool`, {
                      moveAll: moveSet === 'ALL',
                      set: moveSet !== 'ALL' ? moveSet : undefined,
                      includeInRecall: false
                    }),
                  'Moved pool players to Unsold list — select which players to recall below'
                )
              }
              className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 inline-flex items-center gap-1.5"
            >
              <ArrowRightLeft size={14} /> Move to Unsold (Pick Recall List Manually)
            </button>

            {room?.rules?.auctioneerMode !== 'auto' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(
                    () =>
                      api.post(`/rooms/${id}/unsold/move-pool`, {
                        moveAll: moveSet === 'ALL',
                        set: moveSet !== 'ALL' ? moveSet : undefined,
                        includeInRecall: true
                      }),
                    'Moved and included players directly in Recall Pool'
                  )
                }
                className="rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25"
              >
                Move & Include in Recall
              </button>
            )}
          </div>
        </section>
      )}

      <div className="grid sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#0f172a] px-3 py-2">
          <Search size={14} className="text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search unsold…" className="w-full bg-transparent text-xs text-white outline-none" />
        </div>
        <select value={recallFilter} onChange={(e) => setRecallFilter(e.target.value)} className="rounded-xl border border-slate-800 bg-[#0f172a] px-3 py-2 text-xs text-slate-200">
          <option value="all">All ({unsoldPlayers.length})</option>
          <option value="included">Recall List Only ({unsoldPlayers.filter((u) => u.addedToUnsoldPool).length})</option>
          <option value="excluded">Excluded ({unsoldPlayers.filter((u) => !u.addedToUnsoldPool).length})</option>
        </select>
        <select value={setFilter} onChange={(e) => setSetFilter(e.target.value)} className="rounded-xl border border-slate-800 bg-[#0f172a] px-3 py-2 text-xs text-slate-200">
          <option value="all">All Sets</option>
          {allSets.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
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

      {/* Organizer Bulk Selection Toolbar */}
      {isOrganizer && !room?.recallClosed && selectableVisibleIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0f172a] px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleSelectAllVisible}
              className="inline-flex items-center gap-1.5 font-semibold text-slate-200 hover:text-emerald-300"
            >
              {allVisibleSelected ? <CheckSquare size={15} className="text-emerald-400" /> : <Square size={15} />}
              {allVisibleSelected ? 'Deselect All Shown' : `Select All Shown (${selectableVisibleIds.length})`}
            </button>
            <span className="text-slate-400">{selectedIds.length} selected</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || selectedIds.length === 0}
              onClick={() => bulkDecision(true)}
              className="rounded-lg bg-emerald-400 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-40"
            >
              Include Selected in Recall
            </button>
            <button
              type="button"
              disabled={busy || selectedIds.length === 0}
              onClick={() => bulkDecision(false)}
              className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-[11px] font-semibold text-red-200 hover:bg-red-500/20 disabled:opacity-40"
            >
              Exclude Selected
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#0f172a]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
            <tr>
              {isOrganizer && (
                <th className="px-4 py-3 w-8">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    disabled={selectableVisibleIds.length === 0}
                  />
                </th>
              )}
              <th className="px-4 py-3">Player</th>
              <th className="px-4 py-3">Role & Set</th>
              <th className="px-4 py-3">Original Base</th>
              <th className="px-4 py-3">Recall Base</th>
              <th className="px-4 py-3">Recall Pool</th>
              <th className="px-4 py-3">Outcome</th>
              {isOrganizer && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {filtered.length === 0 ? (
              <tr><td colSpan={isOrganizer ? 8 : 6} className="px-4 py-8 text-center text-slate-500">No unsold players match your filters.</td></tr>
            ) : (
              filtered.map((u) => {
                const p = u.poolEntry;
                const canToggle = !u.recalled && !room?.recallClosed && p.status === 'unsold';
                return (
                  <tr key={u._id} className="hover:bg-slate-800/40">
                    {isOrganizer && (
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          disabled={!canToggle}
                          checked={selectedIds.includes(p._id)}
                          onChange={() => toggleSelect(p._id)}
                        />
                      </td>
                    )}
                    <td className="px-4 py-3 font-semibold text-white">
                      {p.name}
                      <span className="ml-1.5 text-[10px] font-normal text-slate-400">{p.nationality}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-300">{p.role} · {p.set}</td>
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
                        {canToggle && (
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
