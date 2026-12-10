import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

/** Shared look for Konbase controls (docs/brand.md): pill buttons and inputs, big touch targets. */

export const btnPrimary =
  "flex h-btn-lg w-full items-center justify-center gap-2.5 rounded-full bg-indigo px-6 text-lg font-bold text-white no-underline transition-colors hover:bg-indigo-dark hover:text-white disabled:opacity-60";

export const btnSecondary =
  "flex h-[52px] w-full items-center justify-center gap-2.5 rounded-full border-2 border-line bg-cream px-6 text-base font-semibold text-ink no-underline transition-colors hover:border-indigo hover:text-ink disabled:opacity-60";

export const inputClass =
  "h-[58px] w-full rounded-full border-2 border-line bg-white px-5 text-[17px] text-ink outline-none placeholder:text-[#9a958b] focus:border-indigo";

export function Logo({ size = 44, label = "Konbase" }: { size?: number; label?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={label}>
      <rect width="64" height="64" rx="18" fill="#4B4FD6" />
      <circle cx="32" cy="23" r="8.5" fill="#F08A3E" />
      <circle cx="22" cy="41" r="8.5" fill="#FFFDF8" />
      <circle cx="42" cy="41" r="8.5" fill="#FFFDF8" />
    </svg>
  );
}

export function ArrowRight() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

export function PlusIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function ChevronRight() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#5E5A52" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

const roundIcon =
  "flex size-tap shrink-0 items-center justify-center rounded-full border-2 border-line bg-cream text-ink hover:border-indigo hover:text-ink";

export function BackLink({ href, label = "Back" }: { href: string; label?: string }) {
  return (
    <Link href={href} aria-label={label} className={roundIcon}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m15 6-6 6 6 6" />
      </svg>
    </Link>
  );
}

export function RoundButton({ children, className = "", ...props }: ComponentProps<"button"> & { children: ReactNode }) {
  return (
    <button type="button" className={`${roundIcon} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mt-3 rounded-card border border-orange bg-orange-tint px-4 py-3 text-[15px] leading-snug text-orange-dark">
      {children}
    </p>
  );
}

export function CloseLink({ href, label = "Close" }: { href: string; label?: string }) {
  return (
    <Link href={href} aria-label={label} className={roundIcon}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
        <path d="M6 6l12 12M18 6 6 18" />
      </svg>
    </Link>
  );
}

/** Pill chip used for references and layers. `on` = selected (indigo). */
export const chipClass = (on = false) =>
  `h-12 rounded-full border-2 px-[18px] text-base font-bold transition-colors ${
    on ? "border-indigo bg-indigo text-white" : "border-line bg-cream text-ink hover:border-indigo"
  }`;
