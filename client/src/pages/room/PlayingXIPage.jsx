import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, Award, CheckCircle2 } from 'lucide-react';
import { TeamLogo } from '../../components/TeamLogo.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useRoom } from '../../context/RoomContext.jsx';
import { api, getErrorMessage } from '../../services/api.js';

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

  const togglePlayer = (pid) => {
    if (orderedIds.includes(pid)) {
      setOrderedIds((prev) => prev.filter((x) => x !== pid));
      if (captain === pid) setCaptain('');
      if (viceCaptain === pid) setViceCaptain('');
      if (wicketkeeper === pid) setWicketkeeper('');
    } else if (orderedIds.length < 11) {
      setOrderedIds((prev) => [...prev, pid]);
    }
  };

  const move = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= orderedIds.length) return;
    const copy = [...orderedIds];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    setOrderedIds(copy);
  };

  const selectedEntries = myFranchise
    ? orderedIds.map((pid) => myFranchise.players.find((p) => String(p._id) === String(pid))).filter(Boolean)
    : [];
  const benchEntries = myFranchise
    ? myFranchise.players.filter((p) => !orderedIds.includes(p._id))
    : [];

  const maxXIoverseas = room?.rules?.xiConstraints?.maxOverseas ?? 4;
  const selectedOverseas = selectedEntries.filter((p) => p.overseas).length;

  const submitXI = async () => {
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
        <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Final Squad Selection</p>
        <h1 className="font-display text-3xl font-bold text-white">Playing XI Submission & Summaries</h1>
        <p className="text-xs text-slate-400 mt-1">
          Select 11 unique players, arrange batting order, assign Captain, Vice-Captain (different), and Wicketkeeper. Max overseas in XI: {maxXIoverseas}.
        </p>
      </div>

      {myFranchise && room?.status === 'playing-xi' && (
        <div className="grid lg:grid-cols-12 gap-5">
          <section className="lg:col-span-6 rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-3">
            <h2 className="font-display text-2xl font-bold text-white">Your Squad ({myFranchise.players.length})</h2>
            <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1">
              {myFranchise.players.map((p) => {
                const picked = orderedIds.includes(p._id);
                return (
                  <label
                    key={p._id}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs cursor-pointer ${
                      picked ? 'border-emerald-400 bg-emerald-500/10' : 'border-slate-800 bg-slate-950/60'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <input type="checkbox" checked={picked} onChange={() => togglePlayer(p._id)} />
                      <strong className="text-white">{p.name}</strong>
                      {p.overseas && <span className="text-[10px] text-amber-300">(OS)</span>}
                    </span>
                    <span className="text-slate-400">{p.role}</span>
                  </label>
                );
              })}
            </div>
          </section>

          <section className="lg:col-span-6 rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold text-white">Selected Playing XI ({selectedEntries.length}/11)</h2>
              <span className={`text-xs font-semibold ${selectedOverseas > maxXIoverseas ? 'text-red-400' : 'text-emerald-300'}`}>
                Overseas: {selectedOverseas}/{maxXIoverseas}
              </span>
            </div>

            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {selectedEntries.map((p, idx) => (
                <div key={p._id} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-slate-500 w-5">{idx + 1}.</span>
                    <span className="font-semibold text-white">{p.name}</span>
                    <span className="text-[10px] text-slate-400">({p.role})</span>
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
                <select value={wicketkeeper} onChange={(e) => setWicketkeeper(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white">
                  <option value="">Select WK</option>
                  {selectedEntries.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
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
              disabled={busy || selectedEntries.length !== 11 || !captain || !viceCaptain || !wicketkeeper}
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
            No Playing XIs have been submitted yet. {room?.status !== 'playing-xi' && room?.status !== 'complete' ? 'Submission opens once the organizer completes the auction.' : ''}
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
