import React from 'react';
import { Award, Globe, Shield, Sparkles, X } from 'lucide-react';
import { formatRupees, formatTime, initials, titleCase } from '../utils/format.js';
import { StatusBadge } from './Brand.jsx';

export function PlayerProfileModal({ player, onClose }) {
  if (!player) return null;

  const stats = player.stats || {};
  const isVerified = player.statsSource === 'verified' || player.sampleStats === false;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700/80 bg-[#0f172a] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X size={18} />
        </button>

        <div className="flex flex-col sm:flex-row gap-5 items-start">
          <div className="relative h-28 w-28 flex-shrink-0 overflow-hidden rounded-xl border border-slate-700 bg-gradient-to-br from-slate-800 to-slate-900 grid place-items-center">
            {player.photo ? (
              <img src={player.photo} alt={player.name} className="h-full w-full object-cover" />
            ) : (
              <span className="font-display text-4xl font-bold text-emerald-300">{initials(player.name)}</span>
            )}
            <span className="absolute bottom-1.5 left-1.5 rounded bg-slate-950/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-200 border border-slate-700">
              {player.nationality}
            </span>
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">
                {player.overseas ? 'Overseas' : 'Indian'} · {player.capped ? 'Capped' : 'Uncapped'}
              </span>
              {player.status && <StatusBadge status={player.status} />}
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
                  isVerified
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                }`}
              >
                {isVerified ? 'Verified Stats' : 'Sample Stats'}
              </span>
            </div>

            <h2 className="mt-1 font-display text-3xl font-bold text-white">{player.name}</h2>
            <p className="text-xs text-slate-300 mt-0.5">
              {player.role}
              {player.previousFranchise ? ` · Prev: ${player.previousFranchise}` : ''}
              {player.set ? ` · Set: ${player.set}` : ''}
            </p>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {(player.skillset || []).map((skill) => (
                <span
                  key={skill}
                  className="rounded-full border border-slate-700 bg-slate-800/70 px-2.5 py-0.5 text-[11px] text-slate-300"
                >
                  {skill}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Base Price</span>
            <p className="mt-1 font-display text-xl font-bold text-white">
              {formatRupees(player.basePrice ?? player.defaultBasePrice)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Auction / Retention Price</span>
            <p className="mt-1 font-display text-xl font-bold text-amber-300">
              {player.soldPrice ? formatRupees(player.soldPrice) : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Current Franchise</span>
            <p className="mt-1 text-sm font-semibold text-emerald-300 truncate">
              {player.franchise?.name || 'Unsold / Free'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Styles</span>
            <p className="mt-1 text-xs text-slate-200 truncate">{player.battingStyle || '—'}</p>
            <p className="text-[11px] text-slate-400 truncate">{player.bowlingStyle || '—'}</p>
          </div>
        </div>

        <div className="mt-5 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Sparkles size={14} className="text-emerald-400" /> Career Snapshot
            </span>
            <span className="text-[10px] text-slate-400">
              {isVerified ? 'Verified record' : 'Illustrative sample fixture'}
            </span>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 text-center">
            {[
              ['Matches', stats.matches ?? 0],
              ['Runs', stats.runs ?? 0],
              ['Bat Avg', stats.battingAvg ?? 0],
              ['Strike Rate', stats.strikeRate ?? 0],
              ['Wickets', stats.wickets ?? 0],
              ['Economy', stats.economy ?? 0]
            ].map(([label, val]) => (
              <div key={label} className="rounded-lg bg-slate-950/60 p-2 border border-slate-800/80">
                <div className="text-[10px] text-slate-400">{label}</div>
                <div className="font-display text-lg font-bold text-white">{val}</div>
              </div>
            ))}
          </div>
          {player.bio && <p className="mt-3 text-xs text-slate-400">{player.bio}</p>}
        </div>

        {Array.isArray(player.history) && player.history.length > 0 && (
          <div className="mt-5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
              Room Auction History
            </h4>
            <div className="space-y-1.5">
              {player.history.map((item, idx) => (
                <div
                  key={`${item.type}-${idx}`}
                  className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/50 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-white">{titleCase(item.type)}</span>
                    <span className="text-slate-400 ml-2">
                      ({titleCase(item.round)}) {item.note ? `· ${item.note}` : ''}
                    </span>
                  </div>
                  <div className="text-right">
                    {item.price > 0 && <span className="font-semibold text-amber-300 mr-3">{formatRupees(item.price)}</span>}
                    <span className="text-[10px] text-slate-500">{formatTime(item.at)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
