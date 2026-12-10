"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { COMPANY_ROLE_HINT, COMPANY_ROLE_LABEL, ROLE_LABEL, type CompanyRole, type Role } from "@/lib/roles";
import { ErrorText } from "@/components/ui";
import { ButtonDots } from "@/components/loading-logo";
import type { NavProject } from "@/lib/nav";

export type CompanyPerson = { user_id: string; email: string; role: CompanyRole; is_me: boolean };
export type Access = { project_id: string; user_id: string; role: Role };
export type CompanyInvite = { id: string; email: string; role: CompanyRole; created_at: string; projects: { project_id: string; role: Role }[] };

type Pick = Role | "none";
const PICKS: Pick[] = ["none", "viewer", "member", "owner"];
const PICK_LABEL: Record<Pick, string> = { none: "No access", ...ROLE_LABEL };
const COMPANY_ROLES: CompanyRole[] = ["member", "admin"];
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function CompanyView({
  companyId,
  companyName,
  projects,
  people: initialPeople,
  access: initialAccess,
  invites: initialInvites,
}: {
  companyId: string;
  companyName: string;
  projects: NavProject[];
  people: CompanyPerson[];
  access: Access[];
  invites: CompanyInvite[];
}) {
  const router = useRouter();
  const [name, setName] = useState(companyName);
  const [renaming, setRenaming] = useState(false);
  const [people, setPeople] = useState(initialPeople);
  const [access, setAccess] = useState(initialAccess);
  const [invites, setInvites] = useState(initialInvites);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Invite form
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<CompanyRole>("member");
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  const admins = people.filter((p) => p.role === "admin").length;
  const roleOn = (uid: string, pid: string): Pick => access.find((a) => a.user_id === uid && a.project_id === pid)?.role ?? "none";
  const adminError = (msg: string) => (msg.includes("at least one admin") ? "The company needs at least one admin. Make someone else an admin first." : null);

  async function rename(e: FormEvent) {
    e.preventDefault();
    const clean = name.trim().replace(/\s+/g, " ");
    if (!clean) return setError("Give the company a name.");
    const { error: e1 } = await createClient().from("companies").update({ name: clean }).eq("id", companyId);
    if (e1) return setError("Could not rename the company. Try again.");
    setName(clean);
    setRenaming(false);
    router.refresh();
  }

  async function invite(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSent(null);
    const clean = email.trim().toLowerCase();
    if (!isEmail(clean)) return setError("Type their work email, like name@company.co.uk");
    if (people.some((p) => p.email.toLowerCase() === clean)) return setError("They are already in the company. Set their projects in the list below.");
    const chosen = role === "member" ? Object.entries(picks).filter(([, r]) => r !== "none") as [string, Role][] : [];
    setBusy(true);
    const supabase = createClient();
    const { data: claims } = await supabase.auth.getClaims();
    const uid = claims?.claims?.sub;
    const { data, error: e1 } = await supabase
      .from("company_invites")
      .upsert({ company_id: companyId, email: clean, role, invited_by: uid }, { onConflict: "company_id,email" })
      .select("id, email, role, created_at")
      .single();
    let e2 = null;
    if (!e1) {
      await supabase.from("project_invites").delete().eq("email", clean).in("project_id", projects.map((p) => p.id));
      if (chosen.length) {
        ({ error: e2 } = await supabase.from("project_invites").insert(chosen.map(([project_id, r]) => ({ project_id, email: clean, role: r, invited_by: uid }))));
      }
    }
    if (e1 || e2 || !data) {
      setBusy(false);
      return setError("Could not add them. Check your signal and try again.");
    }
    // A sign-in email. Signing in with this address adds them to the company and its projects.
    const { error: e3 } = await supabase.auth.signInWithOtp({
      email: clean,
      options: { emailRedirectTo: `${window.location.origin}/auth/confirm`, shouldCreateUser: true },
    });
    setBusy(false);
    setInvites((list) => [...list.filter((i) => i.email !== clean), { ...(data as Omit<CompanyInvite, "projects">), projects: chosen.map(([project_id, r]) => ({ project_id, role: r })) }]);
    setEmail("");
    setPicks({});
    setSent(
      e3
        ? `${clean} is invited, but the email did not send. Ask them to sign in at konbase.com with this email.`
        : `Invite sent to ${clean}. When they sign in with that email they join ${name}${role === "admin" ? " as an admin" : chosen.length ? ` with ${plural(chosen.length, "project")}` : ""}.`,
    );
  }

  async function changeCompanyRole(p: CompanyPerson, next: CompanyRole) {
    setError(null);
    const before = people;
    setPeople((list) => list.map((x) => (x.user_id === p.user_id ? { ...x, role: next } : x)));
    const { error: e } = await createClient().from("company_members").update({ role: next }).eq("company_id", companyId).eq("user_id", p.user_id);
    if (e) {
      setPeople(before);
      setError(adminError(e.message) ?? "Could not change that. Try again.");
    } else router.refresh();
  }

  async function setProjectAccess(p: CompanyPerson, pid: string, next: Pick) {
    setError(null);
    const before = access;
    const supabase = createClient();
    const current = roleOn(p.user_id, pid);
    setAccess((list) => [...list.filter((a) => !(a.user_id === p.user_id && a.project_id === pid)), ...(next === "none" ? [] : [{ project_id: pid, user_id: p.user_id, role: next }])]);
    const res =
      next === "none"
        ? await supabase.from("project_members").delete().eq("project_id", pid).eq("user_id", p.user_id)
        : current === "none"
          ? await supabase.from("project_members").insert({ project_id: pid, user_id: p.user_id, role: next })
          : await supabase.from("project_members").update({ role: next }).eq("project_id", pid).eq("user_id", p.user_id);
    if (res.error) {
      setAccess(before);
      setError(res.error.message.includes("at least one admin") ? "That project needs an admin. Make someone else its admin first." : "Could not change that. Try again.");
    }
  }

  async function remove(p: CompanyPerson) {
    if (!window.confirm(p.is_me ? `Leave ${name}? You will lose all its projects.` : `Remove ${p.email} from ${name}? They lose access to all its projects.`)) return;
    setError(null);
    const { error: e } = await createClient().from("company_members").delete().eq("company_id", companyId).eq("user_id", p.user_id);
    if (e) return setError(adminError(e.message) ?? "Could not remove them. Try again.");
    if (p.is_me) return router.replace("/projects");
    setPeople((list) => list.filter((x) => x.user_id !== p.user_id));
    setAccess((list) => list.filter((a) => a.user_id !== p.user_id));
  }

  async function cancelInvite(i: CompanyInvite) {
    const supabase = createClient();
    const { error: e } = await supabase.from("company_invites").delete().eq("id", i.id);
    if (e) return setError("Could not cancel the invite. Try again.");
    if (projects.length) await supabase.from("project_invites").delete().eq("email", i.email).in("project_id", projects.map((p) => p.id));
    setInvites((list) => list.filter((x) => x.id !== i.id));
  }

  const pickSelect = (value: Pick, onChange: (r: Pick) => void, label: string) => (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as Pick)}
      aria-label={label}
      className={`h-11 w-[132px] shrink-0 rounded-full border-2 bg-cream px-3 text-sm font-bold outline-none focus:border-indigo ${value === "none" ? "border-line text-muted" : "border-indigo text-indigo-dark"}`}
    >
      {PICKS.map((r) => (
        <option key={r} value={r}>{PICK_LABEL[r]}</option>
      ))}
    </select>
  );

  const projectName = (pid: string) => projects.find((p) => p.id === pid)?.name ?? "";

  return (
    <>
      {renaming ? (
        <form onSubmit={rename} className="mt-[22px] flex flex-wrap items-center gap-2 lg:mt-0">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Company name"
            className="h-14 min-w-0 grow rounded-full border-2 border-indigo bg-white px-5 text-[22px] font-extrabold outline-none"
          />
          <button type="submit" className="h-12 rounded-full bg-indigo px-5 text-base font-bold text-white hover:bg-indigo-dark">Save</button>
          <button type="button" onClick={() => { setName(companyName); setRenaming(false); }} className="h-12 rounded-full px-3 text-base font-bold text-muted hover:text-ink">Cancel</button>
        </form>
      ) : (
        <div className="mt-[22px] flex items-center gap-3 lg:mt-0">
          <h1 className="min-w-0 truncate text-[30px] font-extrabold tracking-[-0.7px]">{name}</h1>
          <button type="button" onClick={() => setRenaming(true)} className="h-11 shrink-0 rounded-full border-2 border-line px-4 text-sm font-bold hover:border-indigo">Rename</button>
        </div>
      )}
      <p className="mt-1.5 text-base text-muted">Invite your team and choose which projects each person works on.</p>

      <form onSubmit={invite} noValidate className="mt-6 flex flex-col rounded-card-lg border border-line-soft bg-cream p-4 lg:p-5">
        <label htmlFor="invite" className="text-lg font-extrabold">Invite someone</label>
        <input
          id="invite"
          type="email"
          inputMode="email"
          autoComplete="off"
          placeholder="name@company.co.uk"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-2.5 h-14 rounded-full border-2 border-line bg-white px-5 text-[17px] outline-none focus:border-indigo"
        />
        <div className="mt-3 grid grid-cols-2 gap-2">
          {COMPANY_ROLES.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={role === r}
              onClick={() => setRole(r)}
              className={`flex min-h-[64px] flex-col justify-center rounded-[20px] border-2 px-4 py-2 text-left ${role === r ? "border-indigo bg-indigo-tint" : "border-line bg-white hover:border-indigo"}`}
            >
              <span className="text-base font-bold">{COMPANY_ROLE_LABEL[r]}</span>
              <span className="text-[13px] leading-snug text-muted">{COMPANY_ROLE_HINT[r]}</span>
            </button>
          ))}
        </div>
        {role === "member" ? (
          projects.length ? (
            <>
              <span className="mt-4 text-[15px] font-bold">Projects</span>
              <div className="mt-1.5 flex flex-col rounded-[20px] border border-line-soft bg-white px-3.5">
                {projects.map((p) => (
                  <div key={p.id} className="flex items-center gap-3 border-b border-[#EEE9DF] py-2 last:border-b-0">
                    <span className="min-w-0 grow truncate text-base font-semibold">{p.name}</span>
                    {pickSelect(picks[p.id] ?? "none", (r) => setPicks((x) => ({ ...x, [p.id]: r })), `Access to ${p.name}`)}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="mt-3 text-[14px] text-muted">No projects yet. You can give them projects once you add some.</p>
          )
        ) : null}
        <button type="submit" disabled={busy} className="mt-4 flex h-btn items-center justify-center gap-2 rounded-full bg-indigo text-[17px] font-bold text-white hover:bg-indigo-dark disabled:opacity-60">
          {busy ? <ButtonDots /> : null}
          {busy ? "Sending" : "Send invite"}
        </button>
        {sent ? <p role="status" className="mt-3 rounded-card border border-green bg-green-tint px-4 py-3 text-[15px] text-green-dark">{sent}</p> : null}
      </form>

      {error ? <ErrorText>{error}</ErrorText> : null}

      <h2 className="mt-8 text-[19px] font-extrabold">People</h2>
      <div className="mt-2.5 flex flex-col rounded-card-lg border border-line-soft bg-cream px-4">
        {people.map((p) => {
          const lastAdmin = p.role === "admin" && admins <= 1;
          const count = projects.filter((x) => roleOn(p.user_id, x.id) !== "none").length;
          const expanded = open === p.user_id;
          return (
            <div key={p.user_id} className="border-b border-[#EEE9DF] py-3 last:border-b-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="flex min-w-0 grow flex-col">
                  <span className="truncate text-base font-bold">{p.email}{p.is_me ? " (you)" : ""}</span>
                  <span className="text-[13px] text-muted">
                    {p.role === "admin" ? "Every project" : count ? plural(count, "project") : "No projects yet"}
                  </span>
                </span>
                <select
                  value={p.role}
                  disabled={lastAdmin}
                  onChange={(e) => changeCompanyRole(p, e.target.value as CompanyRole)}
                  aria-label={`Company role for ${p.email}`}
                  className="h-11 shrink-0 rounded-full border-2 border-line bg-cream px-3 text-sm font-bold outline-none focus:border-indigo disabled:opacity-60"
                >
                  {COMPANY_ROLES.map((r) => (
                    <option key={r} value={r}>{COMPANY_ROLE_LABEL[r]}</option>
                  ))}
                </select>
                {p.role === "member" && projects.length ? (
                  <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : p.user_id)} className="h-11 shrink-0 rounded-full border-2 border-line px-4 text-sm font-bold hover:border-indigo">
                    {expanded ? "Done" : "Projects"}
                  </button>
                ) : null}
                <button type="button" disabled={lastAdmin} onClick={() => remove(p)} className="h-11 shrink-0 rounded-full px-2 text-sm font-bold text-muted hover:text-ink disabled:opacity-40">
                  {p.is_me ? "Leave" : "Remove"}
                </button>
              </div>
              {expanded ? (
                <div className="mt-2.5 flex flex-col rounded-[20px] border border-line-soft bg-white px-3.5">
                  {projects.map((x) => (
                    <div key={x.id} className="flex items-center gap-3 border-b border-[#EEE9DF] py-2 last:border-b-0">
                      <span className="min-w-0 grow truncate text-base font-semibold">{x.name}</span>
                      {pickSelect(roleOn(p.user_id, x.id), (r) => setProjectAccess(p, x.id, r), `${p.email} on ${x.name}`)}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {invites.length ? (
        <>
          <h2 className="mt-8 text-[19px] font-extrabold">Invited, not signed in yet</h2>
          <div className="mt-2.5 flex flex-col rounded-card-lg border border-line-soft bg-cream px-4">
            {invites.map((i) => (
              <div key={i.id} className="flex items-center gap-3 border-b border-[#EEE9DF] py-3 last:border-b-0">
                <span className="flex min-w-0 grow flex-col">
                  <span className="truncate text-base font-bold">{i.email}</span>
                  <span className="text-[13px] text-muted">
                    {i.role === "admin"
                      ? "Company admin"
                      : i.projects.length
                        ? i.projects.map((x) => `${projectName(x.project_id)} (${ROLE_LABEL[x.role]})`).join(", ")
                        : "No projects yet"}
                  </span>
                </span>
                <button type="button" onClick={() => cancelInvite(i)} className="h-11 shrink-0 rounded-full px-3 text-sm font-bold text-muted hover:text-ink">
                  Cancel invite
                </button>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}
