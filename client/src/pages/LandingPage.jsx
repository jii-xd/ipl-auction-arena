import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BarChart3, Gavel, ShieldCheck, Users, Zap } from 'lucide-react';
import { Brand } from '../components/Brand.jsx';

export function LandingPage() {
  return (
    <div className="min-h-screen flex flex-col justify-between px-5 sm:px-10 py-6 max-w-7xl mx-auto">
      <header className="flex items-center justify-between">
        <Brand />
        <div className="flex items-center gap-3">
          <Link
            to="/auth"
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500 hover:bg-slate-800/60 transition"
          >
            Sign in
          </Link>
          <Link
            to="/auth?mode=register"
            className="rounded-lg bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-300 transition inline-flex items-center gap-1.5"
          >
            Enter Arena <ArrowRight size={14} />
          </Link>
        </div>
      </header>

      <main className="py-12 lg:py-16 grid lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold tracking-wider text-emerald-300 uppercase">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            Multiplayer IPL Fantasy Auction Engine
          </div>
          <h1 className="font-display text-6xl sm:text-7xl lg:text-8xl font-extrabold leading-[0.88] tracking-tight text-white">
            BUILD YOUR <span className="text-emerald-400">CHAMPION XI.</span>
          </h1>
          <p className="max-w-xl text-base text-slate-300 leading-relaxed">
            Run full-scale IPL mock auctions with real-time synchronized bidding, 2025 retention slabs,
            atomic purse ledgers, player trading, single-round unsold recall, Playing XI submission,
            and structured 16-dimension squad evaluation.
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-2">
            <Link
              to="/auth"
              className="rounded-xl bg-emerald-400 px-6 py-3.5 text-sm font-bold text-slate-950 hover:bg-emerald-300 transition inline-flex items-center gap-2 shadow-lg shadow-emerald-500/20"
            >
              Launch Auction Room <ArrowRight size={16} />
            </Link>
            <Link
              to="/auth?mode=register"
              className="rounded-xl border border-slate-700 bg-slate-900/60 px-6 py-3.5 text-sm font-semibold text-slate-200 hover:border-slate-500 transition"
            >
              Create Account
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5 grid gap-3">
          <div className="rounded-2xl border border-slate-800 bg-[#0f172a]/90 p-5 shadow-2xl">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="uppercase tracking-widest font-semibold text-emerald-400">Live Block Preview</span>
              <span>LOT 003 · MARQUEE</span>
            </div>
            <div className="mt-4 flex items-center justify-between">
              <div>
                <h3 className="font-display text-3xl font-bold text-white">Jasprit Bumrah</h3>
                <p className="text-xs text-slate-400">India · Fast Bowler · Death Overs</p>
              </div>
              <div className="text-right">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">Current Bid</span>
                <p className="font-display text-3xl font-bold text-emerald-400">₹18.50 Cr</p>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3 text-xs">
              <span className="text-slate-300">Leading: <strong className="text-amber-300">Mumbai Indians</strong></span>
              <span className="rounded-full bg-amber-400/15 border border-amber-400/40 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
                GOLD HAMMER READY
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {[
              [Gavel, 'Atomic Bidding', 'Integer rupee increments & race-safe locks'],
              [ShieldCheck, '2025 Retentions', 'Fixed ₹18/14/11 Cr capped & ₹4 Cr uncapped'],
              [Users, '10 Franchises + Fans', 'Organizer, Owner & Spectator room roles'],
              [BarChart3, '16-Point Evaluation', 'Phase depth, balance & Playing XI review']
            ].map(([Icon, title, desc]) => (
              <div key={title} className="rounded-xl border border-slate-800 bg-[#0f172a]/70 p-4">
                <Icon size={18} className="text-emerald-400" />
                <h4 className="mt-2 font-display text-lg font-bold text-white">{title}</h4>
                <p className="mt-0.5 text-xs text-slate-400">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-800/80 pt-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
        <span>IPL Auction Arena · Local Full-Stack Platform</span>
        <span className="inline-flex items-center gap-1.5 text-slate-400">
          <Zap size={13} className="text-emerald-400" /> Real-time Socket.IO · MongoDB · Express · React
        </span>
      </footer>
    </div>
  );
}
