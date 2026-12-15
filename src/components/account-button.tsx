"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { RoundButton } from "@/components/ui";

/** Round account button (design/phone/02-projects.html) with a small menu: who you are, sign out. */
export function AccountButton({ email, name = null, up = false, team = false }: { email: string; name?: string | null; up?: boolean; team?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close, true);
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
        <div className={`absolute z-20 w-[280px] ${up ? "bottom-[52px] left-0" : "top-[52px] right-0"} rounded-card border border-line-soft bg-cream p-4 shadow-[0_12px_32px_rgba(26,25,23,0.14)]`}>
          <p className="text-[13px] text-muted">Signed in as</p>
          {name ? <p className="mt-0.5 truncate text-[17px] font-extrabold">{name}</p> : null}
          <p className={`truncate ${name ? "text-[14px] text-muted" : "mt-0.5 text-[15px] font-semibold"}`}>{email}</p>
          {team ? (
            <Link
              href="/team"
              onClick={() => setOpen(false)}
              className="mt-4 flex h-[52px] items-center gap-2.5 rounded-full border-2 border-line bg-white px-4 text-ink no-underline hover:border-indigo hover:text-ink"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-indigo">
                <circle cx="9" cy="8" r="3.5" />
                <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
                <path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5" />
              </svg>
              <span className="grow truncate text-[15px]">
                <b className="font-bold">Manage your team</b>
              </span>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-muted">
                <path d="m9 6 6 6-6 6" />
              </svg>
            </Link>
          ) : null}
          <form action="/auth/sign-out" method="post" className="mt-3">
            <button type="submit" className="flex h-[52px] w-full items-center justify-center rounded-full border-2 border-line text-[15px] font-semibold hover:border-indigo">
              Sign out
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
