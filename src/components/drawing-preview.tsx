"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { DrawingView } from "@/app/projects/[projectId]/markups/[markupId]/drawing-view";
import { LoadingLogo } from "@/components/loading-logo";
import type { TreeDrawing } from "@/lib/tree";

type Sheet = { pdf: string; page: number; w: number; h: number; preview: string | null };

/**
 * A quick look at a drawing from Manage, in its own window on top: pan and zoom the sheet,
 * then close to carry on managing. Open goes to the drawing itself.
 */
export function DrawingPreview({ projectId, drawing, title, where, onClose }: { projectId: string; drawing: TreeDrawing; title: string; where: string; onClose: () => void }) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let gone = false;
    (async () => {
      const supabase = createClient();
      const { data } = await supabase.from("markups").select("pdf_path, page_number, page_width, page_height, preview_path").eq("id", drawing.id).single();
      if (gone) return;
      if (!data) return setFailed(true);
      const signed = data.preview_path ? await supabase.storage.from("drawings").createSignedUrl(data.preview_path, 60 * 60) : null;
      if (gone) return;
      setSheet({ pdf: data.pdf_path, page: data.page_number, w: data.page_width, h: data.page_height, preview: signed?.data?.signedUrl ?? null });
    })();
    return () => { gone = true; };
  }, [drawing.id]);

  // Escape closes only the preview, not Manage under it.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);

  const first = drawing.layers[0];
  return (
    <>
      <div className="fixed inset-0 z-[60] bg-ink/50" aria-hidden="true" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={`Preview of ${title}`} className="fixed inset-0 z-[70] flex flex-col overflow-hidden bg-cream lg:inset-8 lg:rounded-[28px] lg:shadow-[0_20px_60px_rgba(26,25,23,0.3)]">
        <div className="flex items-center gap-3 border-b border-line-soft px-4 pt-[max(env(safe-area-inset-top),12px)] pb-3 lg:px-6 lg:pt-4">
          <div className="flex min-w-0 grow flex-col">
            <span className="text-[11px] font-extrabold tracking-[0.6px] text-muted uppercase">Preview</span>
            <span className="truncate text-[19px] font-extrabold tracking-[-0.3px]">{title}</span>
            <span className="truncate text-[13px] font-semibold text-muted">
              {where}
              {drawing.layers.length ? ` · ${drawing.layers.map((l) => l.name).join(", ")}` : ""}
            </span>
          </div>
          {first ? (
            <Link href={`/projects/${projectId}/markups/${drawing.id}?layer=${first.id}`} className="hidden h-11 shrink-0 items-center rounded-full border-2 border-line bg-white px-4 text-[15px] font-bold text-ink no-underline hover:border-indigo hover:text-ink sm:flex">
              Open
            </Link>
          ) : null}
          <button type="button" aria-label="Close the preview" onClick={onClose} className="flex size-11 shrink-0 items-center justify-center rounded-full border-2 border-line bg-white hover:border-indigo">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <div className="relative min-h-0 grow bg-[#ECE8DF]">
          {sheet ? (
            <DrawingView pdfPath={sheet.pdf} pageNumber={sheet.page} pageW={sheet.w} pageH={sheet.h} previewUrl={sheet.preview} marks={[]} mode="view" desktopControls />
          ) : failed ? (
            <p className="p-6 text-[15px] text-muted">Could not open this drawing. Check your signal and try again.</p>
          ) : (
            <div className="flex h-full items-center justify-center"><LoadingLogo size={64} label="Loading the drawing" /></div>
          )}
        </div>
      </div>
    </>
  );
}
