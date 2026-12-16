"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** icon: a stroke path. swatch: a colour class for a round dot instead (status menus). checked: shows a tick. */
export type DotsItem = { label: string; icon?: string; swatch?: string; checked?: boolean; onClick: () => void };

/**
 * A dots button that opens a small floating card with a list of actions.
 * Click anywhere else, scroll, or press Escape to close it. Picking an action closes it too.
 * `trigger` swaps the dots for another button (for example a + that offers Upload or Paste).
 */
export function DotsMenu({
  label,
  items,
  big,
  trigger,
  align = "right",
}: {
  label: string;
  items: DotsItem[];
  big?: boolean;
  trigger?: { className: string; content: ReactNode };
  /** Which edge of the button the card lines up with. Left for buttons near the left edge, like a status pill. */
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right?: number; left?: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);

  // Sit under the button, or above it when there is no room below.
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const h = card.current?.offsetHeight ?? items.length * 48 + 12;
    const below = r.bottom + 6 + h < window.innerHeight - 8;
    const top = below ? r.bottom + 6 : Math.max(8, r.top - 6 - h);
    if (align === "left") {
      const w = card.current?.offsetWidth ?? 200;
      setPos({ top, left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) });
    } else setPos({ top, right: Math.max(8, window.innerWidth - r.right) });
  }, [open, items.length, align]);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      const t = e.target as Node;
      if (card.current?.contains(t) || btn.current?.contains(t)) return;
      setOpen(false);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const scroll = (e: Event) => { if (!card.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", () => setOpen(false), { once: true });
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", scroll, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => { setPos(null); setOpen((o) => !o); }}
        className={trigger ? trigger.className : `flex shrink-0 items-center justify-center rounded-full ${big ? "size-12 border-2 border-line bg-white text-ink" : "size-11 text-muted hover:bg-paper hover:text-ink"} ${open ? "bg-paper text-ink" : ""}`}
      >
        {trigger ? trigger.content : (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="12" r="2" />
            <circle cx="12" cy="12" r="2" />
            <circle cx="19" cy="12" r="2" />
          </svg>
        )}
      </button>
      {open ? (
        <div
          ref={card}
          role="menu"
          aria-label={label}
          className="fixed z-50 flex min-w-[190px] flex-col rounded-[18px] border border-line-soft bg-white p-1.5 shadow-[0_10px_34px_rgba(26,25,23,0.18)]"
          style={pos ? pos : { visibility: "hidden", top: 0, right: 0 }}
        >
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role={it.checked === undefined ? "menuitem" : "menuitemradio"}
              aria-checked={it.checked}
              onClick={() => { setOpen(false); it.onClick(); }}
              className="flex h-12 items-center gap-3 rounded-xl px-3 text-left text-[15px] font-bold text-ink hover:bg-paper"
            >
              {it.swatch ? (
                <span aria-hidden="true" className={`size-3.5 shrink-0 rounded-full ${it.swatch}`} />
              ) : it.icon ? (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-indigo">
                  <path d={it.icon} />
                </svg>
              ) : null}
              <span className="grow">{it.label}</span>
              {it.checked ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-label="Current" className="shrink-0 text-indigo">
                  <path d="M5 12l5 5L20 7" />
                </svg>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

export const ICONS = {
  folder: "M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5zM12 11v6M9 14h6",
  move: "M5 12h14M13 6l6 6-6 6",
  manage: "M4 6h16M4 12h16M4 18h10",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  upload: "M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3",
  paste: "M8 4H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-1M9 3h6v3H9zM9 12h6M9 16h4",
};
