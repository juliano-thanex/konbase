import type { Role } from "@/lib/roles";
import type { createClient } from "@/lib/supabase/server";

/** The signed-in person's role on a project, or null when they are not on it. */
export async function myRole(supabase: Awaited<ReturnType<typeof createClient>>, projectId: string): Promise<Role | null> {
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return null;
  const { data } = await supabase.from("project_members").select("role").eq("project_id", projectId).eq("user_id", uid).maybeSingle();
  return (data?.role as Role | undefined) ?? null;
}
