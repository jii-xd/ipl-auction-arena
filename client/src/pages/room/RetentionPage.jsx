import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Lock, ShieldCheck, UploadCloud } from 'lucide-react';
import { TeamLogo } from '../../components/TeamLogo.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useRoom } from '../../context/RoomContext.jsx';
import { api, getErrorMessage } from '../../services/api.js';
import { formatRupees } from '../../utils/format.js';

export function RetentionPage() {
  const { id } = useParams();
  const { notify } = useAuth();
  const { room, franchises, players, retentions, myFranchise, isOrganizer, refresh } = useRoom();

  const [selectedFranchiseId, setSelectedFranchiseId] = useState(myFranchise?._id || franchises[0]?._id || '');
  const [selectedIds, setSelectedIds] = useState([]);
  const [busy, setBusy] = useState(false);

  const isAutoMode = room?.rules?.auctioneerMode === 'auto';
  const activeTeam =
    franchises.find(
      (f) => String(f._id) === String(isOrganizer && !isAutoMode ? selectedFranchiseId || franchises[0]?._id : myFranchise?._id)
    ) || null;

  useEffect(() => {
    if (!activeTeam) return;
    const existingRetained = retentions
      .filter((r) => String(r.franchise?._id || r.franchise) === String(activeTeam._id))
      .map((r) => String(r.poolEntry));
    setSelectedIds(existingRetained);
  }, [activeTeam?._id, retentions.length]);

  const slabs = room?.rules?.retentionSlabs || {
    capped: [180_000_000, 140_000_000, 110_000_000, 180_000_000, 140_000_000],
    uncapped: 40_000_000,
    maxCapped: 5,
    maxUncapped: 2,
    maxTotal: 6
  };

  // Eligible players belonging to this franchise's previous season squad (or already retained by it)
  const eligiblePlayers = useMemo(() => {
    if (!activeTeam) return [];
    const teamMatch = (p) => {
      const prev = (p.previousFranchise || '').trim().toLowerCase();
      return (
        prev === (activeTeam.shortName || '').toLowerCase() ||
        prev === (activeTeam.name || '').toLowerCase() ||
        (p.status === 'retained' && String(p.franchise?._id || p.franchise) === String(activeTeam._id))
      );
    };
    return players.filter((p) => ['pool', 'available', 'retained'].includes(p.status) && teamMatch(p));
  }, [players, activeTeam]);

  // Preview automatic slab assignment on the client matching backend calculateRetentionPlan
  const previewPlan = useMemo(() => {
    let cappedIdx = 0;
    let uncappedIdx = 0;
    let totalCost = 0;
    const rows = [];

    for (const pid of selectedIds) {
      const p = eligiblePlayers.find((x) => String(x._id) === String(pid));
      if (!p) continue;
      if (p.capped) {
        const cost = slabs.capped[cappedIdx] ?? null;
        rows.push({
          player: p,
          slotLabel: cost !== null ? `Capped Slot #${cappedIdx + 1}` : 'Exceeds Max Capped',
          cost: cost ?? 0,
          invalid: cost === null
        });
        if (cost !== null) totalCost += cost;
        cappedIdx += 1;
      } else {
        const valid = uncappedIdx < (slabs.maxUncapped ?? 2);
        rows.push({
          player: p,
          slotLabel: valid ? `Uncapped Slot #${uncappedIdx + 1}` : 'Exceeds Max Uncapped',
          cost: valid ? slabs.uncapped : 0,
          invalid: !valid
        });
        if (valid) totalCost += slabs.uncapped;
        uncappedIdx += 1;
      }
    }

    return { rows, totalCost };
  }, [selectedIds, eligiblePlayers, slabs]);

  const togglePlayer = (pid) => {
    setSelectedIds((prev) =>
      prev.includes(pid) ? prev.filter((x) => x !== pid) : prev.length < slabs.maxTotal ? [...prev, pid] : prev
    );
  };

  const runAction = async (fn, msg) => {
    setBusy(true);
    try {
      await fn();
      if (msg) notify(msg);
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err, 'Retention action failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = Boolean(activeTeam && ['setup', 'retention'].includes(room?.status) && !room?.retentionLocked && (isOrganizer || myFranchise));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Pre-Auction Retention System</p>
          <h1 className="font-display text-3xl font-bold text-white">Fixed Slab Retentions</h1>
          <p className="text-xs text-slate-400 mt-1">
            2025 IPL Preset: Capped 1st ₹18 Cr · 2nd ₹14 Cr · 3rd ₹11 Cr · 4th ₹18 Cr · 5th ₹14 Cr · Uncapped ₹4 Cr each.
          </p>
        </div>

        {isOrganizer && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !['setup', 'retention'].includes(room?.status)}
              onClick={() => runAction(() => api.post(`/rooms/${id}/retention/load-squads`), 'Previous-season squads loaded for retention')}
              className="rounded-xl border border-sky-400/50 bg-sky-500/15 px-3.5 py-2 text-xs font-bold text-sky-200 disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <UploadCloud size={14} /> Load Previous Squads
            </button>
            <button
              type="button"
              disabled={busy || room?.retentionLocked}
              onClick={() => runAction(() => api.post(`/rooms/${id}/retention/lock`), 'All retentions locked & unretained players released to auction pool')}
              className="rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <Lock size={14} /> {room?.retentionLocked ? 'Retentions Locked' : 'Review & Lock All Retentions'}
            </button>
          </div>
        )}
      </div>

      {/* Slab Reference Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
        {slabs.capped.map((amt, i) => (
          <div key={i} className="rounded-xl border border-slate-800 bg-[#0f172a] p-3">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Capped Slot #{i + 1}</div>
            <div className="font-display text-xl font-bold text-emerald-300 mt-0.5">{formatRupees(amt)}</div>
          </div>
        ))}
        <div className="rounded-xl border border-slate-800 bg-[#0f172a] p-3">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Uncapped (each)</div>
          <div className="font-display text-xl font-bold text-sky-300 mt-0.5">{formatRupees(slabs.uncapped)}</div>
        </div>
      </div>

      {/* Retention Builder */}
      <div className="grid lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-2xl font-bold text-white">Select Retention Candidates</h2>
            {isOrganizer && !isAutoMode && (
              <select
                value={activeTeam?._id || ''}
                onChange={(e) => {
                  setSelectedFranchiseId(e.target.value);
                  setSelectedIds([]);
                }}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
              >
                {franchises.map((f) => (
                  <option key={f._id} value={f._id}>{f.name}</option>
                ))}
              </select>
            )}
          </div>

          {!activeTeam ? (
            <div className="space-y-3">
              <p className="text-xs text-slate-300">
                Pick 1 of the available IPL franchises below to view your current squad and choose retention players:
              </p>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {franchises.map((f) => {
                  const taken = Boolean(f.owner);
                  return (
                    <button
                      key={f._id}
                      type="button"
                      disabled={taken || busy}
                      onClick={() =>
                        runAction(() => api.post(`/rooms/${id}/franchises/${f._id}/claim`), `Picked ${f.name}!`)
                      }
                      className={`rounded-xl border p-3 text-left flex items-center justify-between ${
                        taken
                          ? 'border-slate-800 bg-slate-950/40 opacity-50 cursor-not-allowed'
                          : 'border-slate-700 bg-slate-950 hover:border-emerald-400'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <TeamLogo franchise={f} size="sm" />
                        <span className="font-semibold text-xs text-white">{f.shortName} · {f.name}</span>
                      </span>
                      <span className="text-[10px] text-emerald-300">{taken ? `Taken (${f.owner.name})` : 'Pick Team'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : eligiblePlayers.length === 0 ? (
            <p className="text-xs text-slate-400">No eligible previous-franchise players found for {activeTeam.name}.</p>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {eligiblePlayers.map((p) => {
                const picked = selectedIds.includes(p._id);
                return (
                  <label
                    key={p._id}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 cursor-pointer transition ${
                      picked ? 'border-emerald-400 bg-emerald-500/10' : 'border-slate-800 bg-slate-950/60 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        disabled={!canSubmit}
                        checked={picked}
                        onChange={() => togglePlayer(p._id)}
                      />
                      <div>
                        <div className="text-xs font-semibold text-white">
                          {p.name} {p.overseas && <span className="text-amber-300 text-[10px]">(OS)</span>}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {p.role} · {p.capped ? 'Capped' : 'Uncapped'} · Status: {p.status}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-400">{p.previousFranchise}</span>
                  </label>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-4">
          <h2 className="font-display text-2xl font-bold text-white">Slot Assignment & Purse Deduction</h2>
          <p className="text-xs text-slate-400">
            Franchises cannot enter custom prices—the system applies the fixed slab based on capped/uncapped order.
          </p>

          <div className="space-y-2">
            {previewPlan.rows.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Select players on the left to preview exact slot deductions.</p>
            ) : (
              previewPlan.rows.map((row) => (
                <div
                  key={row.player._id}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                    row.invalid ? 'border-red-500/50 bg-red-500/10 text-red-200' : 'border-slate-800 bg-slate-950/60'
                  }`}
                >
                  <div>
                    <div className="font-semibold text-white">{row.player.name}</div>
                    <div className="text-[10px] text-slate-400">{row.slotLabel}</div>
                  </div>
                  <strong className="text-emerald-300">{formatRupees(row.cost)}</strong>
                </div>
              ))
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 flex items-center justify-between">
            <span className="text-xs text-slate-400">Total Retention Deduction</span>
            <strong className="font-display text-2xl font-bold text-amber-300">{formatRupees(previewPlan.totalCost)}</strong>
          </div>

          <button
            type="button"
            disabled={!canSubmit || busy || previewPlan.rows.some((r) => r.invalid)}
            onClick={() =>
              runAction(
                () => api.post(`/rooms/${id}/retention`, { franchiseId: activeTeam._id, playerIds: selectedIds }),
                `Submitted retentions for ${activeTeam.name}`
              )
            }
            className="w-full rounded-xl bg-emerald-400 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-40 inline-flex items-center justify-center gap-1.5"
          >
            <ShieldCheck size={15} /> Save Franchise Retention List
          </button>
        </section>
      </div>

      {/* Room-Wide Confirmed Retentions */}
      <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-3">
        <h2 className="font-display text-2xl font-bold text-white">Room Retentions Summary ({retentions.length})</h2>
        {retentions.length === 0 ? (
          <p className="text-xs text-slate-500">No players retained yet in this room.</p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {retentions.map((r) => (
              <div key={r._id} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold text-white">{r.player?.name}</div>
                  <div className="text-[10px] text-slate-400">
                    {r.franchise?.shortName} · {r.slotLabel} {r.locked ? '· Locked' : '· Draft'}
                  </div>
                </div>
                <strong className="text-amber-300">{formatRupees(r.cost)}</strong>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
