"use client";

import { useEffect, useRef, useState } from "react";
import { ButtonDots } from "@/components/loading-logo";
import { buildExport, exportName, saveZip, type ExportInput, type ExportProgress, type ExportScope } from "@/lib/export";

type Props = Omit<ExportInput, "scope"> & {
  /** Start straight away (from a Mark card), or let the person pick. */
  start: ExportScope | null;
  layerId: string;
  markId: string | null;
  onClose: () => void;
};

type State =
  | { step: "choose" }
  | { step: "working"; scope: ExportScope; progress: ExportProgress }
  | { step: "ready"; blob: Blob; fileName: string }
  | { step: "failed"; scope: ExportScope };

const mb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const marksText = (n: number) => (n === 1 ? "1 mark" : `${n} marks`);

/** Download as a ZIP: pick what, watch it pack, then save or share it. */
export function DownloadPanel({ start, layerId, markId, onClose, ...input }: Props) {
  const [state, setState] = useState<State>(() => (start ? { step: "working", scope: start, progress: { text: "Starting", done: 0, total: 1 } } : { step: "choose" }));
  const running = useRef(false);
  const layer = input.layers.find((l) => l.id === layerId);
  const mark = markId ? input.marks.find((m) => m.id === markId) : null;
  const layersWithMarks = input.layers.filter((l) => input.marks.some((m) => m.layer_id === l.id)).length;

  async function run(scope: ExportScope) {
    if (running.current) return;
    running.current = true;
    setState({ step: "working", scope, progress: { text: "Starting", done: 0, total: 1 } });
    try {
      const { blob, fileName } = await buildExport({ ...input, scope }, (progress) => setState({ step: "working", scope, progress }));
      setState({ step: "ready", blob, fileName });
    } catch {
      setState({ step: "failed", scope });
    } finally {
      running.current = false;
    }
  }

  // Started from a Mark card: go straight to packing.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (start) void run(start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !running.current && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const option = (scope: ExportScope, title: string, sub: string, disabled = false) => (
    <button
      key={title}
      type="button"
      disabled={disabled}
      onClick={() => run(scope)}
      className="flex min-h-[68px] w-full items-center gap-3.5 rounded-[20px] border-2 border-line bg-white px-4 py-2.5 text-left hover:border-indigo disabled:opacity-40"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-indigo-tint text-indigo-dark">
        <ZipIcon />
      </span>
      <span className="flex min-w-0 grow flex-col">
        <span className="truncate text-[17px] font-extrabold">{title}</span>
        <span className="truncate text-[14px] text-muted">{sub}</span>
      </span>
    </button>
  );

  return (
    <>
      <div className="fixed inset-0 z-40 bg-ink/40" aria-hidden="true" onClick={() => !running.current && onClose()} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Download"
        className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-[28px] bg-cream px-5 pt-3 pb-[max(env(safe-area-inset-bottom),24px)] shadow-[0_-12px_32px_rgba(26,25,23,0.18)] lg:inset-auto lg:top-1/2 lg:left-1/2 lg:w-[520px] lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-[28px] lg:px-7 lg:py-6"
      >
        <span className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-line lg:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <h2 className="text-[24px] font-extrabold tracking-[-0.5px]">Download</h2>
            <p className="text-[15px] leading-snug text-muted">One ZIP folder: the drawing with the marks, a card for each mark, the photos, the documents and a spreadsheet.</p>
          </div>
          {state.step !== "working" ? (
            <button type="button" aria-label="Close" onClick={onClose} className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-paper">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          ) : null}
        </div>

        {state.step === "choose" ? (
          <div className="mt-5 flex flex-col gap-2.5">
            {mark ? option({ kind: "mark", markId: mark.id }, `Just ${mark.name}`, `${layer?.name ?? ""} · the one you have open`) : null}
            {layer
              ? option(
                  { kind: "layer", layerId: layer.id },
                  `All ${layer.name}`,
                  `${marksText(input.marks.filter((m) => m.layer_id === layer.id).length)} on ${input.markup.reference}`,
                  !input.marks.some((m) => m.layer_id === layer.id),
                )
              : null}
            {option(
              { kind: "drawing" },
              "The whole drawing",
              `${marksText(input.marks.length)} · ${layersWithMarks === 1 ? "1 layer" : `${layersWithMarks} layers`}`,
              !input.marks.length,
            )}
          </div>
        ) : null}

        {state.step === "working" ? (
          <div className="mt-6 flex flex-col gap-3" aria-live="polite">
            <span className="truncate text-[17px] font-extrabold">{exportName({ ...input, scope: state.scope })}.zip</span>
            <div className="h-3 overflow-hidden rounded-full bg-line-soft">
              <div className="h-full rounded-full bg-indigo transition-[width] duration-300" style={{ width: `${Math.round((state.progress.done / Math.max(1, state.progress.total)) * 100)}%` }} />
            </div>
            <span className="flex items-center gap-2 text-[15px] text-muted">
              <ButtonDots onLight size={22} />
              {state.progress.text}
            </span>
            <p className="text-[14px] text-muted">Keep Konbase open until it is ready.</p>
          </div>
        ) : null}

        {state.step === "ready" ? (
          <div className="mt-6 flex flex-col gap-3">
            <div className="flex items-center gap-3 rounded-[20px] border-2 border-line bg-white px-4 py-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#E3F3EA] text-[#2E9D5B]">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-base font-extrabold">{state.fileName}</span>
                <span className="text-[14px] text-muted">Ready · {mb(state.blob.size)}</span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => saveZip(state.blob, state.fileName)}
              className="flex h-btn-lg w-full items-center justify-center gap-2.5 rounded-full bg-indigo text-lg font-bold text-white hover:bg-indigo-dark"
            >
              <SaveIcon /> Save or send
            </button>
            <p className="text-center text-[14px] text-muted">On a phone you can save it to Files, or send it by email or WhatsApp.</p>
          </div>
        ) : null}

        {state.step === "failed" ? (
          <div className="mt-6 flex flex-col gap-3">
            <p className="rounded-[18px] border-2 border-orange bg-orange-tint p-4 text-[15px]">
              Could not get everything. Check your signal and try again.
            </p>
            <button type="button" onClick={() => run(state.scope)} className="flex h-btn-lg w-full items-center justify-center rounded-full bg-indigo text-lg font-bold text-white hover:bg-indigo-dark">
              Try again
            </button>
          </div>
        ) : null}
      </div>
    </>
  );
}

function ZipIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M12 11v5M9.5 13.5 12 16l2.5-2.5" />
    </svg>
  );
}

export function DownloadIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
    </svg>
  );
}

function SaveIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
    </svg>
  );
}

