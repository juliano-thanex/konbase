/** Project roles. Stored names match the database; labels are what people see. */
export type Role = "owner" | "member" | "viewer";

export const ROLE_LABEL: Record<Role, string> = { owner: "Admin", member: "Can mark", viewer: "Can view" };
export const ROLE_HINT: Record<Role, string> = {
  owner: "Marks, adds drawings and manages people",
  member: "Marks, adds drawings, photos and files",
  viewer: "Sees everything, changes nothing",
};
/** Project-level roles people can be given. Admins come from the company, not the project. */
export const ROLES: Role[] = ["member", "viewer"];

export const canEdit = (r: Role | null | undefined) => r === "owner" || r === "member";

/** Company roles. Admins run every project in the company; members only see the projects they are given. */
export type CompanyRole = "admin" | "member";
export const COMPANY_ROLE_LABEL: Record<CompanyRole, string> = { admin: "Company admin", member: "Member" };
export const COMPANY_ROLE_HINT: Record<CompanyRole, string> = {
  admin: "Every project, manages people and projects",
  member: "Only the projects you give them",
};
