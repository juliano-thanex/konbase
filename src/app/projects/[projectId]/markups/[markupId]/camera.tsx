"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** A photo taken in the camera, with the note typed for it. The caller owns `url` (revoke it when done). */
export type Shot = { key: string; file: File; url: string; note: string };

/**
 * Konbase camera (16 Dec 2026): stays open until Done, so several photos are taken in one go.
 * The reference being photographed sits at the top, the count top right, thumbnails along the bottom.
 * Each photo can carry a note, which is stamped on it. The note clears after each photo unless
 * "Keep for the next photos" is on. If the live camera cannot open, the phone's own camera is used instead.
 */
export function Camera({ title, subtitle, onDone, onClose }: { title: string; subtitle: string; onDone: (shots: Shot[]) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const nativeInput = useRef<HTMLInputElement>(null);
  const [live, setLive] = useState<"starting" | "on" | "off">("starting");
  const [shots, setShots] = useState<Shot[]>([]);
  const [note, setNote] = useState("");
  const [keep, setKeep] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [flash, setFlash] = useState(false);
  const [busy, setBusy] = useState(false);
  const [look, setLook] = useState<Shot | null>(null);
  const [leaving, setLeaving] = useState(false);
  const shotsRef = useRef(shots);
  useEffect(() => {
    shotsRef.current = shots;
  }, [shots]);

  // Open the back camera at the best size it offers.
  useEffect(() => {
    let stopped = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera");
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        });
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        if (video.current) {
          video.current.srcObject = s;
          await video.current.play().catch(() => {});
        }
        setLive("on");
      } catch {
        if (!stopped) setLive("off");
      }
    })();
    return () => {
      stopped = true;
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
  }, []);

  const add = useCallback(
    (file: File) => {
      const shot: Shot = { key: crypto.randomUUID(), file, url: URL.createObjectURL(file), note: note.trim() };
      setShots((s) => [...s, shot]);
      if (!keep) setNote("");
    },
    [note, keep],
  );

  async function take() {
    const v = video.current;
    if (live !== "on" || !v || !v.videoWidth || busy) return;
    setBusy(true);
    setFlash(true);
    setTimeout(() => setFlash(false), 120);
    navigator.vibrate?.(12);
    try {
      const c = document.createElement("canvas");
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.92));
      if (blob) add(new File([blob], `photo-${Date.now()}.jpg`, { type: "image/jpeg", lastModified: Date.now() }));
    } finally {
      setBusy(false);
    }
  }

  function done() {
    onDone(shotsRef.current);
  }
  function discard() {
    shotsRef.current.forEach((s) => URL.revokeObjectURL(s.url));
    onClose();
  }
  function remove(s: Shot) {
    URL.revokeObjectURL(s.url);
    setShots((list) => list.filter((x) => x.key !== s.key));
    setLook(null);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || noteOpen || look) return;
      e.stopPropagation();
      if (shotsRef.current.length) setLeaving(true);
      else onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [noteOpen, look, onClose]);

  const n = shots.length;
  const lastShot = shots[n - 1];
  const tagged = note.trim().length > 0;
  const round = "flex items-center justify-center rounded-full bg-white/15 text-white backdrop-blur";

  return (
    <div role="dialog" aria-modal="true" aria-label={`Camera for ${title}`} className="fixed inset-0 z-[70] flex flex-col bg-black text-white short:flex-row">
      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        <video ref={video} playsInline muted autoPlay className={`absolute inset-0 size-full object-cover ${live === "on" ? "" : "hidden"}`} />
        {flash ? <div className="absolute inset-0 bg-white/80" /> : null}

        {live === "starting" ? <p className="absolute inset-0 flex items-center justify-center text-[15px] text-white/70">Opening the camera</p> : null}
        {live === "off" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center">
            <p className="text-lg font-extrabold">The camera did not open here</p>
            <p className="text-[15px] text-white/70">Use the phone&apos;s camera instead. Your notes still go on each photo. To use this camera next time, allow the camera for Konbase in your phone&apos;s settings.</p>
            <button type="button" onClick={() => nativeInput.current?.click()} className="mt-2 h-14 rounded-full bg-indigo px-6 text-base font-extrabold">
              {n ? "Take another" : "Open the phone camera"}
            </button>
          </div>
        ) : null}
        <input
          ref={nativeInput}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) add(f);
            e.target.value = "";
          }}
        />

        {/* Top: close, what is being photographed, how many so far. */}
        <div className="absolute inset-x-0 top-0 flex items-start gap-2 bg-gradient-to-b from-black/60 to-transparent px-3 pt-[max(env(safe-area-inset-top),10px)] pb-6">
          <button type="button" aria-label="Close the camera" onClick={() => (n ? setLeaving(true) : onClose())} className={`${round} size-11 shrink-0`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
          <div className="flex min-w-0 grow flex-col items-center pt-0.5 text-center">
            <span className="max-w-full truncate text-[17px] font-extrabold">{title}</span>
            <span className="max-w-full truncate text-[13px] text-white/75">{subtitle}</span>
          </div>
          <span aria-live="polite" aria-label={`${n} ${n === 1 ? "photo" : "photos"} taken`} className={`${round} h-11 min-w-11 shrink-0 gap-1.5 px-3 text-base font-extrabold`}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
            {n}
          </span>
        </div>
      </div>

      {/* Bottom (or right side when the phone is turned): thumbnails, note, shutter, Done. */}
      <div className="flex flex-col gap-3 bg-black px-3 pt-3 pb-[max(env(safe-area-inset-bottom),16px)] short:w-[180px] short:justify-center short:pb-3">
        {n ? (
          <div className="-mx-3 flex gap-2 overflow-x-auto px-3 [scrollbar-width:none] short:hidden">
            {shots.map((s, i) => (
              <button key={s.key} type="button" aria-label={`Photo ${i + 1}${s.note ? `, note: ${s.note}` : ""}`} onClick={() => setLook(s)} className="relative size-14 shrink-0 overflow-hidden rounded-xl border-2 border-white/25">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.url} alt="" className="size-full object-cover" />
                {s.note ? <span className="absolute right-1 bottom-1 size-2.5 rounded-full border border-black bg-orange" /> : null}
              </button>
            ))}
          </div>
        ) : null}

        <button
          type="button"
          onClick={() => setNoteOpen(true)}
          className={`mx-auto flex h-11 w-full max-w-[440px] min-w-0 items-center gap-2 rounded-full border-2 px-4 text-left text-[15px] ${keep && tagged ? "border-orange bg-orange/20" : tagged ? "border-white/40 bg-white/10" : "border-dashed border-white/30 text-white/60"}`}
        >
          {keep && tagged ? <PinIcon /> : <NoteIcon />}
          <span className={`min-w-0 grow truncate ${tagged ? "font-bold text-white" : ""}`}>{tagged ? note : "Add a note to the next photo"}</span>
          {keep && tagged ? (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear the note"
              onClick={(e) => { e.stopPropagation(); setKeep(false); setNote(""); }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); setKeep(false); setNote(""); } }}
              className="-mr-2 flex size-9 shrink-0 items-center justify-center rounded-full"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </span>
          ) : null}
        </button>

        <div className="mx-auto grid w-full max-w-[440px] grid-cols-3 items-center short:grid-cols-1 short:gap-3">
          <span className="flex justify-start short:hidden">
            {lastShot ? (
              <button type="button" aria-label="Look at the last photo" onClick={() => setLook(lastShot)} className="size-[52px] overflow-hidden rounded-xl border-2 border-white/40">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={lastShot.url} alt="" className="size-full object-cover" />
              </button>
            ) : null}
          </span>
          <span className="flex justify-center">
            <button
              type="button"
              aria-label={tagged ? `Take a photo with the note ${note}` : "Take a photo"}
              onClick={() => (live === "on" ? take() : nativeInput.current?.click())}
              disabled={busy || live === "starting"}
              className={`flex size-[78px] items-center justify-center rounded-full border-4 ${tagged ? "border-orange" : "border-white"} disabled:opacity-50`}
            >
              <span className={`size-[62px] rounded-full transition-transform active:scale-90 ${tagged ? "bg-orange" : "bg-white"}`} />
            </button>
          </span>
          <span className="flex justify-end short:justify-center">
            <button type="button" onClick={done} className="h-12 rounded-full bg-indigo px-6 text-base font-extrabold text-white disabled:opacity-50">
              Done
            </button>
          </span>
        </div>
      </div>

      {noteOpen ? <NoteSheet note={note} keep={keep} onCancel={() => setNoteOpen(false)} onSave={(t, k) => { setNote(t); setKeep(k); setNoteOpen(false); }} /> : null}

      {look ? (
        <div className="absolute inset-0 z-10 flex flex-col bg-black">
          <div className="flex items-center justify-between px-3 pt-[max(env(safe-area-inset-top),10px)] pb-2">
            <button type="button" onClick={() => setLook(null)} className="h-11 rounded-full bg-white/15 px-5 text-[15px] font-bold">Back</button>
            <button type="button" onClick={() => remove(look)} className="h-11 rounded-full bg-white/15 px-5 text-[15px] font-bold text-[#FFB4A8]">Delete</button>
          </div>
          <div className="flex min-h-0 grow items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={look.url} alt="" className="max-h-full max-w-full object-contain" />
          </div>
          <p className="px-5 pt-3 pb-[max(env(safe-area-inset-bottom),20px)] text-center text-[15px] text-white/80">{look.note ? `Note: ${look.note}` : "No note on this photo"}</p>
        </div>
      ) : null}

      {leaving ? (
        <div className="absolute inset-0 z-20 flex items-end bg-black/60 short:items-center short:justify-center">
          <div className="w-full rounded-t-[26px] bg-cream p-5 pb-[max(env(safe-area-inset-bottom),20px)] text-ink short:max-w-[420px] short:rounded-[26px]">
            <p className="text-[19px] font-extrabold">Keep the {n} {n === 1 ? "photo" : "photos"} you took?</p>
            <div className="mt-4 grid gap-2">
              <button type="button" onClick={done} className="h-14 rounded-full bg-indigo text-base font-extrabold text-white">Keep them</button>
              <button type="button" onClick={discard} className="h-[52px] rounded-full border-2 border-[#E9B4AD] bg-white text-base font-bold text-[#B4372A]">Throw them away</button>
              <button type="button" onClick={() => setLeaving(false)} className="h-11 text-[15px] font-bold text-muted">Keep taking photos</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function NoteSheet({ note, keep, onCancel, onSave }: { note: string; keep: boolean; onCancel: () => void; onSave: (note: string, keep: boolean) => void }) {
  const [text, setText] = useState(note);
  const [k, setK] = useState(keep);
  return (
    <div className="absolute inset-0 z-10 flex items-end bg-black/50 short:items-center short:justify-center" onClick={onCancel}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); onSave(text.trim(), k && !!text.trim()); }}
        className="w-full rounded-t-[26px] bg-cream p-5 pb-[max(env(safe-area-inset-bottom),20px)] text-ink short:max-w-[460px] short:rounded-[26px]"
      >
        <p className="text-[20px] font-extrabold">Note for the photo</p>
        <p className="text-[14px] text-muted">It is written on the photo, under the location.</p>
        <textarea
          autoFocus
          value={text}
          maxLength={120}
          rows={2}
          onChange={(e) => setText(e.target.value)}
          placeholder="Like: rebar before pour, north side"
          className="mt-3 w-full rounded-[20px] border-2 border-line bg-white px-4 py-3 text-base outline-none focus:border-indigo"
        />
        <label className="mt-3 flex min-h-12 items-center justify-between gap-3">
          <span className="flex flex-col">
            <span className="text-base font-bold">Keep for the next photos</span>
            <span className="text-[13px] text-muted">Off: the note goes on the next photo only.</span>
          </span>
          <input type="checkbox" checked={k} onChange={(e) => setK(e.target.checked)} className="peer sr-only" />
          <span aria-hidden="true" className="relative h-8 w-14 shrink-0 rounded-full bg-line transition-colors peer-checked:bg-indigo peer-focus-visible:ring-2 peer-focus-visible:ring-indigo after:absolute after:top-1 after:left-1 after:size-6 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-6" />
        </label>
        <div className="mt-4 grid grid-cols-[auto_1fr] gap-2">
          <button type="button" onClick={onCancel} className="h-[52px] rounded-full border-2 border-line bg-white px-6 text-base font-bold">Cancel</button>
          <button type="submit" className="h-[52px] rounded-full bg-indigo text-base font-extrabold text-white">Save note</button>
        </div>
      </form>
    </div>
  );
}

function NoteIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d="M4 20h4L19 9l-4-4L4 16z" />
    </svg>
  );
}
function PinIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="#F08A3E" stroke="#F08A3E" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8" />
    </svg>
  );
}
