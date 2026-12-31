import React from 'react';
import { X } from 'lucide-react';

export function ConfirmModal({ open, title, eyebrow, children, confirmLabel = 'Confirm', confirmTone = 'primary', busy = false, onConfirm, onClose }) {
  if (!open) return null;

  const btnClass =
    confirmTone === 'danger'
      ? 'bg-red-600 hover:bg-red-500 text-white'
      : confirmTone === 'gold'
        ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
        : 'bg-emerald-400 hover:bg-emerald-300 text-slate-950';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md rounded-2xl border border-slate-700/80 bg-[#0f172a] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X size={18} />
        </button>
        {eyebrow && <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-400">{eyebrow}</p>}
        <h3 className="mt-1 font-display text-2xl font-bold text-white">{title}</h3>
        <div className="mt-3 text-sm text-slate-300">{children}</div>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`rounded-lg px-4 py-2 text-xs font-bold transition disabled:opacity-40 ${btnClass}`}
          >
            {busy ? 'Processing…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
