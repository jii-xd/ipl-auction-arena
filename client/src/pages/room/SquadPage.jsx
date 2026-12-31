import React, { useEffect, useMemo, useState } from 'react';
import { Shield, Users } from 'lucide-react';
import { PlayerProfileModal } from '../../components/PlayerProfileModal.jsx';
import { TeamLogo } from '../../components/TeamLogo.jsx';
import { useRoom } from '../../context/RoomContext.jsx';
import { formatRupees, initials, titleCase } from '../../utils/format.js';

const SPIN_KEYWORDS = ['spin', 'legbreak', 'offbreak', 'orthodox', 'wrist', 'googly', 'mystery'];

function classifyPlayer(player) {
  if (player.role === 'Batter') return 'batsman';
  if (player.role === 'All-rounder') return 'allrounder';
  if (player.role === 'Wicketkeeper') return 'wicketkeeper';
  if (player.role === 'Spinner') return 'spin';
  if (player.role === 'Fast bowler') return 'fast';

  const text = `${player.bowlingStyle || ''} ${(player.skillset || []).join(' ')} ${player.set || ''}`.toLowerCase();
  if (SPIN_KEYWORDS.some((kw) => text.includes(kw))) return 'spin';
  return 'fast';
}

const CATEGORIES = [
  { key: 'batsman', label: 'Batsman', accent: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10' },
  { key: 'allrounder', label: 'All-Rounder', accent: 'text-amber-300 border-amber-500/30 bg-amber-500/10' },
  { key: 'wicketkeeper', label: 'Wicketkeeper', accent: 'text-sky-300 border-sky-500/30 bg-sky-500/10' },
  { key: 'spin', label: 'Spin Bowler', accent: 'text-violet-300 border-violet-500/30 bg-violet-500/10' },
  { key: 'fast', label: 'Fast Bowler', accent: 'text-rose-300 border-rose-500/30 bg-rose-500/10' }
];

export function SquadPage() {
  const { room, franchises, players, myFranchise } = useRoom();
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [showPreRetention, setShowPreRetention] = useState(true);
  const [profilePlayer, setProfilePlayer] = useState(null);

  useEffect(() => {
    if (!selectedTeamId && franchises.length) {
      setSelectedTeamId(myFranchise?._id || franchises[0]._id);
    }
  }, [myFranchise?._id, franchises.length, selectedTeamId]);

  const activeTeam =
    franchises.find((f) => String(f._id) === String(selectedTeamId)) || myFranchise || franchises[0] || null;

  const displayedPlayers = useMemo(() => {
    if (!activeTeam) return [];
    const acquired = activeTeam.players || [];
    if (room?.status === 'retention' && showPreRetention) {
      const acquiredIds = new Set(acquired.map((p) => String(p._id)));
      const poolSquad = players.filter(
        (p) =>
          p.status === 'pool' &&
          !acquiredIds.has(String(p._id)) &&
          ((p.previousFranchise || '').toLowerCase() === (activeTeam.shortName || '').toLowerCase() ||
            (p.previousFranchise || '').toLowerCase() === (activeTeam.name || '').toLowerCase())
      );
      return [...acquired, ...poolSquad];
    }
    return acquired;
  }, [activeTeam, players, room?.status, showPreRetention]);

  const grouped = useMemo(() => {
    const map = { batsman: [], allrounder: [], wicketkeeper: [], spin: [], fast: [] };
    for (const p of displayedPlayers) {
      map[classifyPlayer(p)].push(p);
    }
    return map;
  }, [displayedPlayers]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Classified Team Roster</p>
          <h1 className="font-display text-3xl font-bold text-white">Squad Breakdown</h1>
          <p className="text-xs text-slate-400 mt-1">
            Inspect any franchise squad organized by Batsman, All-Rounder, Wicketkeeper, Spin Bowler, and Fast Bowler.
          </p>
        </div>

        {room?.status === 'retention' && (
          <label className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#0f172a] px-3 py-2 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={showPreRetention}
              onChange={(e) => setShowPreRetention(e.target.checked)}
            />
            Include Current Pre-Retention Squad
          </label>
        )}
      </div>

      {/* Franchise Switcher Strip */}
      <div className="flex flex-wrap gap-2">
        {franchises.map((f) => {
          const isSelected = activeTeam && String(f._id) === String(activeTeam._id);
          const isMine = myFranchise && String(f._id) === String(myFranchise._id);
          return (
            <button
              key={f._id}
              type="button"
              onClick={() => setSelectedTeamId(f._id)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                isSelected
                  ? 'border-emerald-400 bg-emerald-500/15 text-white'
                  : 'border-slate-800 bg-[#0f172a] text-slate-300 hover:border-slate-600'
              }`}
            >
              <TeamLogo franchise={f} size="xs" />
              <span>{f.shortName}</span>
              <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-400">{f.players.length}</span>
              {isMine && <span className="text-[9px] text-emerald-400 font-bold">YOU</span>}
            </button>
          );
        })}
      </div>

      {activeTeam && (
        <>
          {/* Selected Franchise Summary Banner */}
          <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <TeamLogo franchise={activeTeam} size="xl" />
              <div>
                <h2 className="font-display text-3xl font-bold text-white">{activeTeam.name}</h2>
                <p className="text-xs text-slate-400">
                  Owner: {activeTeam.owner?.name || 'Unclaimed'} · Remaining Purse:{' '}
                  <strong className="text-emerald-300">{formatRupees(activeTeam.remaining)}</strong> · Squad:{' '}
                  <strong className="text-white">{activeTeam.players.length}/{room?.rules?.maxSquad || 25}</strong> · Overseas:{' '}
                  <strong className="text-amber-300">{activeTeam.overseasCount}/{room?.rules?.maxOverseas || 8}</strong>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((cat) => (
                <div key={cat.key} className={`rounded-xl border px-3 py-1.5 text-center ${cat.accent}`}>
                  <div className="text-[10px] uppercase tracking-wider font-semibold">{cat.label}</div>
                  <div className="font-display text-xl font-bold text-white">{grouped[cat.key].length}</div>
                </div>
              ))}
            </div>
          </div>

          {/* 5 Classified Role Sections */}
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
            {CATEGORIES.map((cat) => {
              const list = grouped[cat.key];
              return (
                <section key={cat.key} className="rounded-2xl border border-slate-800 bg-[#0f172a] p-4 flex flex-col space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                    <h3 className="font-display text-xl font-bold text-white inline-flex items-center gap-2">
                      <Shield size={15} className="text-emerald-400" /> {cat.label}
                    </h3>
                    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${cat.accent}`}>
                      {list.length}
                    </span>
                  </div>

                  {list.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-500 inline-flex items-center justify-center gap-1.5">
                      <Users size={14} /> No players in this category yet.
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
                      {list.map((p) => (
                        <button
                          key={p._id}
                          type="button"
                          onClick={() => setProfilePlayer(p)}
                          className="w-full flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-left hover:border-slate-600 transition"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="h-7 w-7 rounded-md bg-slate-800 grid place-items-center text-xs font-bold text-emerald-300 flex-shrink-0">
                              {initials(p.name)}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white truncate">
                                {p.name}{' '}
                                {p.overseas && <span className="text-[10px] text-amber-300">(OS)</span>}
                              </div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {p.capped ? 'Capped' : 'Uncapped'} ·{' '}
                                {p.status === 'pool'
                                  ? 'Current Squad (Pending Retention)'
                                  : titleCase(p.acquiredType || p.status)}
                              </div>
                            </div>
                          </div>
                          <span className="text-xs font-bold text-amber-300 flex-shrink-0 ml-2">
                            {p.soldPrice ? formatRupees(p.soldPrice) : formatRupees(p.basePrice)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}

      <PlayerProfileModal player={profilePlayer} onClose={() => setProfilePlayer(null)} />
    </div>
  );
}
