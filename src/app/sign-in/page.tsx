import { Suspense } from "react";
import type { Metadata } from "next";
import { Logo } from "@/components/ui";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in · Konbase" };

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
        <h1 className="max-w-[560px] text-[56px] leading-[1.05] font-extrabold tracking-[-1.6px]">
          Every pour on the drawing. Dated, photographed, signed off.
        </h1>
        <p className="mt-6 max-w-[520px] text-[19px] leading-normal text-[#DCDDF7]">
          Mark it on site from your phone. Check it from the office here.
        </p>
        <div className="mt-10 flex flex-wrap gap-3">
          <span className="flex h-10 items-center gap-2 rounded-full bg-cream/14 px-4 text-[15px] font-bold">
            <span className="size-3 rounded-full bg-orange" />
            In progress
          </span>
          <span className="flex h-10 items-center gap-2 rounded-full bg-cream/14 px-4 text-[15px] font-bold">
            <span className="size-3 rounded-full bg-[#4CC27E]" />
            Done
          </span>
        </div>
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
