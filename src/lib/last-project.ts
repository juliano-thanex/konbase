"use client";

import { createClient } from "@/lib/supabase/client";

/**
 * Remember the project being looked at: a cookie for this device (fast), and the account
 * for every other device. Only writes when it changes.
 */
export function rememberProject(projectId: string) {
  const now = document.cookie.match(/(?:^|; )kb_project=([^;]+)/)?.[1];
  document.cookie = `kb_project=${projectId}; path=/; max-age=31536000; samesite=lax`;
  if (now === projectId && sessionStorage.getItem("kb_project_saved") === projectId) return;
  sessionStorage.setItem("kb_project_saved", projectId);
  void createClient()
    .from("user_prefs")
    .upsert({ last_project_id: projectId, updated_at: new Date().toISOString() })
    .then(({ error }) => {
      if (error) sessionStorage.removeItem("kb_project_saved");
    });
}
