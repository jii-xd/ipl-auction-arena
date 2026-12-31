import React, { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeftRight, Check, X } from 'lucide-react';
import { StatusBadge } from '../../components/Brand.jsx';
import { TeamLogo } from '../../components/TeamLogo.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useRoom } from '../../context/RoomContext.jsx';
import { api, getErrorMessage } from '../../services/api.js';
import { formatRupees, LAKH, titleCase } from '../../utils/format.js';

export function TradesPage() {
  const { id } = useParams();
  const { notify } = useAuth();
  const { room, franchises, trades, myFranchise, isOrganizer, refresh } = useRoom();

  const [type, setType] = useState('player_for_player');
  const [toFranchiseId, setToFranchiseId] = useState('');
  const [offeredIds, setOfferedIds] = useState([]);
  const [requestedIds, setRequestedIds] = useState([]);
  const [cashLakhs, setCashLakhs] = useState(0);
  const [cashDirection, setCashDirection] = useState('from_to_to');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const partnerTeams = useMemo(
    () => franchises.filter((f) => String(f._id) !== String(myFranchise?._id)),
    [franchises, myFranchise]
  );
  const partnerTeam = franchises.find((f) => String(f._id) === String(toFranchiseId)) || partnerTeams[0] || null;

  const toggle = (list, setList, pid) => {
    setList(list.includes(pid) ? list.filter((x) => x !== pid) : [...list, pid]);
  };

  const propose = async (e) => {
    e.preventDefault();
    if (!partnerTeam) return;
    setBusy(true);
    try {
      await api.post(`/rooms/${id}/trades`, {
        type,
        toFranchiseId: partnerTeam._id,
        offeredPlayerIds: offeredIds,
        requestedPlayerIds: type === 'player_for_cash' ? [] : requestedIds,
        cash: type === 'player_for_player' ? 0 : Math.round(Number(cashLakhs) * LAKH),
        cashDirection,
        note
      });
      setOfferedIds([]);
      setRequestedIds([]);
      setCashLakhs(0);
      setNote('');
      notify('Trade proposal submitted');
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err, 'Could not propose trade'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const decide = async (tradeId, decision) => {
    setBusy(true);
    try {
      await api.post(`/rooms/${id}/trades/${tradeId}/decide`, { decision });
      notify(`Trade ${decision}ed`);
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err, 'Trade action failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Pre-Auction & Post-Auction Trading</p>
        <h1 className="font-display text-3xl font-bold text-white">Trade Center</h1>
        <p className="text-xs text-slate-400 mt-1">
          Trading is currently <strong>{room?.rules?.trading ? 'Enabled' : 'Disabled'}</strong>
          {room?.rules?.requireOrganizerTradeApproval ? ' · Organizer approval required after franchise acceptance' : ''}
        </p>
      </div>

      {myFranchise && room?.rules?.trading && (
        <form onSubmit={propose} className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-4">
          <h2 className="font-display text-2xl font-bold text-white inline-flex items-center gap-2">
            <ArrowLeftRight size={18} className="text-emerald-400" /> Propose a Trade ({myFranchise.shortName})
          </h2>

          <div className="grid sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Trade Type</span>
              <select value={type} onChange={(e) => setType(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white">
                <option value="player_for_player">Player for Player</option>
                <option value="player_plus_cash">Player(s) + Cash</option>
                <option value="multi_player">Multiple Players Exchanged</option>
                {room?.rules?.allowCashOnlyTrades && <option value="player_for_cash">Player for Cash</option>}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Partner Franchise</span>
              <select value={partnerTeam?._id || ''} onChange={(e) => { setToFranchiseId(e.target.value); setRequestedIds([]); }} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white">
                {partnerTeams.map((t) => (
                  <option key={t._id} value={t._id}>{t.name} ({formatRupees(t.remaining)})</option>
                ))}
              </select>
            </label>
            {type !== 'player_for_player' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-xs text-slate-300">Cash (Lakhs)</span>
                  <input type="number" min={0} value={cashLakhs} onChange={(e) => setCashLakhs(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white" />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs text-slate-300">Direction</span>
                  <select value={cashDirection} onChange={(e) => setCashDirection(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white">
                    <option value="from_to_to">We Pay</option>
                    <option value="to_from">They Pay</option>
                  </select>
                </label>
              </div>
            )}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
              <div className="text-xs font-semibold text-emerald-300">Offer from {myFranchise.shortName}</div>
              <div className="max-h-48 overflow-y-auto space-y-1">
                {myFranchise.players.length === 0 ? (
                  <p className="text-xs text-slate-500">No players on your squad yet.</p>
                ) : (
                  myFranchise.players.map((p) => (
                    <label key={p._id} className="flex items-center justify-between text-xs py-1 px-2 rounded hover:bg-slate-900 cursor-pointer">
                      <span className="inline-flex items-center gap-2">
                        <input type="checkbox" checked={offeredIds.includes(p._id)} onChange={() => toggle(offeredIds, setOfferedIds, p._id)} />
                        {p.name} ({p.role})
                      </span>
                      <span className="text-slate-400">{formatRupees(p.soldPrice || p.basePrice)}</span>
                    </label>
                  ))
                )}
              </div>
            </div>

            {type !== 'player_for_cash' && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
                <div className="text-xs font-semibold text-amber-300">Request from {partnerTeam?.shortName}</div>
                <div className="max-h-48 overflow-y-auto space-y-1">
                  {!partnerTeam?.players?.length ? (
                    <p className="text-xs text-slate-500">Partner franchise has no players yet.</p>
                  ) : (
                    partnerTeam.players.map((p) => (
                      <label key={p._id} className="flex items-center justify-between text-xs py-1 px-2 rounded hover:bg-slate-900 cursor-pointer">
                        <span className="inline-flex items-center gap-2">
                          <input type="checkbox" checked={requestedIds.includes(p._id)} onChange={() => toggle(requestedIds, setRequestedIds, p._id)} />
                          {p.name} ({p.role})
                        </span>
                        <span className="text-slate-400">{formatRupees(p.soldPrice || p.basePrice)}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional trade note…" className="flex-1 min-w-[200px] rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
            <button type="submit" disabled={busy} className="rounded-xl bg-emerald-400 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-300">
              Submit Trade Proposal
            </button>
          </div>
        </form>
      )}

      {/* Trade History */}
      <section className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 space-y-3">
        <h2 className="font-display text-2xl font-bold text-white">Room Trade History ({trades.length})</h2>
        {trades.length === 0 ? (
          <p className="text-xs text-slate-500">No trade proposals in this room yet.</p>
        ) : (
          <div className="space-y-3">
            {trades.map((t) => {
              const isFrom = myFranchise && String(t.from?._id) === String(myFranchise._id);
              const isTo = myFranchise && String(t.to?._id) === String(myFranchise._id);
              const canApprove =
                (t.status === 'proposed' && (isTo || isOrganizer)) ||
                (t.status === 'awaiting_organizer' && isOrganizer);
              const canReject = ['proposed', 'awaiting_organizer'].includes(t.status) && (isTo || isOrganizer);
              const canCancel = ['proposed', 'awaiting_organizer'].includes(t.status) && (isFrom || isOrganizer);

              return (
                <div key={t._id} className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <TeamLogo franchise={t.from} size="xs" />
                      <span className="font-bold text-white">{t.from?.shortName}</span>
                      <ArrowLeftRight size={13} className="text-emerald-400" />
                      <TeamLogo franchise={t.to} size="xs" />
                      <span className="font-bold text-white">{t.to?.shortName}</span>
                      <span className="text-slate-400">· {titleCase(t.type)} · {titleCase(t.phase)}</span>
                    </div>
                    <StatusBadge status={t.status} />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-slate-400">{t.from?.shortName} sends: </span>
                      <strong className="text-slate-200">
                        {t.offeredPlayers.map((p) => p.name).join(', ') || 'No players'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400">{t.to?.shortName} sends: </span>
                      <strong className="text-slate-200">
                        {t.requestedPlayers.map((p) => p.name).join(', ') || 'No players'}
                      </strong>
                    </div>
                  </div>

                  {t.cash > 0 && (
                    <div className="text-xs text-amber-300">
                      Cash adjustment: {formatRupees(t.cash)} ({t.cashDirection === 'from_to_to' ? `${t.from?.shortName} → ${t.to?.shortName}` : `${t.to?.shortName} → ${t.from?.shortName}`})
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    {canApprove && (
                      <button type="button" disabled={busy} onClick={() => decide(t._id, 'approve')} className="rounded-lg bg-emerald-400 px-3 py-1.5 text-[11px] font-bold text-slate-950 inline-flex items-center gap-1">
                        <Check size={12} /> {t.status === 'awaiting_organizer' || isOrganizer ? 'Approve & Execute' : 'Accept Trade'}
                      </button>
                    )}
                    {canReject && (
                      <button type="button" disabled={busy} onClick={() => decide(t._id, 'reject')} className="rounded-lg border border-red-500/40 px-3 py-1.5 text-[11px] text-red-300 inline-flex items-center gap-1">
                        <X size={12} /> Reject
                      </button>
                    )}
                    {canCancel && (
                      <button type="button" disabled={busy} onClick={() => decide(t._id, 'cancel')} className="rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] text-slate-300">
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
