"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { CompanyRole, Role } from "@/lib/roles";
import { ErrorText } from "@/components/ui";
import { ButtonDots } from "@/components/loading-logo";
import type { NavProject } from "@/lib/nav";

/** is_owner: the one person who owns the company. They stay in it until they hand it over. */
export type TeamPerson = { user_id: string; email: string; full_name: string | null; role: CompanyRole; is_me: boolean; is_owner: boolean };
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
  /** One level per person: Owner, Admin, or Can mark / Can view on their projects. */
  const levelOf = (p: TeamPerson): Level | "owner" =>
    p.is_owner ? "owner" : p.role === "admin" ? "admin" : accessOf(p.user_id).some((a) => a.role !== "viewer") ? "member" : accessOf(p.user_id).length ? "viewer" : "member";
  const levelText = (p: TeamPerson) => {
    const l = levelOf(p);
    if (l === "owner") return "Owner";
    if (l === "admin") return "Admin";
    const n = accessOf(p.user_id).length;
    return n ? `${LEVEL[l].label} · ${n === 1 ? "1 project" : `${n} projects`}` : "No projects yet";
  };
  const open = people.find((p) => p.user_id === editing) ?? null;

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
        {people.map((p) => (
          <div key={p.user_id} className="flex items-center gap-3 rounded-[22px] border-2 border-line-soft bg-cream px-4 py-3">
            <Avatar email={p.email} name={p.full_name} />
            <span className="flex min-w-0 grow flex-col">
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate text-[17px] font-extrabold">{p.full_name ?? p.email}{p.is_me ? " (you)" : ""}</span>
              </span>
              {p.full_name ? <span className="truncate text-[14px] text-muted">{p.email}</span> : null}
              <LevelTag text={levelText(p)} owner={p.is_owner} />
            </span>
            <button type="button" onClick={() => setEditing(p.user_id)} className="h-11 shrink-0 rounded-full border-2 border-line bg-white px-4 text-sm font-bold hover:border-indigo">
              Manage
            </button>
          </div>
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

      {open ? (
        <PersonSheet
          key={open.user_id}
          person={open}
          others={people.filter((x) => x.user_id !== open.user_id)}
          access={accessOf(open.user_id)}
          level={levelOf(open)}
          projects={projects}
          projectName={projectName}
          onlyAdmin={open.role === "admin" && admins <= 1}
          companyId={companyId}
          companyName={name}
          onClose={() => setEditing(null)}
          onRole={(role) => setPeople((list) => list.map((x) => (x.user_id === open.user_id ? { ...x, role } : x)))}
          onAccess={(rows) => setAccess((list) => [...list.filter((a) => a.user_id !== open.user_id), ...rows])}
          onRemoved={() => {
            if (open.is_me) return router.replace("/projects");
            setPeople((list) => list.filter((x) => x.user_id !== open.user_id));
            setAccess((list) => list.filter((a) => a.user_id !== open.user_id));
            setEditing(null);
          }}
          onTransferred={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      ) : null}
    </>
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

function Avatar({ email, name = null, waiting = false, big = false }: { email: string; name?: string | null; waiting?: boolean; big?: boolean }) {
  const initials = name ? name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("") : email.charAt(0);
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full font-extrabold uppercase ${big ? "size-14 text-xl" : "size-11 text-base"} ${waiting ? "bg-line-soft text-muted" : "bg-indigo-tint text-indigo-dark"}`} aria-hidden="true">
      {initials}
    </span>
  );
}

function LevelTag({ text, owner }: { text: string; owner: boolean }) {
  return (
    <span className={`mt-1 w-fit rounded-full px-2.5 py-0.5 text-xs font-extrabold ${owner ? "bg-indigo text-white" : "bg-[#ECE7DC] text-ink"}`}>{text}</span>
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

/**
 * Everything about one person, in one card: their permission, their projects, and removing them.
 * The Owner's own card also hands the company over.
 */
function PersonSheet({
  person, others, access, level, projects, projectName, onlyAdmin, companyId, companyName,
  onClose, onRole, onAccess, onRemoved, onTransferred,
}: {
  person: TeamPerson;
  others: TeamPerson[];
  access: Access[];
  level: Level | "owner";
  projects: NavProject[];
  projectName: (id: string) => string;
  onlyAdmin: boolean;
  companyId: string;
  companyName: string;
  onClose: () => void;
  onRole: (role: CompanyRole) => void;
  onAccess: (rows: Access[]) => void;
  onRemoved: () => void;
  onTransferred: () => void;
}) {
  const [changing, setChanging] = useState(false);
  const [pick, setPick] = useState<Level>(level === "owner" ? "admin" : level);
  const [adding, setAdding] = useState(false);
  const [dropping, setDropping] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [transferTo, setTransferTo] = useState<TeamPerson | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const everyProject = level === "owner" || level === "admin";
  const projectRole: Role = level === "viewer" ? "viewer" : "member";
  const notOn = projects.filter((p) => !access.some((a) => a.project_id === p.id));
  const who = person.is_me ? "you" : person.full_name?.split(" ")[0] ?? "them";

  // Close with Escape, like the other pop-ups.
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const fail = (msg: string) => {
    setBusy(false);
    setError(msg);
  };

  async function saveLevel() {
    setError(null);
    setBusy(true);
    const supabase = createClient();
    const role: CompanyRole = pick === "admin" ? "admin" : "member";
    if (role !== person.role) {
      const { error: e } = await supabase.from("company_members").update({ role }).eq("company_id", companyId).eq("user_id", person.user_id);
      if (e) return fail(e.message.includes("at least one admin") ? "Your team needs at least one admin. Make someone else an admin first." : "Could not save. Try again.");
      onRole(role);
    }
    if (pick !== "admin" && access.length) {
      const rows = access.map((a) => ({ ...a, role: pick as Role }));
      const { error: e } = await supabase.from("project_members").upsert(rows, { onConflict: "project_id,user_id" });
      if (e) return fail("Could not save every project. Try again.");
      onAccess(rows);
    }
    setBusy(false);
    setChanging(false);
  }

  async function addTo(projectId: string) {
    setError(null);
    setBusy(true);
    const row = { project_id: projectId, user_id: person.user_id, role: projectRole };
    const { error: e } = await createClient().from("project_members").upsert(row, { onConflict: "project_id,user_id" });
    if (e) return fail("Could not add them. Try again.");
    onAccess([...access, row]);
    setBusy(false);
    setAdding(false);
  }

  async function dropFrom(projectId: string) {
    setError(null);
    setBusy(true);
    const { error: e } = await createClient().from("project_members").delete().eq("project_id", projectId).eq("user_id", person.user_id);
    if (e) return fail("Could not remove them from the project. Try again.");
    onAccess(access.filter((a) => a.project_id !== projectId));
    setBusy(false);
    setDropping(null);
  }

  async function removeFromCompany() {
    setError(null);
    setBusy(true);
    const { error: e } = await createClient().from("company_members").delete().eq("company_id", companyId).eq("user_id", person.user_id);
    if (e) {
      setConfirmRemove(false);
      return fail(e.message.includes("at least one admin") ? "Your team needs at least one admin. Make someone else an admin first." : "Could not remove them. Try again.");
    }
    onRemoved();
  }

  async function transfer() {
    if (!transferTo) return;
    setError(null);
    setBusy(true);
    const { error: e } = await createClient().rpc("transfer_company", { p_company_id: companyId, p_new_owner: transferTo.user_id });
    if (e) return fail("Could not transfer the company. Try again.");
    onTransferred();
  }

  const section = "mt-3 rounded-[20px] border border-line-soft bg-white p-4";
  const title = "text-[13px] font-extrabold tracking-[0.4px] text-muted uppercase";
  const smallBtn = "h-11 shrink-0 rounded-full border-2 border-line bg-white px-4 text-sm font-bold hover:border-indigo";
  const confirmBox = (heading: string, body: string, yes: string, onYes: () => void, onNo: () => void) => (
    <div className="mt-3 rounded-[18px] border-2 border-orange bg-orange-tint p-4">
      <p className="text-base font-extrabold">{heading}</p>
      <p className="mt-1 text-[15px]">{body}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={onYes} disabled={busy} className="flex h-12 grow items-center justify-center gap-2 rounded-full bg-orange-dark px-5 text-base font-bold text-white disabled:opacity-60 sm:grow-0">
          {busy ? <ButtonDots /> : null}
          {yes}
        </button>
        <button type="button" onClick={onNo} className="h-12 grow rounded-full border-2 border-line bg-white px-5 text-base font-bold hover:border-indigo sm:grow-0">
          Cancel
        </button>
      </div>
    </div>
  );

  return (
    <>
      <div className="fixed inset-0 z-40 bg-ink/40" aria-hidden="true" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={person.full_name ?? person.email}
        className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-[28px] bg-cream px-5 pt-3 pb-[max(env(safe-area-inset-bottom),24px)] shadow-[0_-12px_32px_rgba(26,25,23,0.18)] lg:inset-auto lg:top-1/2 lg:left-1/2 lg:w-[560px] lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-[28px] lg:px-7 lg:py-6"
      >
        <span className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-line lg:hidden" aria-hidden="true" />
        {/* Who */}
        <div className="flex items-start gap-3.5">
          <Avatar email={person.email} name={person.full_name} big />
          <span className="flex min-w-0 grow flex-col">
            <span className="truncate text-[22px] leading-tight font-extrabold">{person.full_name ?? "Name not set yet"}{person.is_me ? " (you)" : ""}</span>
            <span className="truncate text-[15px] text-muted">{person.email}</span>
          </span>
          <button type="button" aria-label="Close" onClick={onClose} className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-paper">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>

        {/* Permission */}
        <section className={`${section} mt-5`}>
          <div className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 flex-col">
              <span className={title}>Permission</span>
              <span className="mt-1 text-lg font-extrabold">{level === "owner" ? "Owner" : LEVEL[level].label}</span>
              <span className="text-[14px] text-muted">{level === "owner" ? `Owns ${companyName}. Everything an admin can do.` : LEVEL[level].hint}</span>
            </span>
            {level !== "owner" && !changing ? (
              <button type="button" onClick={() => { setPick(level); setChanging(true); }} className={smallBtn}>Change</button>
            ) : null}
          </div>
          {changing ? (
            <>
              <LevelPicker value={pick} onChange={setPick} disabled={onlyAdmin ? ["member", "viewer"] : []} />
              {onlyAdmin ? <p className="mt-2 text-[14px] text-muted">{person.is_me ? "You are" : "They are"} the only admin, so {person.is_me ? "you stay" : "they stay"} admin.</p> : null}
              {pick !== "admin" && !access.length ? <p className="mt-2 text-[14px] text-muted">Add {who} to a project below so they can open it.</p> : null}
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={saveLevel} disabled={busy} className="flex h-12 grow items-center justify-center gap-2 rounded-full bg-indigo px-6 text-base font-bold text-white hover:bg-indigo-dark disabled:opacity-60 sm:grow-0">
                  {busy ? <ButtonDots /> : null}
                  Save
                </button>
                <button type="button" onClick={() => setChanging(false)} className="h-12 rounded-full px-4 text-base font-bold text-muted hover:text-ink">Cancel</button>
              </div>
            </>
          ) : null}
        </section>

        {/* Projects */}
        <section className={section}>
          <span className={title}>Projects</span>
          {everyProject ? (
            <p className="mt-1 text-base font-semibold">Every project in {companyName}</p>
          ) : (
            <>
              {access.length ? (
                <div className="mt-1 flex flex-col">
                  {access.map((a) => (
                    <div key={a.project_id} className="border-b border-[#EEE9DF] py-2 last:border-b-0">
                      <div className="flex min-h-11 items-center justify-between gap-3">
                        <span className="min-w-0 truncate text-base font-bold">{projectName(a.project_id)}</span>
                        <button type="button" onClick={() => setDropping(dropping === a.project_id ? null : a.project_id)} className="h-11 shrink-0 rounded-full px-3 text-sm font-bold text-orange-dark hover:text-ink">
                          Remove
                        </button>
                      </div>
                      {dropping === a.project_id
                        ? confirmBox(`Remove from ${projectName(a.project_id)}?`, `${person.is_me ? "You" : "They"} can no longer open it. Their marks stay.`, "Yes, remove", () => dropFrom(a.project_id), () => setDropping(null))
                        : null}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-1 text-[15px] text-muted">Not on any project yet.</p>
              )}
              {notOn.length ? (
                adding ? (
                  <div className="mt-3 flex flex-col gap-2">
                    <span className="text-[15px] font-bold">Add to which project? They get {LEVEL[projectRole === "viewer" ? "viewer" : "member"].label}.</span>
                    {notOn.map((p) => (
                      <button key={p.id} type="button" disabled={busy} onClick={() => addTo(p.id)} className="flex min-h-[52px] items-center justify-between gap-2 rounded-[18px] border-2 border-line bg-white px-4 text-left text-base font-bold hover:border-indigo disabled:opacity-60">
                        <span className="truncate">{p.name}</span>
                        <span className="text-indigo">+ Add</span>
                      </button>
                    ))}
                    <button type="button" onClick={() => setAdding(false)} className="h-11 self-start text-[15px] font-bold text-muted hover:text-ink">Cancel</button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setAdding(true)} className="mt-2 h-11 text-[15px] font-bold text-indigo hover:text-indigo-dark">+ Add to a project</button>
                )
              ) : null}
            </>
          )}
        </section>

        {/* Owner: hand the company over */}
        {level === "owner" && person.is_me ? (
          <section className={section}>
            <span className={title}>Transfer the company</span>
            <p className="mt-1 text-[15px] text-muted">Only you can do this. The new owner gets {companyName} and every project. You stay an admin, and can leave after.</p>
            {others.length ? (
              <div className="mt-3 flex flex-col gap-2">
                {others.map((p) => (
                  <button
                    key={p.user_id}
                    type="button"
                    aria-pressed={transferTo?.user_id === p.user_id}
                    onClick={() => setTransferTo(p)}
                    className={`flex min-h-[56px] items-center gap-3 rounded-[18px] border-2 px-3.5 text-left ${transferTo?.user_id === p.user_id ? "border-indigo bg-indigo-tint" : "border-line bg-white hover:border-indigo"}`}
                  >
                    <Avatar email={p.email} name={p.full_name} />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-base font-bold">{p.full_name ?? p.email}</span>
                      {p.full_name ? <span className="truncate text-[13px] text-muted">{p.email}</span> : null}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-[15px] text-muted">Invite someone first. You can only hand the company to someone in the team.</p>
            )}
            {transferTo
              ? confirmBox(`Make ${transferTo.full_name ?? transferTo.email} the owner?`, "Only they can undo it, by handing it back.", "Yes, make them owner", transfer, () => setTransferTo(null))
              : null}
          </section>
        ) : null}

        {/* Remove from the company (never the Owner) */}
        {level !== "owner" ? (
          confirmRemove ? (
            confirmBox(
              person.is_me ? `Leave ${companyName}?` : `Remove ${person.full_name ?? person.email} from ${companyName}?`,
              person.is_me ? "You lose every project in it." : "They can no longer open any of its projects. Their marks and photos stay.",
              person.is_me ? "Yes, leave" : "Yes, remove",
              removeFromCompany,
              () => setConfirmRemove(false),
            )
          ) : (
            <button type="button" disabled={onlyAdmin} onClick={() => setConfirmRemove(true)} className="mt-4 flex h-12 w-full items-center justify-center rounded-full border-2 border-orange text-base font-bold text-orange-dark hover:bg-orange-tint disabled:opacity-40">
              {person.is_me ? `Leave ${companyName}` : `Remove from ${companyName}`}
            </button>
          )
        ) : !person.is_me ? (
          <p className="mt-4 text-center text-[14px] text-muted">The owner stays in the company. Only they can hand it over.</p>
        ) : null}

        {error ? <ErrorText>{error}</ErrorText> : null}
      </div>
    </>
  );
}
