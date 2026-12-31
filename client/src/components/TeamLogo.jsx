import React from 'react';

const CREST_THEMES = {
  CSK: { bg1: '#facc15', bg2: '#ca8a04', ring: '#fef08a', fg: '#1e1b0a', motif: 'crown' },
  MI: { bg1: '#3b82f6', bg2: '#1d4ed8', ring: '#93c5fd', fg: '#ffffff', motif: 'chakra' },
  RCB: { bg1: '#ef4444', bg2: '#991b1b', ring: '#fde047', fg: '#fef08a', motif: 'lion' },
  KKR: { bg1: '#9333ea', bg2: '#581c87', ring: '#facc15', fg: '#fef08a', motif: 'knight' },
  SRH: { bg1: '#f97316', bg2: '#c2410c', ring: '#fed7aa', fg: '#ffffff', motif: 'sun' },
  RR: { bg1: '#ec4899', bg2: '#9d174d', ring: '#fbcfe8', fg: '#ffffff', motif: 'tiara' },
  DC: { bg1: '#06b6d4', bg2: '#1d4ed8', ring: '#f87171', fg: '#ffffff', motif: 'tiger' },
  PBKS: { bg1: '#e11d48', bg2: '#881337', ring: '#fde047', fg: '#ffffff', motif: 'shield' },
  GT: { bg1: '#0ea5e9', bg2: '#0f172a', ring: '#fbbf24', fg: '#f8fafc', motif: 'bolt' },
  LSG: { bg1: '#22c55e', bg2: '#15803d', ring: '#fb923c', fg: '#ffffff', motif: 'wings' }
};

function renderMotif(motif, color) {
  switch (motif) {
    case 'crown':
    case 'tiara':
      return (
        <path
          d="M11 21L14 13L20 17L26 13L29 21H11ZM12 23H28V25H12V23Z"
          fill={color}
          opacity="0.92"
        />
      );
    case 'chakra':
      return (
        <g stroke={color} strokeWidth="1.8" fill="none" opacity="0.92">
          <circle cx="20" cy="18" r="6" />
          <circle cx="20" cy="18" r="2" fill={color} />
          <path d="M20 10V26M12 18H28M14.3 12.3L25.7 23.7M25.7 12.3L14.3 23.7" />
        </g>
      );
    case 'sun':
      return (
        <g fill={color} opacity="0.92">
          <circle cx="20" cy="19" r="5" />
          <path d="M20 10L21.5 13H18.5L20 10ZM28 15L25.5 17.5L24 15L28 15ZM12 15L16 15L14.5 17.5L12 15ZM26 24L23.5 22L25 20.5L26 24ZM14 24L15 20.5L16.5 22L14 24Z" />
        </g>
      );
    case 'bolt':
      return (
        <path
          d="M21.5 10L13 20H19L18 27L27 17H21L21.5 10Z"
          fill={color}
          opacity="0.95"
        />
      );
    case 'wings':
      return (
        <path
          d="M10 15C13 15 16 17 18 20H12C10.5 18 10 16.5 10 15ZM30 15C27 15 24 17 22 20H28C29.5 18 30 16.5 30 15ZM20 12L22 24H18L20 12Z"
          fill={color}
          opacity="0.92"
        />
      );
    case 'knight':
      return (
        <path
          d="M15 13C15 11 18 10 21 10C24 10 26 12 26 15L23 17L25 23H15L17 18L14 16L15 13Z"
          fill={color}
          opacity="0.92"
        />
      );
    case 'tiger':
    case 'lion':
      return (
        <path
          d="M14 14L17 12L20 14L23 12L26 14L25 21L20 25L15 21L14 14ZM17.5 18A1 1 0 1 0 17.5 18.1M22.5 18A1 1 0 1 0 22.5 18.1"
          fill={color}
          opacity="0.92"
        />
      );
    default:
      return (
        <path
          d="M20 11L26 14V19C26 22.5 23.4 25.4 20 26.5C16.6 25.4 14 22.5 14 19V14L20 11Z"
          fill={color}
          opacity="0.88"
        />
      );
  }
}

export function TeamLogo({ franchise, size = 'md', className = '' }) {
  const code = (franchise?.shortName || franchise?.name || 'TM').toUpperCase().slice(0, 4);
  const theme = CREST_THEMES[code] || {
    bg1: franchise?.color || '#34d399',
    bg2: '#0f172a',
    ring: '#cbd5e1',
    fg: '#ffffff',
    motif: 'shield'
  };

  const sizeMap = {
    xs: 'h-6 w-6',
    sm: 'h-8 w-8',
    md: 'h-10 w-10',
    lg: 'h-12 w-12',
    xl: 'h-14 w-14'
  };
  const dimClass = sizeMap[size] || sizeMap.md;

  if (franchise?.logo && (franchise.logo.startsWith('http') || franchise.logo.startsWith('data:'))) {
    return (
      <span
        className={`inline-flex flex-shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-700 bg-slate-900 ${dimClass} ${className}`}
      >
        <img src={franchise.logo} alt={franchise.name || code} className="h-full w-full object-cover" />
      </span>
    );
  }

  const gradId = `crest-${code}-${Math.abs((franchise?._id || code).toString().split('').reduce((a, c) => a + c.charCodeAt(0), 0))}`;

  return (
    <span
      className={`inline-flex flex-shrink-0 items-center justify-center ${dimClass} ${className}`}
      title={franchise?.name || code}
    >
      <svg viewBox="0 0 40 42" className="h-full w-full drop-shadow-md">
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={theme.bg1} />
            <stop offset="100%" stopColor={theme.bg2} />
          </linearGradient>
        </defs>
        <path
          d="M20 2L35 7.5V20.5C35 30 28.5 36.8 20 40C11.5 36.8 5 30 5 20.5V7.5L20 2Z"
          fill={`url(#${gradId})`}
          stroke={theme.ring}
          strokeWidth="1.8"
        />
        {renderMotif(theme.motif, theme.fg)}
        <rect x="7.5" y="25.5" width="25" height="9.5" rx="3" fill="#090e1a" fillOpacity="0.82" />
        <text
          x="20"
          y="32.4"
          textAnchor="middle"
          fill="#ffffff"
          fontSize={code.length > 3 ? '6.6' : '7.4'}
          fontWeight="800"
          fontFamily="Barlow Condensed, Inter, sans-serif"
          letterSpacing="0.5"
        >
          {code}
        </text>
      </svg>
    </span>
  );
}
