import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Uses the one-time token from the sign-in email. POST only, sent by the button on /auth/confirm,
 * so email link scanners (Outlook Safe Links and similar) that open links cannot use it up.
 */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const tokenHash = String(form.get("token_hash") ?? "");
  const code = String(form.get("code") ?? "");
  const type = (String(form.get("type") ?? "") || "email") as EmailOtpType;
  const origin = request.nextUrl.origin;

  const supabase = await createClient();
  let ok = false;
  if (tokenHash) {
    ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error;
  } else if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  }

  return NextResponse.redirect(new URL(ok ? "/projects" : "/sign-in?error=link", origin), { status: 303 });
}
