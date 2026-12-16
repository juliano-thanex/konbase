"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ButtonDots } from "@/components/loading-logo";
import { ArrowRight, ErrorText, btnPrimary, btnSecondary, inputClass } from "@/components/ui";

type Step = "email" | "sent" | "code";

const LAST_EMAIL_KEY = "kb:last-email";
/** Supabase sends 8-digit codes for this project. */
const CODE_LENGTH = 8;
const sentTime = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

function readLastEmail() {
  try {
    return localStorage.getItem(LAST_EMAIL_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveLastEmail(email: string) {
  try {
    localStorage.setItem(LAST_EMAIL_KEY, email);
  } catch {
    // Private mode or blocked storage: nothing to do.
  }
}

function friendlyError(message: string) {
  const m = message.toLowerCase();
  if (m.includes("rate") || m.includes("too many") || m.includes("security purposes"))
    return "Too many tries. Wait a minute, then try again.";
  if (m.includes("expired") || m.includes("invalid"))
    return "That code did not work. Check it, or send a new one.";
  if (m.includes("fetch") || m.includes("network"))
    return "No signal. Check your connection and try again.";
  return "Something went wrong. Try again.";
}

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

export function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  // When the last email went, so people can match the code to the newest email.
  const [sentAt, setSentAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(
    params.get("error") === "link" ? "That sign-in link has expired or was already used. Send a new one." : null,
  );

  useEffect(() => {
    // Fill in the last email used on this device: site people sign in again and again.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEmail((current) => current || readLastEmail());
  }, []);

  async function sendLink(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    if (!isEmail(email)) {
      setError("Type your work email, like name@company.co.uk");
      return;
    }
    setBusy(true);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}/auth/confirm` },
    });
    setBusy(false);
    if (error) {
      setError(friendlyError(error.message));
      return;
    }
    saveLastEmail(email.trim());
    setSentAt(new Date());
    setStep("sent");
  }

  async function checkCode(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!isEmail(email)) {
      setError("Type the email the code was sent to.");
      return;
    }
    const token = code.replace(/\D/g, "");
    if (token.length !== CODE_LENGTH) {
      setError(`The code is ${CODE_LENGTH} numbers. Check your email.`);
      return;
    }
    setBusy(true);
    const supabase = createClient();
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: "email" });
    if (error) {
      setBusy(false);
      setError(friendlyError(error.message));
      return;
    }
    saveLastEmail(email.trim());
    router.replace("/projects");
    router.refresh();
  }

  if (step === "sent") {
    return (
      <div key="sent" className="flex flex-1 flex-col">
        <h1 className="mt-12 text-[34px] leading-[1.15] font-extrabold tracking-[-0.8px] lg:mt-0">Check your email</h1>
        <p className="mt-4 text-[17px] leading-normal text-muted">
          We sent a sign-in link to <b className="text-ink">{email.trim()}</b>. Tap the link in the email, or type the 8-digit code from it.
        </p>
        <button type="button" className={`${btnPrimary} mt-9`} onClick={() => { setCode(""); setStep("code"); }}>
          Type the 8-digit code
          <ArrowRight />
        </button>
        <button type="button" className={`${btnSecondary} mt-3`} disabled={busy} onClick={() => sendLink()}>
          {busy ? <ButtonDots size={24} onLight /> : null}
          Send it again
        </button>
        <p className="mt-2 text-center text-[13px] text-muted">A new email replaces the code in the last one.</p>
        <button
          type="button"
          className="mt-4 h-tap self-center px-4 text-[15px] font-semibold text-indigo hover:text-indigo-dark"
          onClick={() => { setError(null); setStep("email"); }}
        >
          Use a different email
        </button>
        {error ? <ErrorText>{error}</ErrorText> : null}
        <div className="grow" />
        <AddToHomeTip />
      </div>
    );
  }

  if (step === "code") {
    return (
      <form key="code" onSubmit={checkCode} className="flex flex-1 flex-col" noValidate>
        <h1 className="mt-12 text-[34px] leading-[1.15] font-extrabold tracking-[-0.8px] lg:mt-0">Type your code</h1>
        <p className="mt-4 text-[17px] leading-normal text-muted">
          It is the 8 numbers in the sign-in email.{" "}
          {sentAt ? <>We sent it at <b className="text-ink">{sentTime(sentAt)}</b>. </> : null}
          Only the newest email works; each one replaces the code before it.
        </p>

        <label htmlFor="email" className="mt-9 text-[15px] font-semibold">Work email</label>
        <input
          id="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          className={`${inputClass} mt-2`}
          placeholder="name@company.co.uk"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />

        <label htmlFor="code" className="mt-5 text-[15px] font-semibold">8-digit code</label>
        <input
          id="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          className={`${inputClass} mt-2 text-center text-[26px] font-bold tracking-[0.3em]`}
          placeholder="00000000"
          value={code}
          // No maxLength: a pasted "4818 7609" must lose its space before it is cut to 8 digits.
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH))}
        />

        <button type="submit" className={`${btnPrimary} mt-4`} disabled={busy}>
          {busy ? <ButtonDots /> : null}
          {busy ? "Signing in" : "Sign in"}
        </button>
        <button
          type="button"
          className="mt-4 h-tap self-center px-4 text-[15px] font-semibold text-indigo hover:text-indigo-dark"
          onClick={() => { setError(null); setStep("email"); }}
        >
          I need a new code
        </button>
        {error ? <ErrorText>{error}</ErrorText> : null}
        <div className="grow" />
        <AddToHomeTip />
      </form>
    );
  }

  return (
    <form key="email" onSubmit={sendLink} className="flex flex-1 flex-col" noValidate>
      <h1 className="mt-12 text-[34px] leading-[1.15] font-extrabold tracking-[-0.8px] lg:hidden">
        Your drawings.
        <br />
        Your pours.
        <br />
        All in one place.
      </h1>
      <h2 className="hidden text-[34px] font-extrabold tracking-[-0.8px] lg:block">Sign in</h2>
      <p className="mt-4 text-[17px] leading-normal text-muted lg:mt-2.5">
        <span className="lg:hidden">Sign in with your work email. </span>
        <span className="hidden lg:inline">Use your work email. </span>
        We send you a link, no password to remember.
      </p>

      <label htmlFor="email" className="mt-9 text-[15px] font-semibold">Work email</label>
      <input
        id="email"
        type="email"
        inputMode="email"
        autoComplete="email"
        className={`${inputClass} mt-2`}
        placeholder="name@company.co.uk"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />

      <button type="submit" className={`${btnPrimary} mt-4`} disabled={busy}>
        {busy ? <ButtonDots /> : null}
        {busy ? "Sending" : "Send me a sign-in link"}
        {busy ? null : <ArrowRight />}
      </button>
      <button type="button" className={`${btnSecondary} mt-3`} onClick={() => { setError(null); setCode(""); setStep("code"); }}>
        I have an 8-digit code
      </button>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <div className="grow" />
      <AddToHomeTip />
    </form>
  );
}

function AddToHomeTip() {
  return (
    <div className="mt-8 flex items-start gap-3 rounded-card border border-line-soft bg-cream p-4 lg:hidden">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#4B4FD6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
        <rect x="7" y="2" width="10" height="20" rx="2" />
        <path d="M11 18h2" />
      </svg>
      <p className="text-sm leading-[1.45] text-muted">
        Tip: tap <b className="text-ink">Share</b> then <b className="text-ink">Add to Home Screen</b> to keep Konbase on your phone like an app.
      </p>
    </div>
  );
}
