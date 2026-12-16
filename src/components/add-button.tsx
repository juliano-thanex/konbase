"use client";

/**
 * The main Add button, the same on every feature (agreed 16 Dec 2026): + and one word (+ Mark, + RFI),
 * indigo, floating at the bottom right of the work area on phones and desktop.
 * The caller places it (absolute over a drawing, fixed over a list).
 */
export function AddButton({ word, label, onClick, className = "" }: { word: string; label?: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`flex h-14 items-center justify-center gap-2 rounded-full bg-indigo pr-6 pl-5 text-[17px] font-bold text-white shadow-[0_6px_20px_rgba(75,79,214,0.4)] hover:bg-indigo-dark ${className}`}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
        <path d="M12 5v14M5 12h14" />
      </svg>
      {word}
    </button>
  );
}
