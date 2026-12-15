import { Suspense } from "react";
import type { Metadata } from "next";
import { Logo } from "@/components/ui";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = {
  title: "Konbase · Progress markup and QA photos with one reference",
  description:
    "Mark construction progress on your drawings. Every photo is stamped with the date, the location and the same reference as the drawing, so quality checks and client sign-off are simple.",
};

export default function SignInPage() {
  return (
    <div className="flex min-h-dvh flex-1 flex-col lg:flex-row">
      {/* Desktop: indigo story panel (design/web/w1-sign-in.html) */}
      <aside className="hidden flex-1 flex-col bg-indigo px-16 py-14 text-cream lg:flex">
        <div className="flex items-center gap-3.5">
          <svg width="52" height="52" viewBox="0 0 64 64" role="img" aria-label="Konbase">
            <rect width="64" height="64" rx="18" fill="#FFFDF8" fillOpacity="0.14" />
            <circle cx="32" cy="23" r="8.5" fill="#F08A3E" />
            <circle cx="22" cy="41" r="8.5" fill="#FFFDF8" />
            <circle cx="42" cy="41" r="8.5" fill="#FFFDF8" />
          </svg>
          <span className="text-[28px] font-extrabold tracking-[-0.5px]">Konbase</span>
        </div>
        <div className="grow" />
        <h1 className="max-w-[600px] text-[52px] leading-[1.05] font-extrabold tracking-[-1.5px]">
          One reference on the drawing, the mark and every photo.
        </h1>
        <p className="mt-6 max-w-[540px] text-[19px] leading-normal text-[#DCDDF7]">
          Quality checks now ask for drawings and photos that show the same reference for each element. Konbase does that for you.
        </p>
        <ol className="mt-9 flex max-w-[540px] flex-col gap-3">
          {[
            "Mark the element on the drawing and give it a reference, like C12.",
            "Take the photos. Each one is stamped with the date, the location and C12.",
            "Keep the QA forms and delivery tickets on the same mark, ready to show the client.",
          ].map((t, i) => (
            <li key={t} className="flex items-start gap-3.5 rounded-[18px] bg-cream/10 px-4 py-3 text-[16px] leading-snug font-semibold">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-orange text-sm font-extrabold text-ink">{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
        <div className="grow" />
      </aside>

      <main className="flex flex-1 flex-col px-6 pt-[72px] pb-8 lg:items-center lg:justify-center lg:px-8 lg:py-14">
        <div className="flex w-full flex-1 flex-col lg:max-w-[420px] lg:flex-none">
          {/* Phone header (design/phone/01-sign-in.html) */}
          <div className="flex items-center gap-3 lg:hidden">
            <Logo size={52} />
            <span className="text-[26px] font-extrabold tracking-[-0.5px]">Konbase</span>
          </div>
          <Suspense>
            <SignInForm />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
