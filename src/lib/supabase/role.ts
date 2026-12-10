import type { Role } from "@/lib/roles";
import type { createClient } from "@/lib/supabase/server";

type Server = Awaited<ReturnType<typeof createClient>>;

/** The signed-in person's role on a project (company admins count as Admin), or null when they have no access. */
export async function myRole(supabase: Server, projectId: string): Promise<Role | null> {
  const { data } = await supabase.rpc("my_project_role", { p_project_id: projectId });
  return (data as Role | null) ?? null;
}
