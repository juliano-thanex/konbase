"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ROLE_HINT, ROLE_LABEL, ROLES, type Role } from "@/lib/roles";
import { ErrorText } from "@/components/ui";
import { ButtonDots } from "@/components/loading-logo";

export type Person = { user_id: string; email: string; role: Role; is_me: boolean; company_admin: boolean };
export type Invite = { id: string; email: string; role: Role; created_at: string };

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

export function MembersView({ projectId, projectName, companyName, myRole, people: initialPeople, invites: initialInvites }: { projectId: string; projectName: string; companyName: string; myRole: Role; people: Person[]; invites: Invite[] }) {
  const router = useRouter();
  const admin = myRole === "owner";
  const [people, setPeople] = useState(initialPeople);
  const [invites, setInvites] = useState(initialInvites);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const admins = people.filter((p) => p.role === "owner").length;
  const team = people.filter((p) => !p.company_admin);
  const companyAdmins = people.filter((p) => p.company_admin);

  async function invite(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSent(null);
    const clean = email.trim().toLowerCase();
    if (!isEmail(clean)) return setError("Type their work email, like name@company.co.uk");
    if (people.some((p) => p.email.toLowerCase() === clean)) return setError("They are already on this project.");
    setBusy(true);
    const supabase = createClient();
    const { data, error: e1 } = await supabase
      .from("project_invites")
      .upsert({ project_id: projectId, email: clean, role }, { onConflict: "project_id,email" })
      .select("id, email, role, created_at")
      .single();
    if (e1 || !data) {
      setBusy(false);
      return setError("Could not add them. Check your signal and try again.");
    }
    // Send them a sign-in email. Signing in adds them to the project.
    const { error: e2 } = await supabase.auth.signInWithOtp({
      email: clean,
      options: { emailRedirectTo: `${window.location.origin}/auth/confirm`, shouldCreateUser: true },
    });
    setBusy(false);
    setInvites((list) => [...list.filter((i) => i.email !== clean), data as Invite]);
    setEmail("");
    setSent(
      e2
        ? `${clean} is invited, but the email did not send. Ask them to sign in at konbase.com with this email.`
        : `Invite sent to ${clean}. When they sign in with that email, they join ${companyName} and see ${projectName}.`,
    );
  }

  async function changeRole(p: Person, next: Role) {
    setError(null);
    const before = people;
    setPeople((list) => list.map((x) => (x.user_id === p.user_id ? { ...x, role: next } : x)));
    const { error: e } = await createClient().from("project_members").update({ role: next }).eq("project_id", projectId).eq("user_id", p.user_id);
    if (e) {
      setPeople(before);
      setError(e.message.includes("at least one admin") ? "A project needs at least one admin. Make someone else an admin first." : "Could not change that. Try again.");
    } else if (p.is_me) router.refresh();
  }

  async function remove(p: Person) {
    if (!window.confirm(p.is_me ? `Leave ${projectName}? You will lose access.` : `Remove ${p.email} from ${projectName}?`)) return;
    setError(null);
    const { error: e } = await createClient().from("project_members").delete().eq("project_id", projectId).eq("user_id", p.user_id);
    if (e) return setError(e.message.includes("at least one admin") ? "A project needs at least one admin. Make someone else an admin first." : "Could not remove them. Try again.");
    if (p.is_me) return router.replace("/projects");
    setPeople((list) => list.filter((x) => x.user_id !== p.user_id));
  }

  async function cancelInvite(i: Invite) {
    const { error: e } = await createClient().from("project_invites").delete().eq("id", i.id);
    if (e) return setError("Could not cancel the invite. Try again.");
    setInvites((list) => list.filter((x) => x.id !== i.id));
  }

  const roleSelect = (value: Role, onChange: (r: Role) => void, disabled = false) => (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as Role)}
      aria-label="Access"
      className="h-11 shrink-0 rounded-full border-2 border-line bg-cream px-3 text-sm font-bold outline-none focus:border-indigo disabled:opacity-60"
    >
      {ROLES.map((r) => (
        <option key={r} value={r}>{ROLE_LABEL[r]}</option>
      ))}
    </select>
  );

  return (
    <>
      <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px] lg:mt-0">People</h1>
      <p className="mt-1.5 text-base text-muted">Who can open {projectName}, and what they can do.</p>

      {admin ? (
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
          <span className="mt-4 text-[15px] font-bold">What can they do?</span>
          <div className="mt-2 flex flex-col gap-2">
            {ROLES.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={role === r}
                onClick={() => setRole(r)}
                className={`flex min-h-14 items-center gap-3 rounded-[20px] border-2 px-4 py-2 text-left ${role === r ? "border-indigo bg-indigo-tint" : "border-line bg-white hover:border-indigo"}`}
              >
                <span className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${role === r ? "border-indigo" : "border-line"}`}>
                  {role === r ? <span className="size-2.5 rounded-full bg-indigo" /> : null}
                </span>
                <span className="flex flex-col">
                  <span className="text-base font-bold">{ROLE_LABEL[r]}</span>
                  <span className="text-[13px] text-muted">{ROLE_HINT[r]}</span>
                </span>
              </button>
            ))}
          </div>
          <button type="submit" disabled={busy} className="mt-4 flex h-btn items-center justify-center gap-2 rounded-full bg-indigo text-[17px] font-bold text-white hover:bg-indigo-dark disabled:opacity-60">
            {busy ? <ButtonDots /> : null}
            {busy ? "Sending" : "Send invite"}
          </button>
          {sent ? <p role="status" className="mt-3 rounded-card border border-green bg-green-tint px-4 py-3 text-[15px] text-green-dark">{sent}</p> : null}
        </form>
      ) : (
        <p className="mt-6 rounded-card border border-line-soft bg-cream px-4 py-3 text-[15px] text-muted">
          Only admins can invite people or change access. You {myRole === "member" ? "can mark" : "can view"} this project.
        </p>
      )}

      {error ? <ErrorText>{error}</ErrorText> : null}

      <h2 className="mt-8 text-[19px] font-extrabold">On this project</h2>
      {!team.length ? <p className="mt-2 text-[15px] text-muted">Nobody else yet.</p> : null}
      <div className={`mt-2.5 flex-col rounded-card-lg border border-line-soft bg-cream px-4 ${team.length ? "flex" : "hidden"}`}>
        {team.map((p) => {
          const lastAdmin = p.role === "owner" && admins <= 1;
          return (
            <div key={p.user_id} className="flex flex-wrap items-center gap-3 border-b border-[#EEE9DF] py-3 last:border-b-0">
              <span className="flex min-w-0 grow flex-col">
                <span className="truncate text-base font-bold">{p.email}{p.is_me ? " (you)" : ""}</span>
                {!admin ? <span className="text-[13px] text-muted">{ROLE_LABEL[p.role]}</span> : null}
              </span>
              {admin ? (
                <>
                  {roleSelect(p.role, (r) => changeRole(p, r), lastAdmin)}
                  <button type="button" disabled={lastAdmin} onClick={() => remove(p)} className="h-11 rounded-full px-3 text-sm font-bold text-muted hover:text-ink disabled:opacity-40">
                    {p.is_me ? "Leave" : "Remove"}
                  </button>
                </>
              ) : null}
            </div>
          );
        })}
      </div>

      {companyAdmins.length ? (
        <>
          <h2 className="mt-8 text-[19px] font-extrabold">{companyName} admins</h2>
          <p className="mt-1 text-[14px] text-muted">Company admins can open and manage every project.</p>
          <div className="mt-2.5 flex flex-col rounded-card-lg border border-line-soft bg-cream px-4">
            {companyAdmins.map((p) => (
              <div key={p.user_id} className="flex items-center gap-3 border-b border-[#EEE9DF] py-3 last:border-b-0">
                <span className="min-w-0 grow truncate text-base font-bold">{p.email}{p.is_me ? " (you)" : ""}</span>
                <span className="shrink-0 rounded-full bg-indigo-tint px-3 py-1 text-[13px] font-bold text-indigo-dark">Company admin</span>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {invites.length ? (
        <>
          <h2 className="mt-8 text-[19px] font-extrabold">Invited, not signed in yet</h2>
          <div className="mt-2.5 flex flex-col rounded-card-lg border border-line-soft bg-cream px-4">
            {invites.map((i) => (
              <div key={i.id} className="flex items-center gap-3 border-b border-[#EEE9DF] py-3 last:border-b-0">
                <span className="flex min-w-0 grow flex-col">
                  <span className="truncate text-base font-bold">{i.email}</span>
                  <span className="text-[13px] text-muted">{ROLE_LABEL[i.role]}</span>
                </span>
                {admin ? (
                  <button type="button" onClick={() => cancelInvite(i)} className="h-11 rounded-full px-3 text-sm font-bold text-muted hover:text-ink">
                    Cancel invite
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}
