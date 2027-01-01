import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, ArrowDown, ArrowUp, Award, CheckCircle2 } from 'lucide-react';
import { TeamLogo } from '../../components/TeamLogo.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useRoom } from '../../context/RoomContext.jsx';
import { api, getErrorMessage } from '../../services/api.js';

const SPIN_KEYWORDS = ['spin', 'legbreak', 'offbreak', 'orthodox', 'wrist', 'googly', 'mystery'];

function classifyRole(player) {
  if (player.role === 'Batter') return 'batsman';
  if (player.role === 'Wicketkeeper') return 'wicketkeeper';
  if (player.role === 'All-rounder') return 'allrounder';
  if (player.role === 'Spinner') return 'spin';
  if (player.role === 'Fast bowler') return 'fast';
  const text = `${player.bowlingStyle || ''} ${(player.skillset || []).join(' ')} ${player.set || ''}`.toLowerCase();
  return SPIN_KEYWORDS.some((kw) => text.includes(kw)) ? 'spin' : 'fast';
}

const ROLE_GROUPS = [
  { key: 'batsman', label: 'Batsman', badge: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' },
  { key: 'wicketkeeper', label: 'Wicketkeeper', badge: 'text-sky-300 border-sky-500/30 bg-sky-500/10' },
  { key: 'allrounder', label: 'All-Rounder', badge: 'text-amber-300 border-amber-500/30 bg-amber-500/10' },
  { key: 'fast', label: 'Fast Bowler', badge: 'text-rose-300 border-rose-500/30 bg-rose-500/10' },
  { key: 'spin', label: 'Spin Bowler', badge: 'text-violet-300 border-violet-500/30 bg-violet-500/10' }
];

export function PlayingXIPage() {
  const { id } = useParams();
  const { notify } = useAuth();
  const { room, myFranchise, playingXIs, refresh } = useRoom();

  const [orderedIds, setOrderedIds] = useState([]);
  const [captain, setCaptain] = useState('');
  const [viceCaptain, setViceCaptain] = useState('');
  const [wicketkeeper, setWicketkeeper] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!myFranchise) return;
    const existing = playingXIs.find((x) => String(x.franchise?._id || x.franchise) === String(myFranchise._id));
    if (existing) {
      setOrderedIds(existing.players.map((p) => p._id));
      setCaptain(existing.captain?._id || '');
      setViceCaptain(existing.viceCaptain?._id || '');
      setWicketkeeper(existing.wicketkeeper?._id || '');
    }
  }, [myFranchise?._id, playingXIs.length]);

  const maxXIoverseas = Math.min(4, room?.rules?.xiConstraints?.maxOverseas ?? 4);
  const canEditXI = Boolean(myFranchise && ['main', 'recall', 'playing-xi'].includes(room?.status));

  const selectedEntries = useMemo(
    () =>
      myFranchise
        ? orderedIds.map((pid) => myFranchise.players.find((p) => String(p._id) === String(pid))).filter(Boolean)
        : [],
    [myFranchise, orderedIds]
  );

  const benchEntries = useMemo(
    () => (myFranchise ? myFranchise.players.filter((p) => !orderedIds.includes(p._id)) : []),
    [myFranchise, orderedIds]
  );

  const groupedSquad = useMemo(() => {
    const groups = { batsman: [], wicketkeeper: [], allrounder: [], fast: [], spin: [] };
    for (const p of myFranchise?.players || []) {
      groups[classifyRole(p)].push(p);
    }
    return groups;
  }, [myFranchise?.players]);

  const selectedWicketkeepers = useMemo(
    () => selectedEntries.filter((p) => p.role === 'Wicketkeeper'),
    [selectedEntries]
  );

  const selectedOverseas = selectedEntries.filter((p) => p.overseas).length;
  const hasWkInXI = selectedWicketkeepers.length > 0;
  const overseasExceeded = selectedOverseas > maxXIoverseas;

  // Keep selected wicketkeeper valid (must belong to designated Wicketkeeper list in selected 11)
  useEffect(() => {
    if (wicketkeeper && !selectedWicketkeepers.some((p) => String(p._id) === String(wicketkeeper))) {
      setWicketkeeper(selectedWicketkeepers[0]?._id || '');
    }
  }, [wicketkeeper, selectedWicketkeepers]);

  const togglePlayer = (playerObj) => {
    const pid = playerObj._id;
    if (orderedIds.includes(pid)) {
      setOrderedIds((prev) => prev.filter((x) => x !== pid));
      if (captain === pid) setCaptain('');
      if (viceCaptain === pid) setViceCaptain('');
      if (wicketkeeper === pid) setWicketkeeper('');
    } else {
      if (orderedIds.length >= 11) {
        notify('Playing XI already has 11 players — uncheck someone first', 'error');
        return;
      }
      if (playerObj.overseas && selectedOverseas >= maxXIoverseas) {
        notify(`Maximum ${maxXIoverseas} overseas players allowed in Playing XI`, 'error');
        return;
      }
      setOrderedIds((prev) => [...prev, pid]);
      if (!wicketkeeper && playerObj.role === 'Wicketkeeper') {
        setWicketkeeper(pid);
      }
    }
  };

  const move = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= orderedIds.length) return;
    const copy = [...orderedIds];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    setOrderedIds(copy);
  };

  const submitXI = async () => {
    if (!hasWkInXI) {
      notify('Pick at least 1 Wicketkeeper in your Playing XI before submitting', 'error');
      return;
    }
    if (overseasExceeded) {
      notify(`Playing XI cannot exceed ${maxXIoverseas} overseas players`, 'error');
      return;
    }
    setBusy(true);
    try {
      await api.post(`/rooms/${id}/playing-xi`, {
        players: orderedIds,
        captain,
        viceCaptain,
        wicketkeeper
      });
      notify('Playing XI submitted!');
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err, 'Playing XI validation failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Live &amp; Final Squad Selection</p>
        <h1 className="font-display text-3xl font-bold text-white">Playing XI Submission &amp; Summaries</h1>
        <p className="text-xs text-slate-400 mt-1">
          Build &amp; submit your Playing XI anytime once you own 11+ players (even during live auction). Max {maxXIoverseas} overseas slots &amp; at least 1 designated Wicketkeeper required.
        </p>
      </div>

      {canEditXI && (
        <div className="grid lg:grid-cols-12 gap-5">
          <section className="lg:col-span-6 rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold text-white">
                Your Squad by Role ({myFranchise.players.length})
              </h2>
              {myFranchise.players.length < 11 && (
                <span className="rounded-md border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                  Need {11 - myFranchise.players.length} more player(s) to submit XI
                </span>
              )}
            </div>

            <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
              {ROLE_GROUPS.map((group) => {
                const list = groupedSquad[group.key] || [];
                const pickedCount = list.filter((p) => orderedIds.includes(p._id)).length;
                return (
                  <div key={group.key} className="rounded-xl border border-slate-800/90 bg-slate-950/50 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${group.badge}`}>
                        {group.label} ({list.length})
                      </span>
                      <span className="text-[11px] text-slate-400">{pickedCount} picked</span>
                    </div>
                    {list.length === 0 ? (
                      <p className="text-[11px] text-slate-500 px-1">No players in this category yet.</p>
                    ) : (
                      <div className="space-y-1">
                        {list.map((p) => {
                          const picked = orderedIds.includes(p._id);
                          return (
                            <label
                              key={p._id}
                              className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition ${
                                picked ? 'border-emerald-400 bg-emerald-500/10' : 'border-slate-800 bg-slate-900/70 hover:border-slate-600'
                              }`}
                            >
                              <span className="inline-flex items-center gap-2 min-w-0">
                                <input type="checkbox" checked={picked} onChange={() => togglePlayer(p)} />
                                <strong className="text-white truncate">{p.name}</strong>
                                {p.overseas && (
                                  <span className="rounded bg-amber-500/15 border border-amber-400/30 px-1 py-0.2 text-[10px] text-amber-300">
                                    OS
                                  </span>
                                )}
                              </span>
                              <span className="text-[11px] text-slate-400 flex-shrink-0">{p.role}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="lg:col-span-6 rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold text-white">Selected Playing XI ({selectedEntries.length}/11)</h2>
              <span className={`text-xs font-semibold ${overseasExceeded ? 'text-red-400' : 'text-emerald-300'}`}>
                Overseas: {selectedOverseas}/{maxXIoverseas}
              </span>
            </div>

            {selectedEntries.length > 0 && !hasWkInXI && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-400/50 bg-amber-500/15 p-3 text-xs text-amber-100">
                <AlertTriangle size={15} className="text-amber-300 flex-shrink-0 mt-0.5" />
                <span>
                  No specialist <strong>Wicketkeeper</strong> is picked in your Playing XI. Select at least one player from the{' '}
                  <strong>Wicketkeeper</strong> category before submitting.
                </span>
              </div>
            )}

            {overseasExceeded && (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/50 bg-red-500/15 p-3 text-xs text-red-100">
                <AlertTriangle size={15} className="text-red-300 flex-shrink-0 mt-0.5" />
                <span>
                  Overseas slot limit exceeded ({selectedOverseas}/{maxXIoverseas}). Uncheck {selectedOverseas - maxXIoverseas} overseas player(s).
                </span>
              </div>
            )}

            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {selectedEntries.map((p, idx) => (
                <div key={p._id} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-slate-500 w-5">{idx + 1}.</span>
                    <span className="font-semibold text-white">{p.name}</span>
                    <span className="text-[10px] text-slate-400">
                      ({p.role}{p.overseas ? ' · OS' : ''})
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => move(idx, -1)} disabled={idx === 0} className="p-1 text-slate-400 hover:text-white disabled:opacity-30"><ArrowUp size={13} /></button>
                    <button type="button" onClick={() => move(idx, 1)} disabled={idx === selectedEntries.length - 1} className="p-1 text-slate-400 hover:text-white disabled:opacity-30"><ArrowDown size={13} /></button>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid sm:grid-cols-3 gap-2.5">
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-300">Captain (C)</span>
                <select value={captain} onChange={(e) => setCaptain(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white">
                  <option value="">Select C</option>
                  {selectedEntries.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-300">Vice-Captain (VC)</span>
                <select value={viceCaptain} onChange={(e) => setViceCaptain(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white">
                  <option value="">Select VC</option>
                  {selectedEntries.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-300">Wicketkeeper (WK)</span>
                <select
                  value={wicketkeeper}
                  onChange={(e) => setWicketkeeper(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                >
                  <option value="">
                    {selectedWicketkeepers.length ? 'Select WK' : 'No Keeper Picked'}
                  </option>
                  {selectedWicketkeepers.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {benchEntries.length > 0 && (
              <div className="text-[11px] text-slate-400">
                Bench ({benchEntries.length}): {benchEntries.map((b) => b.name).join(', ')}
              </div>
            )}

            <button
              type="button"
              disabled={
                busy ||
                selectedEntries.length !== 11 ||
                !captain ||
                !viceCaptain ||
                !wicketkeeper ||
                !hasWkInXI ||
                overseasExceeded
              }
              onClick={submitXI}
              className="w-full rounded-xl bg-emerald-400 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-40 inline-flex items-center justify-center gap-1.5"
            >
              <CheckCircle2 size={15} /> Submit Playing XI
            </button>
          </section>
        </div>
      )}

      {/* All Submitted Playing XIs */}
      <section className="space-y-3">
        <h2 className="font-display text-2xl font-bold text-white inline-flex items-center gap-2">
          <Award size={18} className="text-amber-400" /> Submitted Franchise XIs ({playingXIs.length})
        </h2>
        {playingXIs.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0f172a] p-6 text-xs text-slate-400">
            No Playing XIs have been submitted yet. Teams with 11+ players can submit anytime during the auction or after completion.
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            {playingXIs.map((xi) => (
              <div key={xi._id} className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <TeamLogo franchise={xi.franchise} size="sm" />
                    <h3 className="font-display text-xl font-bold text-white">{xi.franchise?.name}</h3>
                  </div>
                  <span className="text-[11px] text-slate-400">Bench: {xi.bench?.length || 0}</span>
                </div>
                <ol className="space-y-1 text-xs">
                  {xi.players.map((p, idx) => {
                    const isC = String(p._id) === String(xi.captain?._id);
                    const isVC = String(p._id) === String(xi.viceCaptain?._id);
                    const isWK = String(p._id) === String(xi.wicketkeeper?._id);
                    return (
                      <li key={p._id} className="flex items-center justify-between py-1 border-b border-slate-800/50 last:border-0">
                        <span>
                          <span className="font-mono text-slate-500 mr-2">{idx + 1}.</span>
                          <strong className="text-white">{p.name}</strong>
                          {isC && <span className="ml-1.5 rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] text-amber-300">C</span>}
                          {isVC && <span className="ml-1.5 rounded bg-sky-400/20 px-1.5 py-0.5 text-[10px] text-sky-300">VC</span>}
                          {isWK && <span className="ml-1.5 rounded bg-emerald-400/20 px-1.5 py-0.5 text-[10px] text-emerald-300">WK</span>}
                        </span>
                        <span className="text-slate-400">{p.role}{p.overseas ? ' · OS' : ''}</span>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
