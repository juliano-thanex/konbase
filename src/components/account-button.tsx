"use client";

import { useEffect, useRef, useState } from "react";
import { RoundButton } from "@/components/ui";

/** Round account button (design/phone/02-projects.html) with a small menu: who you are, sign out. */
export function AccountButton({ email, up = false }: { email: string; up?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <RoundButton aria-label="Account" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
        </svg>
      </RoundButton>
      {open ? (
        <div className={`absolute z-20 w-[260px] ${up ? "bottom-[52px] left-0" : "top-[52px] right-0"} rounded-card border border-line-soft bg-cream p-4 shadow-[0_12px_32px_rgba(26,25,23,0.14)]`}>
          <p className="text-[13px] text-muted">Signed in as</p>
          <p className="mt-0.5 truncate text-[15px] font-semibold">{email}</p>
          <form action="/auth/sign-out" method="post" className="mt-4">
            <button type="submit" className="flex h-tap w-full items-center justify-center rounded-full border-2 border-line text-[15px] font-semibold hover:border-indigo">
              Sign out
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
