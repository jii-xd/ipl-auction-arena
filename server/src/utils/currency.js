import { CRORE, LAKH } from '../config/constants.js';

/**
 * Compute the mandatory minimum increment given the current highest bid (integer rupees).
 * Boundary rules:
 * - Current bid < ₹1 Cr (10,000,000): +₹5 Lakh (500,000)
 * - Current bid >= ₹1 Cr and < ₹2 Cr (20,000,000): +₹10 Lakh (1,000,000)
 * - Current bid >= ₹2 Cr: +₹25 Lakh (2,500,000)
 */
export function nextIncrement(currentBid) {
  if (!Number.isInteger(currentBid) || currentBid < 0) {
    throw new Error('Bid amount must be a non-negative integer in rupees');
  }
  if (currentBid < 1 * CRORE) return 5 * LAKH;
  if (currentBid < 2 * CRORE) return 10 * LAKH;
  return 25 * LAKH;
}

export function nextNormalBid({ currentPrice, basePrice, hasLeader }) {
  if (!hasLeader) return basePrice;
  return currentPrice + nextIncrement(currentPrice);
}

export function formatRupees(amount) {
  const n = Number(amount || 0);
  if (Math.abs(n) >= CRORE) {
    const crores = n / CRORE;
    return `₹${Number.isInteger(crores) ? crores : crores.toFixed(2)} Cr`;
  }
  if (Math.abs(n) >= LAKH) {
    const lakhs = n / LAKH;
    return `₹${Number.isInteger(lakhs) ? lakhs : lakhs.toFixed(1)} L`;
  }
  return `₹${n.toLocaleString('en-IN')}`;
}

export function parseCurrencyToRupees(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    return Math.round(value);
  }
  if (typeof value !== 'string') return null;
  const raw = value.trim().toLowerCase().replace(/[,₹\s]/g, '');
  if (!raw) return null;
  if (raw.endsWith('cr')) {
    const num = Number(raw.slice(0, -2));
    return Number.isFinite(num) && num >= 0 ? Math.round(num * CRORE) : null;
  }
  if (raw.endsWith('lakh') || raw.endsWith('lakhs') || raw.endsWith('l')) {
    const num = Number(raw.replace(/lakhs?$|l$/, ''));
    return Number.isFinite(num) && num >= 0 ? Math.round(num * LAKH) : null;
  }
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : null;
}
