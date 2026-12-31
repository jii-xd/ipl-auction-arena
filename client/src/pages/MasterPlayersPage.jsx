import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckSquare, Plus, Search, Trash2, Upload } from 'lucide-react';
import { Brand } from '../components/Brand.jsx';
import { PlayerProfileModal } from '../components/PlayerProfileModal.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { api, getErrorMessage } from '../services/api.js';
import { CRORE, formatRupees, initials, LAKH } from '../utils/format.js';

const ROLES = ['Batter', 'Wicketkeeper', 'All-rounder', 'Bowler', 'Fast bowler', 'Spinner'];

export function MasterPlayersPage({ roomId = null, onAddedToRoom = null }) {
  const { user, notify } = useAuth();
  const isOrganizer = user?.role === 'organizer';
  const [players, setPlayers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [originFilter, setOriginFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [activeProfile, setActiveProfile] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);

  const emptyForm = {
    name: '',
    nationality: 'India',
    overseas: false,
    role: 'Batter',
    battingStyle: 'Right-hand bat',
    bowlingStyle: 'None',
    skillsetText: 'Top order, Powerplay',
    capped: true,
    basePriceLakhs: 200,
    previousFranchise: '',
    defaultSet: 'Batters',
    statsSource: 'sample',
    photo: ''
  };
  const [form, setForm] = useState(emptyForm);

  const loadPlayers = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/players');
      setPlayers(data);
    } catch (err) {
      notify(getErrorMessage(err, 'Failed to load player database'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPlayers();
  }, []);

  const filtered = useMemo(() => {
    return players.filter((p) => {
      const text = `${p.name} ${p.nationality} ${p.previousFranchise || ''} ${(p.skillset || []).join(' ')}`.toLowerCase();
      if (search && !text.includes(search.toLowerCase())) return false;
      if (roleFilter && p.role !== roleFilter) return false;
      if (originFilter === 'indian' && p.overseas) return false;
      if (originFilter === 'overseas' && !p.overseas) return false;
      return true;
    });
  }, [players, search, roleFilter, originFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setShowForm(true);
  };

  const openEdit = (p) => {
    setEditing(p._id);
    setForm({
      name: p.name,
      nationality: p.nationality || 'India',
      overseas: Boolean(p.overseas),
      role: p.role,
      battingStyle: p.battingStyle || '',
      bowlingStyle: p.bowlingStyle || '',
      skillsetText: (p.skillset || []).join(', '),
      capped: Boolean(p.capped),
      basePriceLakhs: Math.round((p.defaultBasePrice || 20 * LAKH) / LAKH),
      previousFranchise: p.previousFranchise || '',
      defaultSet: p.defaultSet || 'Batters',
      statsSource: p.statsSource || 'sample',
      photo: p.photo || ''
    });
    setShowForm(true);
  };

  const handleSavePlayer = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        name: form.name,
        nationality: form.nationality,
        overseas: form.nationality.trim().toLowerCase() !== 'india' ? true : form.overseas,
        role: form.role,
        battingStyle: form.battingStyle,
        bowlingStyle: form.bowlingStyle,
        skillset: form.skillsetText.split(',').map((s) => s.trim()).filter(Boolean),
        capped: form.capped,
        defaultBasePrice: Number(form.basePriceLakhs) * LAKH,
        previousFranchise: form.previousFranchise,
        defaultSet: form.defaultSet,
        statsSource: form.statsSource,
        sampleStats: form.statsSource !== 'verified',
        photo: form.photo
      };

      if (editing) {
        await api.patch(`/players/${editing}`, payload);
        notify(`Updated ${payload.name}`);
      } else {
        await api.post('/players', payload);
        notify(`Added ${payload.name} to master database`);
      }
      setShowForm(false);
      await loadPlayers();
    } catch (err) {
      notify(getErrorMessage(err, 'Could not save player'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id, name) => {
    if (!window.confirm(`Remove ${name} from the master player database?`)) return;
    try {
      await api.delete(`/players/${id}`);
      notify(`Removed ${name}`);
      await loadPlayers();
    } catch (err) {
      notify(getErrorMessage(err, 'Could not delete player'), 'error');
    }
  };

  const handleFileImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
      const contentBase64 = btoa(binary);

      const endpoint = roomId ? `/rooms/${roomId}/pool/import` : '/players/import';
      const { data } = await api.post(endpoint, { filename: file.name, contentBase64 });
      notify(`Imported ${data.createdCount} new, ${data.updatedCount} updated player(s)`);
      await loadPlayers();
      onAddedToRoom?.();
    } catch (err) {
      notify(getErrorMessage(err, 'Import failed — use CSV or XLSX columns: name, nationality, role, base_price, capped, previous_franchise, set'), 'error');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const pushSelectedToRoom = async () => {
    if (!roomId || !selectedIds.length) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/rooms/${roomId}/pool/add`, { playerIds: selectedIds });
      notify(`Added ${data.addedCount} player(s) to room pool (${data.skippedCount} already in pool)`);
      setSelectedIds([]);
      onAddedToRoom?.();
    } catch (err) {
      notify(getErrorMessage(err, 'Could not add players to pool'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className={roomId ? 'space-y-5' : 'min-h-screen px-5 sm:px-8 py-6 max-w-7xl mx-auto space-y-6'}>
      {!roomId && (
        <div className="flex items-center justify-between">
          <Brand to="/lobby" />
          <Link to="/lobby" className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white">
            <ArrowLeft size={14} /> Back to Lobby
          </Link>
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Master Player Registry</p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white">Player Database</h1>
          <p className="text-xs text-slate-400 mt-1">
            Central master catalog separate from individual room pools. Sample profiles are clearly tagged.
          </p>
        </div>

        {isOrganizer && (
          <div className="flex flex-wrap items-center gap-2">
            {roomId && selectedIds.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={pushSelectedToRoom}
                className="rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300 inline-flex items-center gap-1.5"
              >
                <CheckSquare size={14} /> Add {selectedIds.length} to Room Pool
              </button>
            )}
            <label className="cursor-pointer rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-emerald-400 inline-flex items-center gap-1.5">
              <Upload size={14} className="text-emerald-400" /> Import CSV / XLSX
              <input type="file" accept=".csv,.xlsx" className="hidden" onChange={handleFileImport} />
            </label>
            <button
              type="button"
              onClick={openCreate}
              className="rounded-lg bg-emerald-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-300 inline-flex items-center gap-1.5"
            >
              <Plus size={14} /> New Master Player
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="flex-1 min-w-[220px] flex items-center gap-2 rounded-xl border border-slate-800 bg-[#0f172a] px-3 py-2">
          <Search size={15} className="text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, country, team, skillset…"
            className="w-full bg-transparent text-xs text-white outline-none"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="rounded-xl border border-slate-800 bg-[#0f172a] px-3 py-2 text-xs text-slate-200"
        >
          <option value="">All Roles</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        <select
          value={originFilter}
          onChange={(e) => setOriginFilter(e.target.value)}
          className="rounded-xl border border-slate-800 bg-[#0f172a] px-3 py-2 text-xs text-slate-200"
        >
          <option value="">Indian & Overseas</option>
          <option value="indian">Indian Only</option>
          <option value="overseas">Overseas Only</option>
        </select>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-[#0f172a]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-400">
            <tr>
              {roomId && isOrganizer && <th className="px-3 py-3 w-8">Pick</th>}
              <th className="px-4 py-3">Player</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Nationality</th>
              <th className="px-4 py-3">Prev Team</th>
              <th className="px-4 py-3">Default Base</th>
              <th className="px-4 py-3">Stats Type</th>
              {isOrganizer && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">Loading master players…</td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">No players match your filters.</td>
              </tr>
            ) : (
              filtered.map((p) => (
                <tr key={p._id} className="hover:bg-slate-800/40 transition">
                  {roomId && isOrganizer && (
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(p._id)}
                        onChange={() => toggleSelect(p._id)}
                      />
                    </td>
                  )}
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setActiveProfile(p)}
                      className="flex items-center gap-2.5 text-left hover:text-emerald-300"
                    >
                      <span className="h-8 w-8 rounded-lg bg-slate-800 border border-slate-700 grid place-items-center font-display font-bold text-emerald-300 overflow-hidden">
                        {p.photo ? <img src={p.photo} alt="" className="h-full w-full object-cover" /> : initials(p.name)}
                      </span>
                      <div>
                        <div className="font-semibold text-white">{p.name}</div>
                        <div className="text-[10px] text-slate-400">{p.capped ? 'Capped' : 'Uncapped'} · {p.defaultSet}</div>
                      </div>
                    </button>
                  </td>
                  <td className="px-4 py-3 text-slate-200">{p.role}</td>
                  <td className="px-4 py-3 text-slate-300">
                    {p.nationality} {p.overseas && <span className="ml-1 text-[10px] text-amber-300">(OS)</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-300">{p.previousFranchise || '—'}</td>
                  <td className="px-4 py-3 font-semibold text-emerald-300">{formatRupees(p.defaultBasePrice)}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] border ${p.statsSource === 'verified' ? 'border-emerald-500/40 text-emerald-300' : 'border-amber-500/30 text-amber-300'}`}>
                      {p.statsSource === 'verified' ? 'Verified' : 'Sample'}
                    </span>
                  </td>
                  {isOrganizer && (
                    <td className="px-4 py-3 text-right space-x-2">
                      <button type="button" onClick={() => openEdit(p)} className="text-sky-300 hover:underline">Edit</button>
                      <button type="button" onClick={() => handleDelete(p._id, p.name)} className="text-red-400 hover:text-red-300 inline-flex items-center">
                        <Trash2 size={13} />
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4" onClick={() => setShowForm(false)}>
          <form
            onSubmit={handleSavePlayer}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700 bg-[#0f172a] p-6 space-y-4"
          >
            <h3 className="font-display text-2xl font-bold text-white">{editing ? 'Edit Master Player' : 'Add Master Player'}</h3>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Player Name</span>
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Nationality</span>
                <input required value={form.nationality} onChange={(e) => setForm({ ...form, nationality: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Primary Role</span>
                <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white">
                  {ROLES.map((r) => <option key={r}>{r}</option>)}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Base Price (in Lakhs, e.g. 200 = ₹2 Cr)</span>
                <input type="number" min={5} value={form.basePriceLakhs} onChange={(e) => setForm({ ...form, basePriceLakhs: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Batting Style</span>
                <input value={form.battingStyle} onChange={(e) => setForm({ ...form, battingStyle: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Bowling Style</span>
                <input value={form.bowlingStyle} onChange={(e) => setForm({ ...form, bowlingStyle: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Previous Franchise</span>
                <input value={form.previousFranchise} onChange={(e) => setForm({ ...form, previousFranchise: e.target.value })} placeholder="CSK / MI / RCB…" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Default Auction Set</span>
                <input value={form.defaultSet} onChange={(e) => setForm({ ...form, defaultSet: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Skillset Tags (comma-separated)</span>
              <input value={form.skillsetText} onChange={(e) => setForm({ ...form, skillsetText: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Photo URL (optional)</span>
              <input value={form.photo} onChange={(e) => setForm({ ...form, photo: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white" />
            </label>
            <div className="flex flex-wrap items-center gap-5 text-xs text-slate-300">
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={form.capped} onChange={(e) => setForm({ ...form, capped: e.target.checked })} />
                Capped Player
              </label>
              <label className="inline-flex items-center gap-2">
                Stats Source:
                <select value={form.statsSource} onChange={(e) => setForm({ ...form, statsSource: e.target.value })} className="rounded border border-slate-700 bg-slate-950 px-2 py-1">
                  <option value="sample">Sample</option>
                  <option value="verified">Verified</option>
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-emerald-400 px-5 py-2 text-xs font-bold text-slate-950">
                {busy ? 'Saving…' : 'Save Player'}
              </button>
            </div>
          </form>
        </div>
      )}

      <PlayerProfileModal player={activeProfile} onClose={() => setActiveProfile(null)} />
    </div>
  );
}
