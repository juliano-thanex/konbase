/** The Konbase logo with the three dots rotating (docs/brand.md). */
export function LoadingLogo({ size = 104, label = "Loading" }: { size?: number; label?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={label}>
      <rect width="64" height="64" rx="18" fill="#4B4FD6" />
      <g className="kb-dots">
        <circle cx="32" cy="23" r="8.5" fill="#F08A3E" />
        <circle cx="22" cy="41" r="8.5" fill="#FFFDF8" />
        <circle cx="42" cy="41" r="8.5" fill="#FFFDF8" />
      </g>
    </svg>
  );
}

/** Small version for inside buttons. `onLight` swaps the cream dots to indigo. */
export function ButtonDots({ size = 26, onLight = false }: { size?: number; onLight?: boolean }) {
  const base = onLight ? "#4B4FD6" : "#FFFDF8";
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <g className="kb-dots">
        <circle cx="32" cy="23" r="9.5" fill="#F08A3E" />
        <circle cx="22" cy="41" r="9.5" fill={base} />
        <circle cx="42" cy="41" r="9.5" fill={base} />
      </g>
    </svg>
  );
}
