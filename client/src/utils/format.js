export const LAKH = 100_000;
export const CRORE = 10_000_000;

export function formatRupees(amount) {
  const n = Number(amount || 0);
  if (Math.abs(n) >= CRORE) {
    const cr = n / CRORE;
    return `₹${Number.isInteger(cr) ? cr : cr.toFixed(2)} Cr`;
  }
  if (Math.abs(n) >= LAKH) {
    const lk = n / LAKH;
    return `₹${Number.isInteger(lk) ? lk : lk.toFixed(1)} L`;
  }
  return `₹${n.toLocaleString('en-IN')}`;
}

export function nextIncrement(currentBid) {
  if (currentBid < 1 * CRORE) return 5 * LAKH;
  if (currentBid < 2 * CRORE) return 10 * LAKH;
  return 25 * LAKH;
}

export function nextNormalBid({ currentPrice, basePrice, hasLeader }) {
  if (!hasLeader) return basePrice;
  return currentPrice + nextIncrement(currentPrice);
}

export function titleCase(str) {
  return (str || '')
    .replaceAll('_', ' ')
    .replaceAll('-', ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function initials(name) {
  return (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export function formatTime(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}
