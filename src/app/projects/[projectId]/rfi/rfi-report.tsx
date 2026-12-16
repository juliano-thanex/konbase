"use client";

import { useEffect, useRef, useState } from "react";
import { LoadingLogo } from "@/components/loading-logo";
import { saveFile } from "@/lib/export";
import { canvasToBlob, openPdf, renderPageToCanvas } from "@/lib/pdf";
import {
  DEPTH_LABEL,
  buildReport,
  loadReportData,
  loadThumbs,
  reportFileName,
  reportText,
  type ReportData,
  type ReportDepth,
  type ReportScope,
} from "@/lib/rfi-report";
import type { RfiRow, RfiView } from "@/lib/rfi";
import { Icon, btnPrimary, btnRound, btnSecondary } from "./rfi-ui";

const ICON = {
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  x: "M6 6l12 12M18 6 6 18",
};

function Switch<T extends string>({ label, value, set, items }: { label: string; value: T; set: (v: T) => void; items: [T, string][] }) {
  return (
    <div role="group" aria-label={label} className="grid auto-cols-fr grid-flow-col rounded-full bg-[#ECE7DC] p-1">
      {items.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          onClick={() => set(v)}
          className={`h-11 rounded-full px-2 text-[15px] font-bold ${v === value ? "bg-white text-ink shadow-[0_1px_4px_rgba(26,25,23,0.14)]" : "text-muted hover:text-ink"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/**
 * Report: choose which RFIs and how much of each trail, look at the preview, then Download (PDF) or Copy (text for an email).
 * It starts on the view already open; Closed starts on All.
 */
export function RfiReport({
  company,
  project,
  rfis,
  people,
  today,
  start,
  onClose,
}: {
  company: string;
  project: string;
  rfis: RfiRow[];
  people: Record<string, string>;
  today: string;
  start: RfiView;
  onClose: () => void;
}) {
  const [scope, setScope] = useState<ReportScope>(start === "closed" ? "all" : start);
  const [depth, setDepth] = useState<ReportDepth>("latest");
  const [data, setData] = useState<ReportData | null>(null);
  const [made, setMade] = useState<{ key: string; bytes: Uint8Array; pages: string[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const thumbs = useRef(new Map<string, Uint8Array | null>());
  const key = `${scope}/${depth}`;
  const ready = made?.key === key ? made : null;

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  // Every update on the project, once.
  useEffect(() => {
    let live = true;
    loadReportData(rfis.map((r) => r.id), people)
      .then((d) => live && setData(d))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [rfis, people]);

  // The PDF and its preview, made again when the choices change.
  useEffect(() => {
    if (!data) return;
    let live = true;
    const urls: string[] = [];
    (async () => {
      setFailed(false);
      const input = { company, project, rfis, data, scope, depth, today };
      await loadThumbs(input, thumbs.current);
      const bytes = await buildReport({ ...input, thumbs: thumbs.current });
      const pdf = await openPdf(bytes);
      const pages: string[] = [];
      for (let n = 1; n <= pdf.numPages && live; n++) {
        const canvas = await renderPageToCanvas(await pdf.getPage(n), 1754);
        const url = URL.createObjectURL(await canvasToBlob(canvas, "image/jpeg", 0.86));
        urls.push(url);
        pages.push(url);
      }
      void pdf.cleanup();
      if (live) setMade({ key: `${scope}/${depth}`, bytes, pages });
    })().catch((e) => {
      console.error("Konbase report failed", e);
      if (live) setFailed(true);
    });
    return () => {
      live = false;
      // Keep the pages on screen until the next preview is ready; free them after.
      setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 30_000);
    };
  }, [data, scope, depth, company, project, rfis, today]);

  async function download() {
    if (!ready) return;
    await saveFile(new Blob([ready.bytes.slice()], { type: "application/pdf" }), reportFileName(project, scope, today), "application/pdf");
  }

  async function copy() {
    if (!data) return;
    const text = reportText({ company, project, rfis, data, scope, depth, today });
    try {
      await navigator.clipboard.writeText(text);
      setNote("Copied");
    } catch {
      setNote("Could not copy");
    }
    setTimeout(() => setNote(null), 2500);
  }

  return (
    <>
      <div className="fixed inset-0 z-40 bg-ink/40" aria-hidden="true" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Report"
        className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-cream lg:inset-auto lg:top-[calc(50%+36px)] lg:left-1/2 lg:h-[calc(100dvh-72px-48px)] lg:max-h-[940px] lg:w-[min(1080px,calc(100vw-48px))] lg:-translate-x-1/2 lg:-translate-y-1/2 lg:flex-row lg:rounded-[28px] lg:shadow-[0_24px_64px_rgba(26,25,23,0.28)]"
      >
        <div className="contents lg:flex lg:w-[320px] lg:shrink-0 lg:flex-col lg:gap-3 lg:p-6">
          <div className="flex items-center justify-between px-5 pt-[max(env(safe-area-inset-top),14px)] lg:p-0 lg:pb-2">
            <h2 className="text-[24px] font-extrabold tracking-[-0.5px]">Report</h2>
            <button type="button" aria-label="Back to the list" onClick={onClose} className={btnRound}>
              <Icon d={ICON.x} />
            </button>
          </div>
          <div className="flex flex-col gap-2.5 px-5 pt-3 pb-4 lg:p-0">
            <Switch label="Which RFIs" value={scope} set={setScope} items={[["all", "All"], ["open", "Open"], ["overdue", "Overdue"]]} />
            <Switch label="Updates" value={depth} set={setDepth} items={[["latest", DEPTH_LABEL.latest], ["full", DEPTH_LABEL.full]]} />
          </div>
          <div className="order-last grid grid-cols-2 gap-2.5 border-t border-line-soft px-5 pt-3 pb-[max(env(safe-area-inset-bottom),16px)] lg:order-none lg:mt-auto lg:grid-cols-1 lg:border-0 lg:p-0">
            <button type="button" disabled={!ready} onClick={download} className={`${btnPrimary} h-btn text-base`}>
              <Icon d={ICON.download} /> Download
            </button>
            <button type="button" disabled={!data} onClick={copy} className={`${btnSecondary} h-btn text-base`}>
              <Icon d={ICON.copy} /> {note ?? "Copy"}
            </button>
          </div>
        </div>
        <div className="min-h-0 grow overflow-auto bg-[#E3DED2] p-4 lg:p-6">
          {failed ? (
            <p className="p-10 text-center font-bold">Could not make the report. Check your signal and try again.</p>
          ) : (made?.pages ?? null) ? (
            <div className={`relative mx-auto flex max-w-[660px] flex-col gap-4 ${zoom ? "max-lg:w-[220%] max-lg:max-w-none" : ""} ${ready ? "" : "opacity-60"}`}>
              {made!.pages.map((src, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={src}
                  src={src}
                  alt={`Page ${i + 1} of ${made!.pages.length}`}
                  onClick={() => setZoom((z) => !z)}
                  className="w-full rounded-md bg-white shadow-[0_2px_14px_rgba(26,25,23,0.16)]"
                />
              ))}
            </div>
          ) : (
            <div className="flex min-h-[300px] items-center justify-center">
              <LoadingLogo size={56} label="Making the report" />
            </div>
          )}
        </div>
      </div>
    </>
  );
}
