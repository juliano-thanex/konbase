"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ButtonDots } from "@/components/loading-logo";
import { ArrowRight, ErrorText, btnPrimary, inputClass } from "@/components/ui";

export function NewCompanyForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Give the company a name, like Thanex.");
    setBusy(true);
    const { data: claims } = await createClient().auth.getClaims();
    const { data, error } = await createClient()
      .from("companies")
      .insert({ name: name.trim().replace(/\s+/g, " "), created_by: claims?.claims?.sub })
      .select("id")
      .single();
    if (error || !data) {
      setBusy(false);
      return setError("Could not create the company. Check your signal and try again.");
    }
    router.push(`/projects/new?company=${data.id}`);
  }

  return (
    <form onSubmit={create} className="flex flex-1 flex-col" noValidate>
      <label htmlFor="cname" className="mt-6 text-[15px] font-bold">Company name</label>
      <input id="cname" autoFocus autoComplete="organization" className={`${inputClass} mt-2`} placeholder="Thanex" value={name} onChange={(e) => setName(e.target.value)} />
      {error ? <ErrorText>{error}</ErrorText> : null}
      <div className="grow" />
      <div className="sticky bottom-0 -mx-5 mt-6 bg-gradient-to-t from-paper from-70% to-transparent px-5 pt-4 pb-7">
        <button type="submit" className={btnPrimary} disabled={busy}>
          {busy ? <ButtonDots /> : null}
          {busy ? "Creating" : "Create and add a project"}
          {busy ? null : <ArrowRight />}
        </button>
      </div>
    </form>
  );
}
