"use client";

import { useCallback, useEffect, useState } from "react";
import { SignInButton, UserButton } from "@clerk/nextjs";

type Status = { signedIn?: boolean; subscribed?: boolean; freeLeft?: number; credits?: number; hasCustomer?: boolean };

// Bottom-right corner (the camera buttons own the top): sign in, what's left, and the two ways to pay.
export function BillingBar() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/billing/status", { cache: "no-store" }).catch(() => null);
    if (res?.ok) setStatus(await res.json());
  }, []);

  useEffect(() => {
    load();
    window.addEventListener("billing:changed", load);
    // Back from Checkout: the webhook can land a moment after the page does.
    const paid = new URLSearchParams(window.location.search).get("checkout") === "success";
    if (paid) setNote("Thanks, your payment went through.");
    const later = paid ? window.setTimeout(load, 4000) : 0;
    return () => { window.removeEventListener("billing:changed", load); window.clearTimeout(later); };
  }, [load]);

  async function go(path: string, plan?: "monthly" | "pack") {
    setBusy(true);
    setNote("");
    try {
      const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan }) });
      const data = await res.json().catch(() => ({}));
      if (!data.url) throw new Error(data.error ?? "Something went wrong.");
      window.location.assign(data.url);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  if (!status) return null;
  const left = (status.freeLeft ?? 0) + (status.credits ?? 0);

  return (
    <nav className="bb" aria-label="Your plan">
      <style>{`
        .bb{ position:fixed; bottom:12px; right:12px; z-index:60; display:flex; flex-wrap:wrap; justify-content:flex-end; align-items:center; gap:8px; max-width:calc(100vw - 24px); font-size:13px; }
        .bb span, .bb button{ background:rgba(255,255,255,.82); border:1px solid rgba(0,0,0,.08); border-radius:999px; padding:7px 13px; backdrop-filter:blur(12px); }
        .bb button{ font:inherit; font-weight:700; cursor:pointer; }
        .bb button:hover{ background:#fff; }
        .bb button:disabled{ opacity:.6; cursor:default; }
      `}</style>
      {note && <span role="status">{note}</span>}
      {!status.signedIn ? (
        <SignInButton mode="modal"><button type="button">Sign in</button></SignInButton>
      ) : (
        <>
          <span>{status.subscribed ? "Pro" : `${left} ${left === 1 ? "case" : "cases"} left`}</span>
          {!status.subscribed && (
            <>
              <button type="button" disabled={busy} onClick={() => go("/api/billing/checkout", "monthly")}>Subscribe</button>
              <button type="button" disabled={busy} onClick={() => go("/api/billing/checkout", "pack")}>Buy 5 cases</button>
            </>
          )}
          {status.hasCustomer && <button type="button" disabled={busy} onClick={() => go("/api/billing/portal")}>Manage</button>}
          <UserButton />
        </>
      )}
    </nav>
  );
}
