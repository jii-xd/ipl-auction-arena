import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, KeyRound, Save, UserCheck } from 'lucide-react';
import { Brand } from '../components/Brand.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { getErrorMessage } from '../services/api.js';
import { titleCase } from '../utils/format.js';

export function ProfileSettingsPage() {
  const { user, updateProfile, notify } = useAuth();
  const [form, setForm] = useState({
    name: user?.name || '',
    favoriteTeam: user?.favoriteTeam || '',
    bio: user?.bio || '',
    avatar: user?.avatar || '',
    currentPassword: '',
    newPassword: ''
  });
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        name: form.name,
        favoriteTeam: form.favoriteTeam,
        bio: form.bio,
        avatar: form.avatar
      };
      if (form.newPassword) {
        payload.currentPassword = form.currentPassword;
        payload.newPassword = form.newPassword;
      }
      await updateProfile(payload);
      setForm((prev) => ({ ...prev, currentPassword: '', newPassword: '' }));
      notify('Profile settings updated');
    } catch (err) {
      notify(getErrorMessage(err, 'Could not update profile'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen px-5 sm:px-8 py-6 max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <Brand to="/lobby" />
        <Link to="/lobby" className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white">
          <ArrowLeft size={14} /> Back to Lobby
        </Link>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-[#0f172a] p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">Account Settings</p>
            <h1 className="font-display text-3xl font-bold text-white">{user?.name}</h1>
            <p className="text-xs text-slate-400">{user?.email}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
            <UserCheck size={14} /> Role: {titleCase(user?.role)}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs text-slate-300">Display Name</span>
              <input
                required
                minLength={2}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs text-slate-300">Favorite Franchise</span>
              <input
                value={form.favoriteTeam}
                onChange={(e) => setForm({ ...form, favoriteTeam: e.target.value })}
                placeholder="e.g. Chennai Super Kings"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs text-slate-300">Avatar Image URL (optional)</span>
            <input
              value={form.avatar}
              onChange={(e) => setForm({ ...form, avatar: e.target.value })}
              placeholder="https://..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs text-slate-300">Bio / Auction Strategy Note</span>
            <textarea
              rows={3}
              value={form.bio}
              onChange={(e) => setForm({ ...form, bio: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </label>

          <div className="border-t border-slate-800 pt-5 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 inline-flex items-center gap-1.5">
              <KeyRound size={14} className="text-emerald-400" /> Change Password (Optional)
            </h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block space-y-1">
                <span className="text-xs text-slate-400">Current Password</span>
                <input
                  type="password"
                  value={form.currentPassword}
                  onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-400">New Password (min 8 chars)</span>
                <input
                  type="password"
                  minLength={8}
                  value={form.newPassword}
                  onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </label>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="rounded-xl bg-emerald-400 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-300 inline-flex items-center gap-2"
          >
            <Save size={15} /> {busy ? 'Saving…' : 'Save Changes'}
          </button>
        </form>
      </div>
    </div>
  );
}
