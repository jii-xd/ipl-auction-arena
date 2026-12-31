import React from 'react';
import { Link } from 'react-router-dom';
import { Gavel } from 'lucide-react';

export function Brand({ to = '/' }) {
  return (
    <Link to={to} className="inline-flex items-center gap-2.5 group">
      <span className="h-9 w-9 rounded-lg bg-emerald-400 text-slate-950 grid place-items-center shadow-lg shadow-emerald-500/20 group-hover:bg-emerald-300 transition">
        <Gavel size={18} />
      </span>
      <span className="leading-none">
        <span className="block font-display text-lg font-extrabold tracking-wider text-white">
          IPL AUCTION <span className="text-emerald-400">ARENA</span>
        </span>
        <span className="block text-[9px] tracking-[0.22em] text-slate-400 uppercase mt-0.5">
          Fantasy Auction Platform
        </span>
      </span>
    </Link>
  );
}

export function StatusBadge({ status }) {
  const map = {
    live: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
    main: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
    sold: 'border-amber-400/50 bg-amber-400/15 text-amber-300',
    retained: 'border-sky-400/40 bg-sky-400/15 text-sky-300',
    unsold: 'border-red-500/40 bg-red-500/15 text-red-300',
    paused: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
    recall: 'border-violet-400/40 bg-violet-400/15 text-violet-200',
    'playing-xi': 'border-cyan-400/40 bg-cyan-400/15 text-cyan-200',
    complete: 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
  };
  const cls = map[status] || 'border-slate-700 bg-slate-800/80 text-slate-300';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${cls}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {(status || 'idle').replaceAll('-', ' ')}
    </span>
  );
}
