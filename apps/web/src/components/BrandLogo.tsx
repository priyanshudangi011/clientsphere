import React from 'react';

export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <svg
        width="32"
        height="32"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient id="cs-grad" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4F46E5" />
            <stop offset="100%" stopColor="#0EA5E9" />
          </linearGradient>
        </defs>
        <rect width="36" height="36" rx="10" fill="url(#cs-grad)" />
        <circle cx="18" cy="18" r="9.5" stroke="white" strokeOpacity="0.9" strokeWidth="2" />
        <ellipse cx="18" cy="18" rx="4.5" ry="9.5" stroke="white" strokeOpacity="0.75" strokeWidth="1.6" />
        <path d="M9 18H27" stroke="white" strokeOpacity="0.85" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="25.5" cy="11.5" r="2.2" fill="#34D399" />
      </svg>
      {!compact && (
        <div className="leading-tight">
          <div className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
            Client<span className="text-indigo-600 dark:text-indigo-400">Sphere</span>
          </div>
          <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Revenue &amp; AI CRM
          </div>
        </div>
      )}
    </div>
  );
}
