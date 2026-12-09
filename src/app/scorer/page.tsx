"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ScorerPinGate } from "@/components/ScorerPinGate";
import { useSeason } from "@/hooks/useSeason";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import type { Match, Team } from "@/lib/types";

export default function ScorerHomePage() {
  return (
    <ScorerPinGate>
      <ScorerMatchList />
    </ScorerPinGate>
  );
}

function ScorerMatchList() {
  const { season } = useSeason();
  const [teams, setTeams] = useState<Team[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);

  const load = useCallback(async () => {
    if (!season || !isSupabaseConfigured()) return;
    const supabase = getSupabase();
    const [t, m] = await Promise.all([
      supabase.from("teams").select("*").eq("season_id", season.id),
      supabase
        .from("matches")
        .select("*")
        .eq("season_id", season.id)
        .neq("status", "completed")
        .order("week_number"),
    ]);
    if (!t.error) setTeams(t.data ?? []);
    if (!m.error) setMatches(m.data ?? []);
  }, [season]);

  useEffect(() => {
    load();
  }, [load]);

  const name = (id: string) => teams.find((t) => t.id === id)?.name ?? "Team";

  return (
    <div>
      <h1 className="text-2xl font-bold">Score a match</h1>
      <p className="mt-1 text-sm text-[var(--muted)]">
        Pick a match to set squads and log live.
      </p>
      <ul className="mt-6 flex flex-col gap-2">
        {matches.map((m) => (
          <li key={m.id}>
            <Link
              href={`/matches/${m.id}/score`}
              className="card block border-[var(--accent)]/20"
            >
              <span className="text-xs uppercase text-[var(--muted)]">
                Week {m.week_number} · {m.sport}
              </span>
              <p className="font-semibold">
                {name(m.team_a_id)} vs {name(m.team_b_id)}
              </p>
            </Link>
          </li>
        ))}
        {matches.length === 0 && (
          <p className="text-sm text-[var(--muted)]">
            No open matches. Create one under Matches.
          </p>
        )}
      </ul>
    </div>
  );
}