import React, { useState } from 'react';

const TEAM_LOGO_PATHS = {
  CSK: '/logos/CSK.png',
  MI: '/logos/MI.png',
  RCB: '/logos/RCB.png',
  KKR: '/logos/KKR.png',
  SRH: '/logos/SRH.png',
  RR: '/logos/RR.png',
  DC: '/logos/DC.png',
  PBKS: '/logos/PBKS.png',
  GT: '/logos/GT.png',
  LSG: '/logos/LSG.png'
};

export function TeamLogo({ franchise, size = 'md', className = '' }) {
  const [imgError, setImgError] = useState(false);
  const code = (franchise?.shortName || franchise?.name || 'TM').toUpperCase().slice(0, 4);

  const sizeMap = {
    xs: 'h-6 w-6 rounded-md',
    sm: 'h-8 w-8 rounded-lg',
    md: 'h-10 w-10 rounded-xl',
    lg: 'h-12 w-12 rounded-xl',
    xl: 'h-14 w-14 rounded-2xl'
  };
  const dimClass = sizeMap[size] || sizeMap.md;

  const explicitLogo =
    franchise?.logo &&
    (franchise.logo.startsWith('/logos/') ||
      franchise.logo.startsWith('http') ||
      franchise.logo.startsWith('data:'))
      ? franchise.logo
      : null;

  const src = explicitLogo || TEAM_LOGO_PATHS[code] || null;

  if (src && !imgError) {
    return (
      <span
        className={`inline-flex flex-shrink-0 items-center justify-center overflow-hidden border border-slate-700/80 bg-slate-900/90 p-0.5 ${dimClass} ${className}`}
        title={franchise?.name || code}
      >
        <img
          src={src}
          alt={franchise?.name || code}
          onError={() => setImgError(true)}
          className="h-full w-full object-contain"
        />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex flex-shrink-0 items-center justify-center font-display font-extrabold text-slate-950 ${dimClass} ${className}`}
      style={{ background: franchise?.color || '#38d399' }}
      title={franchise?.name || code}
    >
      <span className={size === 'xs' ? 'text-[9px]' : size === 'sm' ? 'text-[11px]' : 'text-xs'}>{code}</span>
    </span>
  );
}
