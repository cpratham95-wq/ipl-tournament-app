"use client";

import { useEffect, useState } from "react";
import {
  isScorerUnlocked,
  setScorerUnlocked,
} from "@/lib/scorer-session";

export function ScorerPinGate({ children }: { children: React.ReactNode }) {
  const [ok, setOk] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    setOk(isScorerUnlocked());
    setChecking(false);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/scorer-auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
    });
    if (res.ok) {
      setScorerUnlocked();
      setOk(true);
    } else {
      setError("Wrong PIN");
    }
  }

  if (checking) return null;

  if (ok) return <>{children}</>;

  return (
    <div className="card mx-auto mt-8 max-w-sm">
      <h1 className="text-xl font-bold">Scorer access</h1>
      <p className="mt-2 text-sm text-[var(--muted)]">
        Enter the PIN to log scores during matches.
      </p>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
        <input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          placeholder="PIN"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          className="rounded-xl border border-white/15 bg-[var(--surface-2)] px-4 py-3 text-lg"
        />
        {error && <p className="text-sm text-red-400">{error}</p>}
        <button
          type="submit"
          className="tap-target bg-[var(--accent)] text-black"
        >
          Unlock
        </button>
      </form>
    </div>
  );
}