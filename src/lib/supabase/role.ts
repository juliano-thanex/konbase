import { makeCan, NO_ACCESS, type AccessRole, type Can } from "@/lib/roles";
import type { createClient } from "@/lib/supabase/server";

type Server = Awaited<ReturnType<typeof createClient>>;

/** What the signed-in person may do on a project: their role and ticks. No access gives every tick off. */
export async function myAccess(supabase: Server, projectId: string): Promise<Can> {
  const { data } = await supabase.rpc("my_project_access", { p_project_id: projectId });
  const row = (Array.isArray(data) ? data[0] : data) as { role: AccessRole | null; perms: string[] | null } | null;
  return row?.role ? makeCan(row.role, row.perms ?? []) : NO_ACCESS;
}
