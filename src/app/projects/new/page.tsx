import { Suspense } from "react";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { loadNav } from "@/lib/nav";
import { BackLink } from "@/components/ui";
import { NewProjectForm } from "./new-project-form";

export const metadata: Metadata = { title: "New project · Konbase" };

export default function NewProjectPage({ searchParams }: PageProps<"/projects/new">) {
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col px-5 pt-[52px] lg:pt-12">
      <BackLink href="/projects" />
      <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px]">New project</h1>
      <Suspense fallback={null}>
        <Form searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Form({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const nav = await loadNav(await createClient());
  const companies = nav.companies.filter((c) => c.role === "admin").map((c) => ({ id: c.id, name: c.name }));
  if (!companies.length) {
    return <p className="mt-3 text-base leading-[1.45] text-muted">Only company admins can start projects. Ask your admin, or set up your own company.</p>;
  }
  const wanted = typeof sp.company === "string" ? sp.company : "";
  const initial = companies.find((c) => c.id === wanted)?.id ?? companies[0].id;
  return <NewProjectForm companies={companies} initialCompany={initial} />;
}
