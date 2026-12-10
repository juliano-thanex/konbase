/** Project roles. Stored names match the database; labels are what people see. */
export type Role = "owner" | "member" | "viewer";

export const ROLE_LABEL: Record<Role, string> = { owner: "Admin", member: "Can mark", viewer: "Can view" };
export const ROLE_HINT: Record<Role, string> = {
  owner: "Marks, adds drawings and manages people",
  member: "Marks, adds drawings, photos and files",
  viewer: "Sees everything, changes nothing",
};
export const ROLES: Role[] = ["member", "viewer", "owner"];

export const canEdit = (r: Role | null | undefined) => r === "owner" || r === "member";
