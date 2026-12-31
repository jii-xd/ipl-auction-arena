import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { Brand } from '../components/Brand.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { getErrorMessage } from '../services/api.js';

export function AuthPage() {
  const [searchParams] = useSearchParams();
  const initialMode = searchParams.get('mode') === 'register' ? 'register' : 'login';
  const [mode, setMode] = useState(initialMode);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'spectator' });
  const { login, register, notify } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(form.email, form.password);
      } else {
        await register(form);
      }
      navigate('/lobby');
    } catch (err) {
      notify(getErrorMessage(err, 'Authentication failed'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-md mb-4">
        <Link to="/" className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white">
          <ArrowLeft size={14} /> Back to home
        </Link>
      </div>

      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0f172a]/95 p-7 shadow-2xl">
        <Brand />
        <p className="mt-6 text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-400">
          {mode === 'login' ? 'Welcome Back' : 'Create Local Account'}
        </p>
        <h1 className="mt-1 font-display text-4xl font-bold text-white">
          {mode === 'login' ? 'Step into the arena.' : 'Choose your role.'}
        </h1>

        <div className="mt-5 flex border-b border-slate-800 gap-6">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`pb-2.5 text-xs font-semibold border-b-2 transition ${
              mode === 'login' ? 'border-emerald-400 text-emerald-400' : 'border-transparent text-slate-400'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`pb-2.5 text-xs font-semibold border-b-2 transition ${
              mode === 'register' ? 'border-emerald-400 text-emerald-400' : 'border-transparent text-slate-400'
            }`}
          >
            Register
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === 'register' && (
            <label className="block space-y-1.5">
              <span className="text-xs text-slate-300">Full Name</span>
              <input
                type="text"
                required
                minLength={2}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. MS Dhoni"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-400"
              />
            </label>
          )}

          <label className="block space-y-1.5">
            <span className="text-xs text-slate-300">Email Address</span>
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="organizer@arena.local"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-400"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs text-slate-300">Password</span>
            <input
              type="password"
              required
              minLength={mode === 'register' ? 8 : 1}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="••••••••"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-400"
            />
          </label>

          {mode === 'register' && (
            <label className="block space-y-1.5">
              <span className="text-xs text-slate-300">Account Role</span>
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-400"
              >
                <option value="spectator">Spectator (Watch live rooms & stats)</option>
                <option value="owner">Franchise Owner (Bid, retain, trade & submit XI)</option>
                <option value="organizer">Organizer / Auctioneer (Create & control rooms)</option>
              </select>
            </label>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-emerald-400 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-300 transition inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            {busy ? 'Authenticating…' : mode === 'login' ? 'Sign in' : 'Create account'}
            <ChevronRight size={16} />
          </button>
        </form>

        <div className="mt-5 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-[11px] text-slate-400 space-y-1">
          <div className="font-semibold text-slate-300">Local Seeded Accounts (Password: Arena2025!)</div>
          <div>Organizer: <code className="text-emerald-300">organizer@arena.local</code></div>
          <div>Owners: <code className="text-emerald-300">owner1@arena.local</code> – <code className="text-emerald-300">owner10@arena.local</code></div>
          <div>Spectator: <code className="text-emerald-300">spectator@arena.local</code></div>
        </div>
      </div>
    </div>
  );
}
