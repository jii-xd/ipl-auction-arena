import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, FastForward, Gavel, Plus, Search, Trash2 } from 'lucide-react';
import { StatusBadge } from '../../components/Brand.jsx';
import { PlayerProfileModal } from '../../components/PlayerProfileModal.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useRoom } from '../../context/RoomContext.jsx';
import { api, getErrorMessage } from '../../services/api.js';
import { formatRupees, LAKH } from '../../utils/format.js';

export function AuctionPoolPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { notify } = useAuth();
  const { room, players, isOrganizer, refresh } = useRoom();

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [setFilter, setSetFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [newSetName, setNewSetName] = useState('');
  const [profilePlayer, setProfilePlayer] = useState(null);
  const [busy, setBusy] = useState(false);

  const sets = useMemo(() => {
    const base = new Set(room?.rules?.sets || []);
    players.forEach((p) => p.set && base.add(p.set));
    return [...base];
  }, [room?.rules?.sets, players]);

  const setStats = useMemo(() => {
    return sets.map((s) => {
      const items = players.filter((p) => p.set === s);
      return {
        name: s,
        total: items.length,
        available: items.filter((p) => p.status === 'available').length,
        pool: items.filter((p) => p.status === 'pool').length,
        retained: items.filter((p) => p.status === 'retained').length,
        sold: items.filter((p) => p.status === 'sold').length
      };
    });
  }, [sets, players]);

  const filtered = useMemo(() => {
    return players
      .filter((p) => {
        const text = `${p.name} ${p.nationality} ${p.role} ${p.set} ${p.previousFranchise || ''}`.toLowerCase();
        if (query && !text.includes(query.toLowerCase())) return false;
        if (statusFilter !== 'all' && p.status !== statusFilter) return false;
        if (setFilter !== 'all' && p.set !== setFilter) return false;
        if (roleFilter !== 'all' && p.role !== roleFilter) return false;
        return true;
      })
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [players, query, statusFilter, setFilter, roleFilter]);

  const addAuctionSet = async (e) => {
    e.preventDefault();
    if (!newSetName.trim()) return;
    setBusy(true);
    try {
      const nextSets = [...new Set([...(room?.rules?.sets || []), newSetName.trim()])];
      await api.patch(`/rooms/${id}/rules`, { sets: nextSets });
      setNewSetName('');
      notify('Auction set added');
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err, 'Could not add set'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const updateEntry = async (poolEntryId, patch) => {
    setBusy(true);
    try {
      await api.patch(`/rooms/${id}/pool/${poolEntryId}`, patch);
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err, 'Update failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const removeEntry = async (poolEntryId, name) => {
    if (!window.confirm(`Remove ${name} from this room's auction pool?`)) return;
    setBusy(true);
    try {
      await api.delete(`/rooms/${id}/pool/${poolEntryId}`);
      notify(`${name} removed from pool`);
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err, 'Could not remove player'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const moveOrder = async (index, direction) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= filtered.length) return;
    const copy = [...filtered];
    [copy[index], copy[targetIdx]] = [copy[targetIdx], copy[index]];
    setBusy(true);
    try {
      await api.post(`/rooms/${id}/pool/reorder`, { orderedIds: copy.map((p) => p._id) });
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err, 'Could not reorder'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const nominate = async (poolEntryId) => {
    setBusy(true);
    try {
      await api.post(`/rooms/${id}/nominate`, { poolEntryId });
      notify('Player nominated to the live block!');
      await refresh();
      navigate(`/room/${id}`);
    } catch (err) {
      notify(getErrorMessage(err, 'Could not nominate'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const skipCurrentPool = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/rooms/${id}/pool/skip-set`);
      notify(`Skipped "${data.skippedSet}" → Moved to "${data.nextSet}"`);
      await refresh();
    } catch (err) {
      notify(getErrorMessage(err, 'Could not skip pool'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Room Auction Pool</p>
          <h1 className="font-display text-3xl font-bold text-white">Sets, Ordering & Pool Status</h1>
          <p className="text-xs text-slate-400 mt-1">
            {players.length} players in room · {players.filter((p) => p.status === 'available').length} available ·{' '}
            {players.filter((p) => p.status === 'sold').length} sold · {players.filter((p) => p.status === 'retained').length} retained
          </p>
        </div>

        {isOrganizer && (
          <div className="flex flex-wrap items-center gap-2">
            {room?.status === 'main' && (
              <button
                type="button"
                disabled={busy}
                onClick={skipCurrentPool}
                className="rounded-lg border border-sky-400/50 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/25 inline-flex items-center gap-1.5"
              >
                <FastForward size={14} /> Skip Current Set → Next Pool
              </button>
            )}
            <form onSubmit={addAuctionSet} className="flex items-center gap-2">
              <input
                value={newSetName}
                onChange={(e) => setNewSetName(e.target.value)}
                placeholder="New auction set name…"
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <button type="submit" disabled={busy} className="rounded-lg bg-emerald-400 px-3 py-2 text-xs font-bold text-slate-950 inline-flex items-center gap-1">
                <Plus size={14} /> Add Set
              </button>
            </form>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-7 gap-2.5">
        {setStats.map((st) => (
          <button
            key={st.name}
            type="button"
            onClick={() => setSetFilter(setFilter === st.name ? 'all' : st.name)}
            className={`rounded-xl border p-2.5 text-left transition ${
              setFilter === st.name
                ? 'border-emerald-400 bg-emerald-500/15'
                : 'border-slate-800 bg-[#0f172a] hover:border-slate-600'
            }`}
          >
            <div className="text-[11px] font-bold text-white truncate" title={st.name}>{st.name}</div>
            <div className="mt-1 flex flex-wrap gap-x-2 text-[10px] text-slate-400">
              <span className="text-emerald-300 font-semibold">{st.available} avail</span>
              {st.pool > 0 && <span className="text-sky-300">{st.pool} squad</span>}
              {st.retained > 0 && <span className="text-amber-300">{st.retained} ret (excl)</span>}
              {st.sold > 0 && <span>{st.sold} sold</span>}
            </div>
          </button>
        ))}
      </div>

      <div className="grid sm:grid-cols-4 gap-3">
        <div className="sm:col-span-1 flex items-center gap-2 rounded-xl border border-slate-800 bg-[#0f172a] px-3 py-2">
          <Search size={14} className="text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pool…"
            className="w-full bg-transparent text-xs text-white outline-none"
          />
        </div>
        <select value={setFilter} onChange={(e) => setSetFilter(e.target.value)} className="rounded-xl border border-slate-800 bg-[#0f172a] px-3 py-2 text-xs text-slate-200">
          <option value="all">All Auction Sets</option>
          {sets.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="rounded-xl border border-slate-800 bg-[#0f172a] px-3 py-2 text-xs text-slate-200">
          <option value="all">All Roles</option>
          {['Batter', 'Wicketkeeper', 'All-rounder', 'Bowler', 'Fast bowler', 'Spinner'].map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-xl border border-slate-800 bg-[#0f172a] px-3 py-2 text-xs text-slate-200">
          <option value="all">All Statuses</option>
          {['pool', 'retained', 'available', 'active', 'sold', 'unsold'].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#0f172a]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-4 py-3">Order</th>
              <th className="px-4 py-3">Player</th>
              <th className="px-4 py-3">Set</th>
              <th className="px-4 py-3">Base Price</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Franchise / Sold</th>
              {isOrganizer && <th className="px-4 py-3 text-right">Organizer Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {filtered.map((p, idx) => {
              const editable = !['sold', 'active', 'retained'].includes(p.status);
              return (
                <tr key={p._id} className="hover:bg-slate-800/40">
                  <td className="px-4 py-3 text-slate-400 font-mono">
                    {isOrganizer ? (
                      <div className="inline-flex items-center gap-1">
                        <button type="button" disabled={busy || idx === 0} onClick={() => moveOrder(idx, -1)} className="p-1 hover:text-white disabled:opacity-30"><ArrowUp size={13} /></button>
                        <span>{idx + 1}</span>
                        <button type="button" disabled={busy || idx === filtered.length - 1} onClick={() => moveOrder(idx, 1)} className="p-1 hover:text-white disabled:opacity-30"><ArrowDown size={13} /></button>
                      </div>
                    ) : (
                      idx + 1
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <button type="button" onClick={() => setProfilePlayer(p)} className="text-left hover:text-emerald-300">
                      <div className="font-semibold text-white">{p.name}</div>
                      <div className="text-[10px] text-slate-400">
                        {p.role} · {p.nationality} {p.overseas ? '(OS)' : ''} · {p.capped ? 'Capped' : 'Uncapped'}
                      </div>
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    {isOrganizer && editable ? (
                      <select
                        value={p.set}
                        onChange={(e) => updateEntry(p._id, { set: e.target.value })}
                        className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                      >
                        {sets.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    ) : (
                      <span className="text-slate-300">{p.set}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-semibold text-emerald-300">
                    {isOrganizer && editable ? (
                      <button
                        type="button"
                        onClick={() => {
                          const val = window.prompt(`Base price in Lakhs for ${p.name} (e.g. 200 = ₹2 Cr):`, String(Math.round(p.basePrice / LAKH)));
                          if (val && Number(val) > 0) updateEntry(p._id, { basePrice: Math.round(Number(val) * LAKH) });
                        }}
                        className="underline decoration-dotted hover:text-white"
                      >
                        {formatRupees(p.basePrice)}
                      </button>
                    ) : (
                      formatRupees(p.basePrice)
                    )}
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={p.status} /></td>
                  <td className="px-4 py-3 text-slate-300">
                    {p.franchise ? `${p.franchise.shortName || p.franchise.name} (${formatRupees(p.soldPrice)})` : '—'}
                  </td>
                  {isOrganizer && (
                    <td className="px-4 py-3 text-right space-x-2">
                      {room?.rules?.auctioneerMode !== 'auto' &&
                        ((room?.status === 'main' && p.status === 'available') ||
                          (room?.status === 'recall' && p.status === 'unsold' && p.history?.some((h) => h.recallEligible))) &&
                        !room?.auction?.poolEntry && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => nominate(p._id)}
                            className="rounded-lg bg-emerald-400 px-2.5 py-1 text-[11px] font-bold text-slate-950 inline-flex items-center gap-1"
                          >
                            <Gavel size={12} /> Nominate
                          </button>
                        )}
                      {editable && (
                        <button type="button" disabled={busy} onClick={() => removeEntry(p._id, p.name)} className="text-red-400 hover:text-red-300 inline-flex items-center">
                          <Trash2 size={14} />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <PlayerProfileModal player={profilePlayer} onClose={() => setProfilePlayer(null)} />
    </div>
  );
}
