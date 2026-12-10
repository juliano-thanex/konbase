import type { Metadata } from "next";
import { BackLink } from "@/components/ui";
import { NewCompanyForm } from "./new-company-form";

export const metadata: Metadata = { title: "New company · Konbase" };

export default function NewCompanyPage() {
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col px-5 pt-[52px] lg:pt-12">
      <BackLink href="/projects" />
      <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px]">New company</h1>
      <p className="mt-1.5 text-base leading-[1.45] text-muted">Your projects and team sit under it. You will be its admin.</p>
      <NewCompanyForm />
    </main>
  );
}
