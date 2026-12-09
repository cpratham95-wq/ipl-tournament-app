"use client";

import { isSupabaseConfigured } from "@/lib/supabase";

export function SetupBanner() {
  if (isSupabaseConfigured()) return null;
  return (
    <div className="card mb-4 border-amber-500/40 bg-amber-950/30 text-amber-100">
      <p className="font-semibold">Supabase not configured</p>
      <p className="mt-1 text-sm opacity-90">
        Copy <code className="rounded bg-black/30 px-1">.env.example</code> to{" "}
        <code className="rounded bg-black/30 px-1">.env.local</code>, add your
        Supabase URL and anon key, then run{" "}
        <code className="rounded bg-black/30 px-1">supabase/schema.sql</code> in
        the SQL editor.
      </p>
    </div>
  );
}