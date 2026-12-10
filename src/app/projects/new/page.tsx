import type { Metadata } from "next";
import { BackLink } from "@/components/ui";
import { NewProjectForm } from "./new-project-form";

export const metadata: Metadata = { title: "New project · Konbase" };

export default function NewProjectPage() {
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col px-5 pt-[52px] lg:pt-12">
      <BackLink href="/projects" />
      <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px]">New project</h1>
      <p className="mt-1.5 text-base leading-[1.45] text-muted">Just a name. You add drawings next.</p>
      <NewProjectForm />
    </main>
  );
}
