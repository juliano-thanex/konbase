"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { CompanyRole, Role } from "@/lib/roles";
import { ErrorText } from "@/components/ui";
import { ButtonDots } from "@/components/loading-logo";
import type { NavProject } from "@/lib/nav";

/** is_owner: the one person who owns the company. They stay in it until they hand it over. */
export type TeamPerson = { user_id: string; email: string; role: CompanyRole; is_me: boolean; is_owner: boolean };
export type Access = { project_id: string; user_id: string; role: Role };
export type TeamInvite = { id: string; email: string; role: CompanyRole; created_at: string; projects: { project_id: string; role: Role }[] };

/**
 * Three levels, in plain words. Admin is a company admin (every project).
 * Can mark and Can view apply to the projects ticked for that person.
 */
type Level = "admin" | "member" | "viewer";
const LEVELS: Level[] = ["member", "viewer", "admin"];
const LEVEL: Record<Level, { label: string; hint: string }> = {
  member: { label: "Can mark", hint: "Adds marks, photos and files" },
  viewer: { label: "Can view", hint: "Looks only, changes nothing" },
  admin: { label: "Admin", hint: "Every project, and can invite people" },
};
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
const asLevel = (r: Role): Level => (r === "viewer" ? "viewer" : "member");

export function TeamView({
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
  people: TeamPerson[];
  access: Access[];
  invites: TeamInvite[];
}) {
  const router = useRouter();
  const [name, setName] = useState(companyName);
  const [renaming, setRenaming] = useState(false);
  const [people, setPeople] = useState(initialPeople);
  const [access, setAccess] = useState(initialAccess);
  const [invites, setInvites] = useState(initialInvites);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const admins = people.filter((p) => p.role === "admin").length;
  const projectName = (pid: string) => projects.find((p) => p.id === pid)?.name ?? "";
  const accessOf = (uid: string) => access.filter((a) => a.user_id === uid && projects.some((p) => p.id === a.project_id));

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

  async function cancelInvite(i: TeamInvite) {
    setError(null);
    const supabase = createClient();
    const { error: e } = await supabase.from("company_invites").delete().eq("id", i.id);
    if (e) return setError("Could not cancel the invite. Try again.");
    if (projects.length) await supabase.from("project_invites").delete().eq("email", i.email).in("project_id", projects.map((p) => p.id));
    setInvites((list) => list.filter((x) => x.id !== i.id));
  }

  return (
    <>
      <h1 className="mt-[22px] text-[32px] font-extrabold tracking-[-0.8px]">Team</h1>
      {renaming ? (
        <form onSubmit={rename} className="mt-2 flex flex-wrap items-center gap-2">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Company name"
            className="h-12 min-w-0 grow rounded-full border-2 border-indigo bg-white px-4 text-base font-bold outline-none"
          />
          <button type="submit" className="h-12 rounded-full bg-indigo px-5 text-base font-bold text-white hover:bg-indigo-dark">Save</button>
          <button type="button" onClick={() => { setName(companyName); setRenaming(false); }} className="h-12 rounded-full px-3 text-base font-bold text-muted hover:text-ink">Cancel</button>
        </form>
      ) : (
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-base text-muted">
          Everyone at {name}, and the projects they can open.
          <button type="button" onClick={() => setRenaming(true)} className="min-h-11 text-[15px] font-bold text-indigo hover:text-indigo-dark">
            Rename company
          </button>
        </p>
      )}

      <InviteCard
        companyId={companyId}
        companyName={name}
        projects={projects}
        people={people}
        onInvited={(i) => setInvites((list) => [...list.filter((x) => x.email !== i.email), i])}
      />

      {error ? <ErrorText>{error}</ErrorText> : null}

      <h2 className="mt-9 text-[22px] font-extrabold">Your team</h2>
      <div className="mt-3 flex flex-col gap-2.5">
        {people.map((p) => p.is_owner ? (
          <OwnerCard
            key={p.user_id}
            person={p}
            others={people.filter((x) => !x.is_owner)}
            companyId={companyId}
            companyName={name}
            open={editing === p.user_id}
            onOpen={() => setEditing(editing === p.user_id ? null : p.user_id)}
            onTransferred={() => {
              setEditing(null);
              router.refresh();
            }}
          />
        ) : (
          <PersonCard
            key={p.user_id}
            person={p}
            access={accessOf(p.user_id)}
            projects={projects}
            projectName={projectName}
            onlyAdmin={p.role === "admin" && admins <= 1}
            open={editing === p.user_id}
            onOpen={() => setEditing(editing === p.user_id ? null : p.user_id)}
            onSaved={(role, rows) => {
              setPeople((list) => list.map((x) => (x.user_id === p.user_id ? { ...x, role } : x)));
              setAccess((list) => [...list.filter((a) => a.user_id !== p.user_id), ...rows]);
              setEditing(null);
              if (p.is_me) router.refresh();
            }}
            onRemoved={() => {
              if (p.is_me) return router.replace("/projects");
              setPeople((list) => list.filter((x) => x.user_id !== p.user_id));
              setAccess((list) => list.filter((a) => a.user_id !== p.user_id));
              setEditing(null);
            }}
            companyId={companyId}
            companyName={name}
          />
        ))}
        {invites.map((i) => (
          <div key={i.id} className="flex flex-wrap items-center gap-3 rounded-[22px] border-2 border-dashed border-line bg-cream px-4 py-3.5">
            <Avatar email={i.email} waiting />
            <span className="flex min-w-0 grow flex-col">
              <span className="truncate text-[17px] font-bold">{i.email}</span>
              <span className="text-[14px] text-muted">
                {i.role === "admin" ? <Summary level="admin" /> : <Summary rows={i.projects} projectName={projectName} />}
              </span>
              <span className="mt-1 w-fit rounded-full bg-orange-tint px-2.5 py-0.5 text-xs font-extrabold text-orange-dark">Invite sent, not signed in yet</span>
            </span>
            <button type="button" onClick={() => cancelInvite(i)} className="h-11 shrink-0 rounded-full border-2 border-line px-4 text-sm font-bold hover:border-indigo">
              Cancel invite
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

/**
 * The Owner's card. Others just see who owns the company. The Owner can hand it to someone in the team;
 * they then stay as an admin and can leave if they want.
 */
function OwnerCard({
  person, others, companyId, companyName, open, onOpen, onTransferred,
}: {
  person: TeamPerson;
  others: TeamPerson[];
  companyId: string;
  companyName: string;
  open: boolean;
  onOpen: () => void;
  onTransferred: () => void;
}) {
  const [to, setTo] = useState<TeamPerson | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function transfer() {
    if (!to) return;
    setBusy(true);
    setError(null);
    const { error: e } = await createClient().rpc("transfer_company", { p_company_id: companyId, p_new_owner: to.user_id });
    setBusy(false);
    if (e) return setError("Could not transfer the company. Try again.");
    onTransferred();
  }

  return (
    <div className={`rounded-[22px] border-2 bg-cream px-4 py-3.5 ${open ? "border-indigo" : "border-line-soft"}`}>
      <div className="flex items-center gap-3">
        <Avatar email={person.email} />
        <span className="flex min-w-0 grow flex-col">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[17px] font-bold">{person.email}{person.is_me ? " (you)" : ""}</span>
            <span className="shrink-0 rounded-full bg-indigo px-2.5 py-0.5 text-xs font-extrabold text-white">Owner</span>
          </span>
          <span className="text-[14px] text-muted">Owns {companyName}, on every project</span>
        </span>
        {person.is_me ? (
          <button type="button" aria-expanded={open} onClick={() => { setTo(null); setError(null); onOpen(); }} className="h-11 shrink-0 rounded-full border-2 border-line bg-white px-4 text-sm font-bold hover:border-indigo">
            {open ? "Close" : "Transfer"}
          </button>
        ) : null}
      </div>

      {open && person.is_me ? (
        <div className="mt-3.5 border-t border-line-soft pt-3.5">
          <span className="block text-base font-extrabold">Transfer the company</span>
          <span className="mt-0.5 block text-[14px] text-muted">
            Only you can do this. The new owner gets {companyName} and every project. You stay an admin, and can leave after.
          </span>
          {others.length ? (
            <>
              <span className="mt-4 block text-base font-extrabold">Who should own it?</span>
              <div className="mt-2 flex flex-col gap-2">
                {others.map((p) => (
                  <button
                    key={p.user_id}
                    type="button"
                    aria-pressed={to?.user_id === p.user_id}
                    onClick={() => setTo(p)}
                    className={`flex min-h-[52px] items-center gap-3 rounded-[18px] border-2 px-3.5 text-left ${to?.user_id === p.user_id ? "border-indigo bg-indigo-tint" : "border-line bg-white hover:border-indigo"}`}
                  >
                    <Avatar email={p.email} />
                    <span className="min-w-0 grow truncate text-base font-bold">{p.email}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p className="mt-3 text-[15px] text-muted">Invite someone first. You can only hand the company to someone in the team.</p>
          )}
          {to ? (
            <div className="mt-3 rounded-[18px] border-2 border-orange bg-orange-tint p-4">
              <p className="text-base font-extrabold">Make {to.email} the owner?</p>
              <p className="mt-1 text-[15px]">Only they can undo it, by handing it back.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={transfer} disabled={busy} className="flex h-12 grow items-center justify-center gap-2 rounded-full bg-orange-dark px-5 text-base font-bold text-white disabled:opacity-60 sm:grow-0">
                  {busy ? <ButtonDots /> : null}
                  Yes, make them owner
                </button>
                <button type="button" onClick={() => setTo(null)} className="h-12 grow rounded-full border-2 border-line bg-white px-5 text-base font-bold hover:border-indigo sm:grow-0">
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
          {error ? <ErrorText>{error}</ErrorText> : null}
        </div>
      ) : null}
    </div>
  );
}

/** "Admin on every project" or "Can mark: A, B · Can view: C". */
function Summary({ level, rows = [], projectName }: { level?: Level; rows?: { project_id: string; role: Role }[]; projectName?: (id: string) => string }) {
  if (level === "admin") return <>Admin, on every project</>;
  if (!rows.length) return <>No projects yet</>;
  const groups = (["member", "viewer"] as Level[])
    .map((l) => ({ l, names: rows.filter((r) => asLevel(r.role) === l).map((r) => projectName!(r.project_id)).filter(Boolean) }))
    .filter((g) => g.names.length);
  return (
    <>
      {groups.map((g, i) => (
        <span key={g.l}>
          {i ? " · " : ""}
          <b className="font-bold text-ink">{LEVEL[g.l].label}</b> on {g.names.join(", ")}
        </span>
      ))}
    </>
  );
}

function Avatar({ email, waiting = false }: { email: string; waiting?: boolean }) {
  return (
    <span className={`flex size-11 shrink-0 items-center justify-center rounded-full text-lg font-extrabold uppercase ${waiting ? "bg-line-soft text-muted" : "bg-indigo-tint text-indigo-dark"}`} aria-hidden="true">
      {email.charAt(0)}
    </span>
  );
}

/** The three levels as big buttons. */
function LevelPicker({ value, onChange, disabled = [] }: { value: Level; onChange: (l: Level) => void; disabled?: Level[] }) {
  return (
    <div className="mt-2 grid gap-2 sm:grid-cols-3">
      {LEVELS.map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={value === l}
          disabled={disabled.includes(l)}
          onClick={() => onChange(l)}
          className={`flex min-h-[68px] flex-col justify-center rounded-[20px] border-2 px-4 py-2 text-left disabled:opacity-40 ${value === l ? "border-indigo bg-indigo-tint" : "border-line bg-white hover:border-indigo"}`}
        >
          <span className="text-base font-bold">{LEVEL[l].label}</span>
          <span className="text-[13px] leading-snug text-muted">{LEVEL[l].hint}</span>
        </button>
      ))}
    </div>
  );
}

/** "All projects" plus a tick per project. */
function ProjectPicker({ projects, value, onChange }: { projects: NavProject[]; value: string[]; onChange: (ids: string[]) => void }) {
  const all = projects.length > 0 && projects.every((p) => value.includes(p.id));
  const row = (checked: boolean, label: ReactNode, onClick: () => void, strong = false) => (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onClick}
      className={`flex min-h-14 w-full items-center gap-3 border-b border-[#EEE9DF] px-4 text-left last:border-b-0 ${strong ? "font-extrabold" : "font-semibold"}`}
    >
      <span className={`flex size-6 shrink-0 items-center justify-center rounded-md border-2 ${checked ? "border-indigo bg-indigo text-white" : "border-line bg-white"}`}>
        {checked ? (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
        ) : null}
      </span>
      <span className="min-w-0 truncate text-base">{label}</span>
    </button>
  );
  if (!projects.length) return <p className="mt-2 text-[15px] text-muted">No projects yet. You can add them to projects later.</p>;
  return (
    <div className="mt-2 flex flex-col overflow-hidden rounded-[20px] border-2 border-line bg-white">
      {projects.length > 1 ? row(all, "All projects", () => onChange(all ? [] : projects.map((p) => p.id)), true) : null}
      {projects.map((p) =>
        row(value.includes(p.id), p.name, () => onChange(value.includes(p.id) ? value.filter((x) => x !== p.id) : [...value, p.id])),
      )}
    </div>
  );
}

const step = (n: number, text: string) => (
  <span className="mt-5 flex items-center gap-2.5 text-[17px] font-extrabold">
    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-indigo text-sm font-extrabold text-white">{n}</span>
    {text}
  </span>
);

function InviteCard({
  companyId,
  companyName,
  projects,
  people,
  onInvited,
}: {
  companyId: string;
  companyName: string;
  projects: NavProject[];
  people: TeamPerson[];
  onInvited: (i: TeamInvite) => void;
}) {
  const [email, setEmail] = useState("");
  const [level, setLevel] = useState<Level>("member");
  const [picked, setPicked] = useState<string[]>(() => projects.map((p) => p.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSent(null);
    const clean = email.trim().toLowerCase();
    if (!isEmail(clean)) return setError("Type their email, like name@company.co.uk");
    if (people.some((p) => p.email.toLowerCase() === clean)) return setError("They are already in your team. Use Change next to their name.");
    if (level !== "admin" && projects.length && !picked.length) return setError("Tick at least one project.");
    setBusy(true);
    const supabase = createClient();
    const { data: claims } = await supabase.auth.getClaims();
    const uid = claims?.claims?.sub;
    const rows = level === "admin" ? [] : picked.map((project_id) => ({ project_id, email: clean, role: level as Role, invited_by: uid }));
    const { data, error: e1 } = await supabase
      .from("company_invites")
      .upsert({ company_id: companyId, email: clean, role: level === "admin" ? "admin" : "member", invited_by: uid }, { onConflict: "company_id,email" })
      .select("id, email, role, created_at")
      .single();
    let e2 = null;
    if (!e1 && projects.length) {
      await supabase.from("project_invites").delete().eq("email", clean).in("project_id", projects.map((p) => p.id));
      if (rows.length) ({ error: e2 } = await supabase.from("project_invites").insert(rows));
    }
    if (e1 || e2 || !data) {
      setBusy(false);
      return setError("Could not send the invite. Check your signal and try again.");
    }
    // The sign-in email doubles as the invite: signing in with this address joins them up.
    const { error: e3 } = await supabase.auth.signInWithOtp({
      email: clean,
      // invited_to is shown in the invite email (Supabase "Confirm signup" template, supabase/templates/invite.html).
      options: { emailRedirectTo: `${window.location.origin}/auth/confirm`, shouldCreateUser: true, data: { invited_to: companyName } },
    });
    setBusy(false);
    onInvited({ ...(data as Omit<TeamInvite, "projects">), projects: rows.map((r) => ({ project_id: r.project_id, role: r.role })) });
    setEmail("");
    setSent(
      e3
        ? `${clean} is added, but the email did not send. Ask them to sign in at konbase.com with this email.`
        : `Done. ${clean} gets an email now. One tap on Join and they are in ${companyName}.`,
    );
  }

  return (
    <form onSubmit={send} noValidate className="mt-6 flex flex-col rounded-card-lg border border-line-soft bg-cream p-4 lg:p-6">
      <span className="text-[22px] font-extrabold">Invite someone</span>
      {step(1, "Their email")}
      <input
        type="email"
        inputMode="email"
        autoComplete="off"
        aria-label="Their email"
        placeholder="name@company.co.uk"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="mt-2 h-14 rounded-full border-2 border-line bg-white px-5 text-[17px] outline-none focus:border-indigo"
      />
      {step(2, "What can they do?")}
      <LevelPicker value={level} onChange={setLevel} />
      {level !== "admin" ? (
        <>
          {step(3, "Which projects?")}
          <ProjectPicker projects={projects} value={picked} onChange={setPicked} />
        </>
      ) : null}
      <button type="submit" disabled={busy} className="mt-6 flex h-btn items-center justify-center gap-2 rounded-full bg-indigo text-[17px] font-bold text-white hover:bg-indigo-dark disabled:opacity-60">
        {busy ? <ButtonDots /> : null}
        {busy ? "Sending" : "Send invite"}
      </button>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {sent ? <p role="status" className="mt-3 rounded-card border border-green bg-green-tint px-4 py-3 text-[15px] text-green-dark">{sent}</p> : null}
    </form>
  );
}

function PersonCard({
  person,
  access,
  projects,
  projectName,
  onlyAdmin,
  open,
  onOpen,
  onSaved,
  onRemoved,
  companyId,
  companyName,
}: {
  person: TeamPerson;
  access: Access[];
  projects: NavProject[];
  projectName: (id: string) => string;
  onlyAdmin: boolean;
  open: boolean;
  onOpen: () => void;
  onSaved: (role: CompanyRole, rows: Access[]) => void;
  onRemoved: () => void;
  companyId: string;
  companyName: string;
}) {
  const startLevel: Level = person.role === "admin" ? "admin" : access.some((a) => a.role !== "viewer") || !access.length ? "member" : "viewer";
  const [level, setLevel] = useState<Level>(startLevel);
  const [picked, setPicked] = useState<string[]>(access.map((a) => a.project_id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Asked on the card itself, not with a browser pop-up (home screen apps and some browsers block those).
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const mixed = person.role !== "admin" && new Set(access.map((a) => asLevel(a.role))).size > 1;

  function toggle() {
    setLevel(startLevel);
    setPicked(access.map((a) => a.project_id));
    setError(null);
    setConfirming(false);
    onOpen();
  }

  async function save() {
    setError(null);
    if (level !== "admin" && projects.length && !picked.length) return setError("Tick at least one project, or use Remove from team.");
    setBusy(true);
    const supabase = createClient();
    const role: CompanyRole = level === "admin" ? "admin" : "member";
    if (role !== person.role) {
      const { error: e } = await supabase.from("company_members").update({ role }).eq("company_id", companyId).eq("user_id", person.user_id);
      if (e) {
        setBusy(false);
        return setError(e.message.includes("at least one admin") ? "Your team needs at least one admin. Make someone else an admin first." : "Could not save. Try again.");
      }
    }
    let rows: Access[] = access;
    if (level !== "admin") {
      const want = picked.map((project_id) => ({ project_id, user_id: person.user_id, role: level as Role }));
      const drop = access.filter((a) => !picked.includes(a.project_id)).map((a) => a.project_id);
      const res = await Promise.all([
        drop.length ? supabase.from("project_members").delete().eq("user_id", person.user_id).in("project_id", drop) : Promise.resolve({ error: null }),
        want.length ? supabase.from("project_members").upsert(want, { onConflict: "project_id,user_id" }) : Promise.resolve({ error: null }),
      ]);
      if (res.some((r) => r.error)) {
        setBusy(false);
        return setError("Could not save every project. Try again.");
      }
      rows = want;
    }
    setBusy(false);
    onSaved(role, rows);
  }

  async function remove() {
    setError(null);
    setRemoving(true);
    const { error: e } = await createClient().from("company_members").delete().eq("company_id", companyId).eq("user_id", person.user_id);
    setRemoving(false);
    if (e) {
      setConfirming(false);
      return setError(e.message.includes("owner stays") ? "The owner stays in the company. Transfer the company first." : e.message.includes("at least one admin") ? "Your team needs at least one admin. Make someone else an admin first." : "Could not remove them. Try again.");
    }
    onRemoved();
  }

  return (
    <div className={`rounded-[22px] border-2 bg-cream px-4 py-3.5 ${open ? "border-indigo" : "border-line-soft"}`}>
      <div className="flex items-center gap-3">
        <Avatar email={person.email} />
        <span className="flex min-w-0 grow flex-col">
          <span className="truncate text-[17px] font-bold">{person.email}{person.is_me ? " (you)" : ""}</span>
          <span className="text-[14px] text-muted">
            {person.role === "admin" ? <Summary level="admin" /> : <Summary rows={access} projectName={projectName} />}
          </span>
        </span>
        <button type="button" aria-expanded={open} onClick={toggle} className="h-11 shrink-0 rounded-full border-2 border-line bg-white px-4 text-sm font-bold hover:border-indigo">
          {open ? "Close" : "Change"}
        </button>
      </div>

      {open ? (
        <div className="mt-3 border-t border-[#EEE9DF] pt-1">
          <span className="mt-3 block text-base font-extrabold">What can they do?</span>
          <LevelPicker value={level} onChange={setLevel} disabled={onlyAdmin ? ["member", "viewer"] : []} />
          {onlyAdmin ? <p className="mt-2 text-[14px] text-muted">{person.is_me ? "You are" : "They are"} the only admin, so {person.is_me ? "you stay" : "they stay"} admin.</p> : null}
          {mixed && level !== "admin" ? <p className="mt-2 text-[14px] text-muted">Saving gives them the same access on every ticked project.</p> : null}
          {level !== "admin" ? (
            <>
              <span className="mt-4 block text-base font-extrabold">Which projects?</span>
              <ProjectPicker projects={projects} value={picked} onChange={setPicked} />
            </>
          ) : null}
          {error ? <ErrorText>{error}</ErrorText> : null}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={save} disabled={busy} className="flex h-12 grow items-center justify-center gap-2 rounded-full bg-indigo px-6 text-base font-bold text-white hover:bg-indigo-dark disabled:opacity-60 sm:grow-0">
              {busy ? <ButtonDots /> : null}
              Save
            </button>
            <span className="grow" />
            <button type="button" disabled={onlyAdmin || confirming} onClick={() => setConfirming(true)} className="h-12 rounded-full px-4 text-[15px] font-bold text-orange-dark hover:text-ink disabled:opacity-40">
              {person.is_me ? "Leave the team" : "Remove from team"}
            </button>
          </div>
          {confirming ? (
            <div className="mt-3 rounded-[18px] border-2 border-orange bg-orange-tint p-4">
              <p className="text-base font-extrabold">{person.is_me ? `Leave ${companyName}?` : `Remove ${person.email}?`}</p>
              <p className="mt-1 text-[15px]">
                {person.is_me ? "You lose every project in it." : `They can no longer open any ${companyName} project. Their marks and photos stay.`}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={remove} disabled={removing} className="flex h-12 grow items-center justify-center gap-2 rounded-full bg-orange-dark px-5 text-base font-bold text-white disabled:opacity-60 sm:grow-0">
                  {removing ? <ButtonDots /> : null}
                  {person.is_me ? "Yes, leave" : "Yes, remove"}
                </button>
                <button type="button" onClick={() => setConfirming(false)} className="h-12 grow rounded-full border-2 border-line bg-white px-5 text-base font-bold hover:border-indigo sm:grow-0">
                  {person.is_me ? "Stay" : "Keep them"}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
