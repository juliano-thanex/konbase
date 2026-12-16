"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ButtonDots } from "@/components/loading-logo";
import { ArrowRight, ErrorText, btnPrimary, inputClass } from "@/components/ui";

const steps = [
  <>Add a drawing and say where it is, like <b>Block A Level 2</b>.</>,
  <>Open a layer: Slabs, Columns, Stairs, Drainage, Services.</>,
  <>Mark the work with its reference, like <b>Column 4</b>. Add photos and documents, and set it to Completed when it is.</>,
];

export function NewProjectForm({ companies, initialCompany }: { companies: { id: string; name: string }[]; initialCompany: string }) {
  const router = useRouter();
  const [company, setCompany] = useState(initialCompany);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Give the project a name, like Maxim Road.");
      return;
    }
    setBusy(true);
    const supabase = createClient();
    const { data: claims } = await supabase.auth.getClaims();
    // Make the id here: reading the new row straight back fails, because read access
    // to a project is worked out from the project row itself, which is not visible yet.
    const id = crypto.randomUUID();
    const { error } = await supabase
      .from("projects")
      .insert({ id, name: name.trim(), location: location.trim() || null, company_id: company, created_by: claims?.claims?.sub });
    if (error) {
      setBusy(false);
      setError("Could not create the project. Check your signal and try again.");
      return;
    }
    router.push(`/projects/${id}/add-drawing`);
  }

  return (
    <form onSubmit={create} className="flex flex-1 flex-col" noValidate>
      {companies.length > 1 ? (
        <>
          <span className="mt-6 text-[15px] font-bold">Company</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {companies.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={company === c.id}
                onClick={() => setCompany(c.id)}
                className={`h-12 rounded-full border-2 px-5 text-base font-bold ${company === c.id ? "border-indigo bg-indigo text-white" : "border-line bg-cream hover:border-indigo"}`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </>
      ) : (
        <p className="mt-1.5 text-base leading-[1.45] text-muted">For {companies[0].name}. Just a name, you add drawings next.</p>
      )}
      <label htmlFor="pname" className="mt-6 text-[15px] font-bold">Project name</label>
      <input
        id="pname"
        autoFocus
        autoComplete="off"
        className={`${inputClass} mt-2`}
        placeholder="Maxim Road"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />

      <label htmlFor="ploc" className="mt-[18px] text-[15px] font-bold">
        Where is it? <span className="font-normal text-muted">(optional)</span>
      </label>
      <input
        id="ploc"
        autoComplete="off"
        className={`${inputClass} mt-2`}
        placeholder="Town or postcode"
        value={location}
        onChange={(e) => setLocation(e.target.value)}
      />

      {error ? <ErrorText>{error}</ErrorText> : null}

      <div className="mt-7 flex flex-col gap-3.5 rounded-[22px] border border-line-soft bg-cream p-[18px]">
        <span className="text-base font-extrabold">How it works</span>
        {steps.map((text, i) => (
          <div key={i} className="flex items-start gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-indigo text-sm font-extrabold text-white">
              {i + 1}
            </span>
            <span className="text-[15px] leading-[1.4]">{text}</span>
          </div>
        ))}
      </div>

      <div className="grow" />
      <div className="sticky bottom-0 -mx-5 mt-6 bg-gradient-to-t from-paper from-70% to-transparent px-5 pt-4 pb-7">
        <button type="submit" className={btnPrimary} disabled={busy}>
          {busy ? <ButtonDots /> : null}
          {busy ? "Creating" : "Create and add a drawing"}
          {busy ? null : <ArrowRight />}
        </button>
      </div>
    </form>
  );
}
