import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Gavel, Plus, RotateCcw, Settings2, ShieldAlert } from 'lucide-react';
import { TeamLogo } from '../../components/TeamLogo.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useRoom } from '../../context/RoomContext.jsx';
import { api, getErrorMessage } from '../../services/api.js';
import { CRORE, formatRupees, titleCase } from '../../utils/format.js';

export function OrganizerDeskPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { notify } = useAuth();
  const { room, franchises, players, refresh } = useRoom();

  const [busy, setBusy] = useState(false);
  const [teamForm, setTeamForm] = useState({ name: '', shortName: '', color: '#38d399', ownerEmail: '' });
  const [assignEmail, setAssignEmail] = useState({});
  const [correctionNote, setCorrectionNote] = useState('');
  const [rulesForm, setRulesForm] = useState({
    auctioneerMode: room?.rules?.auctioneerMode || 'manual',
    initialPurseCr: Math.round((room?.rules?.initialPurse || 150 * CRORE) / CRORE),
    minSquad: room?.rules?.minSquad ?? 11,
    maxSquad: room?.rules?.maxSquad ?? 25,
    maxOverseas: room?.rules?.maxOverseas ?? 8,
    timerSeconds: room?.rules?.timerSeconds ?? 15,
    trading: room?.rules?.trading ?? true,
    allowCashOnlyTrades: room?.rules?.allowCashOnlyTrades ?? true,
    requireOrganizerTradeApproval: room?.rules?.requireOrganizerTradeApproval ?? true,
    rtmEnabled: room?.rules?.rtmEnabled ?? true,
    quickBids: room?.rules?.quickBids || []
  });

  useEffect(() => {
    if (!room?.rules) return;
    setRulesForm({
      auctioneerMode: room.rules.auctioneerMode || 'manual',
      initialPurseCr: Math.round((room.rules.initialPurse || 150 * CRORE) / CRORE),
      minSquad: room.rules.minSquad ?? 11,
      maxSquad: room.rules.maxSquad ?? 25,
      maxOverseas: room.rules.maxOverseas ?? 8,
      timerSeconds: room.rules.timerSeconds ?? 15,
      trading: room.rules.trading ?? true,
      allowCashOnlyTrades: room.rules.allowCashOnlyTrades ?? true,
      requireOrganizerTradeApproval: room.rules.requireOrganizerTradeApproval ?? true,
      rtmEnabled: room.rules.rtmEnabled ?? true,
      quickBids: room.rules.quickBids || []
    });
  }, [room?.updatedAt]);

  const runAction = async (fn, successMsg, redirectTo = null) => {
    setBusy(true);
    try {
      await fn();
      if (successMsg) notify(successMsg);
      await refresh();
      if (redirectTo) navigate(redirectTo);
    } catch (err) {
      notify(getErrorMessage(err, 'Action failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveRules = (e) => {
    e.preventDefault();
    runAction(
      () =>
        api.patch(`/rooms/${id}/rules`, {
          auctioneerMode: rulesForm.auctioneerMode,
          initialPurse: Number(rulesForm.initialPurseCr) * CRORE,
          minSquad: Number(rulesForm.minSquad),
          maxSquad: Number(rulesForm.maxSquad),
          maxOverseas: Number(rulesForm.maxOverseas),
          timerSeconds: Number(rulesForm.timerSeconds),
          trading: Boolean(rulesForm.trading),
          allowCashOnlyTrades: Boolean(rulesForm.allowCashOnlyTrades),
          requireOrganizerTradeApproval: Boolean(rulesForm.requireOrganizerTradeApproval),
          rtmEnabled: Boolean(rulesForm.rtmEnabled),
          quickBids: rulesForm.quickBids
        }),
      'Room configuration updated'
    );
  };

  const addFranchise = (e) => {
    e.preventDefault();
    runAction(async () => {
      await api.post(`/rooms/${id}/franchises`, {
        name: teamForm.name,
        shortName: teamForm.shortName || undefined,
        color: teamForm.color,
        ownerEmail: teamForm.ownerEmail || undefined
      });
      setTeamForm({ name: '', shortName: '', color: '#38d399', ownerEmail: '' });
    }, 'Franchise added');
  };

  const assignOwner = (franchiseId) => {
    const email = assignEmail[franchiseId] || '';
    runAction(
      () => api.put(`/rooms/${id}/franchises/${franchiseId}/owner`, { email: email.trim() || null }),
      'Franchise owner updated'
    );
  };

  const toggleQuickBid = (idx) => {
    setRulesForm((prev) => ({
      ...prev,
      quickBids: prev.quickBids.map((q, i) => (i === idx ? { ...q, enabled: !q.enabled } : q))
    }));
  };

  const availableCount = players.filter((p) => p.status === 'available').length;
  const underMinTeams = franchises.filter((f) => f.players.length < (room?.rules?.minSquad || 11));

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Organizer / Auctioneer Desk</p>
        <h1 className="font-display text-3xl font-bold text-white">Room Controls & Configuration</h1>
      </div>

      {/* Phase Workflow Controls */}
      <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Auction Lifecycle Phases</h2>
            <p className="text-xs text-slate-400">
              Current Phase: <strong className="text-emerald-300">{titleCase(room?.status)}</strong> · Available Main Pool: <strong>{availableCount}</strong>
            </p>
          </div>
          {underMinTeams.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
              <AlertTriangle size={14} /> {underMinTeams.length} franchise(s) below {room?.rules?.minSquad} players
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2.5">
          {room?.status === 'setup' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => runAction(() => api.post(`/rooms/${id}/transitions/retention`), 'Retention phase opened')}
              className="rounded-xl border border-sky-400/50 bg-sky-500/15 px-4 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/25"
            >
              1. Open Retention Phase
            </button>
          )}
          {['setup', 'retention'].includes(room?.status) && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runAction(
                  () => api.post(`/rooms/${id}/transitions/main`),
                  'Main auction is now open!',
                  `/room/${id}`
                )
              }
              className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-300"
            >
              2. Open Main Auction
            </button>
          )}
          {room?.status === 'main' && !room?.recallRoundUsed && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runAction(
                  () => api.post(`/rooms/${id}/transitions/recall`),
                  'Single Recall Round opened!',
                  `/room/${id}`
                )
              }
              className="rounded-xl border border-violet-400/50 bg-violet-500/15 px-4 py-2 text-xs font-bold text-violet-200 hover:bg-violet-500/25"
            >
              3. Open Single Recall Round
            </button>
          )}
          {room?.status === 'recall' && !room?.recallClosed && (
            <button
              type="button"
              disabled={busy}
              onClick={() => runAction(() => api.post(`/rooms/${id}/transitions/close-recall`), 'Recall round closed')}
              className="rounded-xl border border-amber-400/50 bg-amber-500/15 px-4 py-2 text-xs font-bold text-amber-200"
            >
              4. Close Recall Round
            </button>
          )}
          {['main', 'recall'].includes(room?.status) && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runAction(
                  () => api.post(`/rooms/${id}/transitions/playing-xi`, { force: true }),
                  'Playing XI submission opened!',
                  `/room/${id}/playing-xi`
                )
              }
              className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
            >
              End Auction & Open Playing XI
            </button>
          )}
          {room?.status === 'playing-xi' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => runAction(() => api.post(`/rooms/${id}/transitions/complete`, { force: true }), 'Auction room marked Complete!')}
              className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 inline-flex items-center gap-1.5"
            >
              <CheckCircle2 size={15} /> Complete Auction Room
            </button>
          )}
        </div>
      </section>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Rules & Quick Bid Settings */}
        <form onSubmit={saveRules} className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-4">
          <h2 className="font-display text-2xl font-bold text-white inline-flex items-center gap-2">
            <Settings2 size={18} className="text-emerald-400" /> Auction Rules & Quick Bids
          </h2>
          <label className="block space-y-1">
            <span className="text-xs text-slate-300">Auctioneer Mode</span>
            <select
              value={rulesForm.auctioneerMode}
              onChange={(e) => setRulesForm({ ...rulesForm, auctioneerMode: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              <option value="auto">Automated Auctioneer (Random player per set · Host can pick a team)</option>
              <option value="manual">Manual Auctioneer (Host nominates every player · Host has no team)</option>
            </select>
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Initial Purse (Cr)</span>
              <input type="number" min={10} value={rulesForm.initialPurseCr} onChange={(e) => setRulesForm({ ...rulesForm, initialPurseCr: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Min / Max Squad</span>
              <div className="grid grid-cols-2 gap-1.5">
                <input type="number" min={11} value={rulesForm.minSquad} onChange={(e) => setRulesForm({ ...rulesForm, minSquad: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
                <input type="number" min={11} max={30} value={rulesForm.maxSquad} onChange={(e) => setRulesForm({ ...rulesForm, maxSquad: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
              </div>
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Max OS / Timer (s)</span>
              <div className="grid grid-cols-2 gap-1.5">
                <input type="number" min={0} max={15} value={rulesForm.maxOverseas} onChange={(e) => setRulesForm({ ...rulesForm, maxOverseas: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
                <input type="number" min={5} max={120} value={rulesForm.timerSeconds} onChange={(e) => setRulesForm({ ...rulesForm, timerSeconds: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white" />
              </div>
            </label>
          </div>

          <div className="space-y-2 text-xs text-slate-300">
            <div className="font-semibold text-slate-200">Quick Bid Buttons</div>
            <div className="flex flex-wrap gap-2">
              {rulesForm.quickBids.map((qb, idx) => (
                <button
                  key={qb.amount}
                  type="button"
                  onClick={() => toggleQuickBid(idx)}
                  className={`rounded-lg border px-3 py-1.5 font-semibold ${
                    qb.enabled
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-slate-900 text-slate-500'
                  }`}
                >
                  +{formatRupees(qb.amount).replace('₹', '')} ({qb.enabled ? 'Enabled' : 'Disabled'})
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-2.5 text-xs text-slate-300 pt-1">
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={rulesForm.trading} onChange={(e) => setRulesForm({ ...rulesForm, trading: e.target.checked })} />
              Trading Enabled
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={rulesForm.allowCashOnlyTrades} onChange={(e) => setRulesForm({ ...rulesForm, allowCashOnlyTrades: e.target.checked })} />
              Allow Player-for-Cash Trades
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={rulesForm.requireOrganizerTradeApproval} onChange={(e) => setRulesForm({ ...rulesForm, requireOrganizerTradeApproval: e.target.checked })} />
              Require Organizer Trade Approval
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={rulesForm.rtmEnabled} onChange={(e) => setRulesForm({ ...rulesForm, rtmEnabled: e.target.checked })} />
              Enable Optional RTM Flag
            </label>
          </div>

          <button type="submit" disabled={busy} className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950">
            Save Configuration
          </button>
        </form>

        {/* Error Correction Panel */}
        <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-4">
          <h2 className="font-display text-2xl font-bold text-white inline-flex items-center gap-2">
            <ShieldAlert size={18} className="text-amber-400" /> Genuine Auction Error Correction
          </h2>
          <p className="text-xs text-slate-400">
            Every correction requires a reason and is permanently recorded in the room audit log and purse ledger.
          </p>
          <label className="block space-y-1">
            <span className="text-xs text-slate-300">Correction Reason / Audit Note</span>
            <input
              value={correctionNote}
              onChange={(e) => setCorrectionNote(e.target.value)}
              placeholder="e.g. Accidental double click on hammer"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
          </label>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={busy || !room?.auction?.bids?.length || correctionNote.trim().length < 3}
              onClick={() =>
                runAction(
                  () => api.post(`/rooms/${id}/auction/correct`, { type: 'undo_last_bid', note: correctionNote.trim() }),
                  'Last bid undone'
                )
              }
              className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-200 disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <RotateCcw size={14} /> Undo Last Bid
            </button>
            <button
              type="button"
              disabled={busy || Boolean(room?.auction?.poolEntry) || correctionNote.trim().length < 3}
              onClick={() =>
                runAction(
                  () => api.post(`/rooms/${id}/auction/correct`, { type: 'revert_last_settlement', note: correctionNote.trim() }),
                  'Last settlement reverted atomically'
                )
              }
              className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-200 disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <Gavel size={14} /> Revert Last SOLD/UNSOLD
            </button>
          </div>
        </section>
      </div>

      {/* Franchises & Owner Assignment */}
      <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-4">
        <h2 className="font-display text-2xl font-bold text-white">Franchises & Owner Assignment</h2>
        <form onSubmit={addFranchise} className="grid sm:grid-cols-5 gap-3 items-end">
          <label className="sm:col-span-2 block space-y-1">
            <span className="text-xs text-slate-300">Franchise Name</span>
            <input required value={teamForm.name} onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })} placeholder="e.g. Mumbai Indians" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-slate-300">Short Code</span>
            <input value={teamForm.shortName} onChange={(e) => setTeamForm({ ...teamForm, shortName: e.target.value.toUpperCase() })} placeholder="MI" maxLength={8} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-slate-300">Owner Email (optional)</span>
            <input type="email" value={teamForm.ownerEmail} onChange={(e) => setTeamForm({ ...teamForm, ownerEmail: e.target.value })} placeholder="owner1@arena.local" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
          </label>
          <button type="submit" disabled={busy} className="rounded-lg bg-emerald-400 py-2 px-3 text-xs font-bold text-slate-950 inline-flex items-center justify-center gap-1.5">
            <Plus size={14} /> Add Team
          </button>
        </form>

        <div className="divide-y divide-slate-800">
          {franchises.map((f) => (
            <div key={f._id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                <TeamLogo franchise={f} size="sm" />
                <div>
                  <div className="font-semibold text-white">{f.name}</div>
                  <div className="text-slate-400">
                    Current Owner: {f.owner ? `${f.owner.name} (${f.owner.email})` : 'Unassigned'} · Purse {formatRupees(f.remaining)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="email"
                  placeholder="owner@arena.local"
                  value={assignEmail[f._id] ?? f.owner?.email ?? ''}
                  onChange={(e) => setAssignEmail({ ...assignEmail, [f._id]: e.target.value })}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white w-48"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => assignOwner(f._id)}
                  className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-emerald-400"
                >
                  Assign
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
