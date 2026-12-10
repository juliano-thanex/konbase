import { createClient } from "@/lib/supabase/server";

export async function ProjectName({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("projects").select("name").eq("id", projectId).maybeSingle();
  return <>{data?.name ?? "Project"}</>;
}
