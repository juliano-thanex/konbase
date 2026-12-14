import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { loadNav } from "@/lib/nav";
import { AccountButton } from "@/components/account-button";
import { Logo, PlusIcon, btnPrimary } from "@/components/ui";

export const metadata: Metadata = { title: "Konbase" };

/** Opens the last project used. With none, helps set up a company or explains what to wait for. */
export default function ProjectsPage() {
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col px-5 pt-14 lg:pt-12">
      <Suspense fallback={<div className="mt-10 h-40 animate-pulse rounded-card-lg bg-cream" />}>
        <Landing />
      </Suspense>
    </main>
  );
}

async function Landing() {
  const supabase = await createClient();
  // Anyone invited by email joins the company and projects the first time they land here.
  await supabase.rpc("accept_invites");
  const [nav, jar, { data: prefs }] = await Promise.all([
    loadNav(supabase),
    cookies(),
    supabase.from("user_prefs").select("last_project_id").maybeSingle(),
  ]);
  const all = nav.companies.flatMap((c) => c.projects);
  // This device's last project first, then the last one used on any device, then the first.
  const open = [jar.get("kb_project")?.value, prefs?.last_project_id].map((id) => all.find((p) => p.id === id)).find(Boolean) ?? all[0];
  if (open) redirect(`/projects/${open.id}`);

  const adminOf = nav.companies.find((c) => c.role === "admin");
  return (
    <>
      <div className="flex items-center justify-between">
        <Logo />
        <AccountButton email={nav.email} />
      </div>
      {adminOf ? (
        <>
          <h1 className="mt-8 text-[30px] font-extrabold tracking-[-0.7px]">Start your first project</h1>
          <p className="mt-1.5 text-base leading-[1.45] text-muted">{adminOf.name} has no projects yet. Give one a name, then add your drawings.</p>
          <Link href={`/projects/new?company=${adminOf.id}`} className={`${btnPrimary} mt-7`}>
            <PlusIcon /> New project
          </Link>
        </>
      ) : nav.companies.length ? (
        <>
          <h1 className="mt-8 text-[30px] font-extrabold tracking-[-0.7px]">No projects yet</h1>
          <p className="mt-1.5 text-base leading-[1.45] text-muted">
            You are in {nav.companies.map((c) => c.name).join(" and ")}, but not on a project yet. Ask your company admin to add you to one.
          </p>
          <Link href="/companies/new" className="mt-7 text-[15px] font-bold text-indigo">Or set up your own company</Link>
        </>
      ) : (
        <>
          <h1 className="mt-8 text-[30px] font-extrabold tracking-[-0.7px]">Set up your company</h1>
          <p className="mt-1.5 text-base leading-[1.45] text-muted">
            Projects belong to a company. Name yours, then add projects and invite your team. If someone invited you, sign in with the email they used.
          </p>
          <Link href="/companies/new" className={`${btnPrimary} mt-7`}>
            <PlusIcon /> Set up a company
          </Link>
        </>
      )}
    </>
  );
}
