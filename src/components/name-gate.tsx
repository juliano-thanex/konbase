"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ButtonDots } from "@/components/loading-logo";
import { ArrowRight, ErrorText, Logo, btnPrimary, inputClass } from "@/components/ui";

/** Asked once, before anything else: the name your team sees next to your email. */
export function NameGate() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    const clean = name.trim().replace(/\s+/g, " ");
    if (clean.length < 2) return setError("Type your first and last name.");
    setBusy(true);
    setError(null);
    const { error: e1 } = await createClient().from("profiles").upsert({ full_name: clean, updated_at: new Date().toISOString() });
    if (e1) {
      setBusy(false);
      return setError("Could not save. Check your signal and try again.");
    }
    router.refresh();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-paper px-5 pt-[max(env(safe-area-inset-top),56px)] pb-10 lg:items-center lg:pt-10">
      <form onSubmit={save} noValidate className="flex w-full max-w-[440px] flex-col">
        <Logo size={56} />
        <h1 className="mt-6 text-[30px] font-extrabold tracking-[-0.7px]">What is your name?</h1>
        <p className="mt-1.5 text-[17px] leading-normal text-muted">So your team knows who you are. You only do this once.</p>
        <label htmlFor="full-name" className="mt-6 text-[15px] font-bold">Full name</label>
        <input
          id="full-name"
          autoFocus
          autoComplete="name"
          autoCapitalize="words"
          maxLength={80}
          placeholder="Sam Taylor"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={`${inputClass} mt-2 h-[60px] text-lg font-bold`}
        />
        {error ? <ErrorText>{error}</ErrorText> : null}
        <button type="submit" disabled={busy} className={`${btnPrimary} mt-6`}>
          {busy ? <ButtonDots /> : null}
          {busy ? "Saving" : "Continue"}
          {busy ? null : <ArrowRight />}
        </button>
      </form>
    </div>
  );
}
