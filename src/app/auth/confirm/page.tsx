import { Suspense } from "react";
import type { Metadata } from "next";
import { Logo, ArrowRight, btnPrimary } from "@/components/ui";

export const metadata: Metadata = { title: "Sign in · Konbase" };

/**
 * The link in the sign-in email lands here. Nothing is used up until the person taps the button,
 * because email scanners open links automatically but do not press buttons.
 */
export default function ConfirmPage({
  searchParams,
}: PageProps<"/auth/confirm">) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
      <Logo size={64} />
      <Suspense>
        <ConfirmForm searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function ConfirmForm({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const one = (k: string) =>
    typeof sp[k] === "string" ? (sp[k] as string) : "";
  const tokenHash = one("token_hash");
  const code = one("code");
  const type = one("type") || "email";
  const invite = one("invite") === "1";
  const heading = (
    <>
      <h1 className="mt-6 text-[30px] font-extrabold tracking-[-0.7px]">
        {invite ? "You are invited" : "Nearly there"}
      </h1>
      <p className="mt-2 max-w-[340px] text-[17px] leading-normal text-muted">
        {invite
          ? "Tap Join and you are straight in, with the drawings your team shared."
          : "Tap the button to finish signing in to Konbase."}
      </p>
    </>
  );

  if (!tokenHash && !code) {
    return (
      <>
        {heading}
        <a href="/sign-in" className={`${btnPrimary} mt-8 max-w-[420px]`}>
          Go to sign in
        </a>
      </>
    );
  }

  return (
    <>
      {heading}
      <form
        action="/auth/confirm/verify"
        method="post"
        className="mt-8 w-full max-w-[420px]"
      >
        <input type="hidden" name="token_hash" value={tokenHash} />
        <input type="hidden" name="code" value={code} />
        <input type="hidden" name="type" value={type} />
        <button type="submit" className={btnPrimary}>
          {invite ? "Join" : "Sign in to Konbase"}
          <ArrowRight />
        </button>
      </form>
    </>
  );
}
