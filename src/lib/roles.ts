/**
 * Company roles and tick boxes (agreed 16 Dec 2026).
 * One role per person for the whole company. Owner and Admins pick which projects each person sees
 * (Admins too; the Owner sees every project). What a person may do is their ticks, the same on every project.
 * The database enforces every tick except the two Download ticks (see the company_roles_and_ticks migration).
 */

export type CompanyRole = "admin" | "member" | "viewer";
/** On a project: "owner" is the company Owner. */
export type AccessRole = "owner" | CompanyRole;

export const PERMS = [
  "markups.download",
  "markups.add",
  "markups.status",
  "markups.others",
  "markups.drawings",
  "markups.delete",
  "rfi.download",
  "rfi.update",
  "rfi.edit",
  "rfi.status",
  "rfi.delete",
] as const;
export type Perm = (typeof PERMS)[number];

export const COMPANY_ROLE_LABEL: Record<CompanyRole, string> = { admin: "Admin", member: "Member", viewer: "Viewer" };
export const COMPANY_ROLE_HINT: Record<CompanyRole, string> = {
  admin: "Manages people and projects. Everything ticked to start.",
  member: "Only what you tick",
  viewer: "Looks only. Can download and make reports.",
};
export const COMPANY_ROLES: CompanyRole[] = ["admin", "member", "viewer"];

/** The tick boxes, by section, in the order shown on the Team screen. */
export const PERM_SECTIONS: { title: string; perms: { id: Perm; label: string }[] }[] = [
  {
    title: "Markups",
    perms: [
      { id: "markups.download", label: "Download and reports" },
      { id: "markups.add", label: "Add marks, photos and files to their own marks" },
      { id: "markups.status", label: "Change a mark's status (In progress or Completed)" },
      { id: "markups.others", label: "Change marks other people added" },
      { id: "markups.drawings", label: "Add drawings, folders and layers" },
      { id: "markups.delete", label: "Delete" },
    ],
  },
  {
    title: "RFI",
    perms: [
      { id: "rfi.download", label: "Download and reports" },
      { id: "rfi.update", label: "Add updates" },
      { id: "rfi.edit", label: "Add and edit RFIs" },
      { id: "rfi.status", label: "Close and reopen RFIs" },
      { id: "rfi.delete", label: "Delete" },
    ],
  },
];

/** A Viewer can only ever have these. */
export const VIEWER_PERMS: Perm[] = ["markups.download", "rfi.download"];

/** What a role starts with. Same as private.default_perms() in the database. */
export function defaultPerms(role: CompanyRole): Perm[] {
  if (role === "admin") return [...PERMS];
  if (role === "member") return ["markups.download", "markups.add", "rfi.download"];
  return [...VIEWER_PERMS];
}

/** What the signed-in person may do on one project. */
export type Can = {
  role: AccessRole | null;
  /** Owner or Admin: manages people and this project. */
  admin: boolean;
  markDownload: boolean;
  markAdd: boolean;
  markStatus: boolean;
  markOthers: boolean;
  drawings: boolean;
  markDelete: boolean;
  rfiDownload: boolean;
  rfiUpdate: boolean;
  rfiEdit: boolean;
  rfiStatus: boolean;
  rfiDelete: boolean;
};

export function makeCan(role: AccessRole | null, perms: readonly string[]): Can {
  const has = (p: Perm) => role === "owner" || perms.includes(p);
  return {
    role,
    admin: role === "owner" || role === "admin",
    markDownload: has("markups.download"),
    markAdd: has("markups.add"),
    markStatus: has("markups.status"),
    markOthers: has("markups.others"),
    drawings: has("markups.drawings"),
    markDelete: has("markups.delete"),
    rfiDownload: has("rfi.download"),
    rfiUpdate: has("rfi.update"),
    rfiEdit: has("rfi.edit"),
    rfiStatus: has("rfi.status"),
    rfiDelete: has("rfi.delete"),
  };
}

export const NO_ACCESS: Can = makeCan(null, []);

/** May this person change this mark (shape, name, photos, files)? Status has its own tick. */
export const canChangeMark = (can: Can, createdBy: string | null | undefined, me: string | null) =>
  can.markOthers || (can.markAdd && !!me && createdBy === me);
