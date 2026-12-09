"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CricketScorer } from "@/components/CricketScorer";
import { FootballScorer } from "@/components/FootballScorer";
import { ScorerPinGate } from "@/components/ScorerPinGate";
import { SquadSetup } from "@/components/SquadSetup";
import { loadSquadPlayerIds } from "@/lib/match-squad";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import type { Match, Player, Team } from "@/lib/types";

export default function ScoreMatchPage() {
  return (
    <ScorerPinGate>
      <ScoreContent />
    </ScorerPinGate>
  );
}

function ScoreContent() {
  const { id } = useParams<{ id: string }>();
  const [match, setMatch] = useState<Match | null>(null);
  const [teamA, setTeamA] = useState<Team | null>(null);
  const [teamB, setTeamB] = useState<Team | null>(null);
  const [playersA, setPlayersA] = useState<Player[]>([]);
  const [playersB, setPlayersB] = useState<Player[]>([]);
  const [squadIds, setSquadIds] = useState<Set<string>>(new Set());
  const [squadReady, setSquadReady] = useState(false);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured()) return;
    const supabase = getSupabase();
    const { data: m } = await supabase
      .from("matches")
      .select("*")
      .eq("id", id)
      .single();
    if (!m) return;
    setMatch(m);

    const { data: teams } = await supabase
      .from("teams")
      .select("*")
      .in("id", [m.team_a_id, m.team_b_id]);
    setTeamA(teams?.find((t) => t.id === m.team_a_id) ?? null);
    setTeamB(teams?.find((t) => t.id === m.team_b_id) ?? null);

    const { data: players } = await supabase
      .from("players")
      .select("*")
      .in("team_id", [m.team_a_id, m.team_b_id]);
    setPlayersA((players ?? []).filter((p) => p.team_id === m.team_a_id));
    setPlayersB((players ?? []).filter((p) => p.team_id === m.team_b_id));

    const ids = await loadSquadPlayerIds(supabase, id);
    setSquadIds(ids);
    setSquadReady(ids.size > 0 || m.status === "live" || m.status === "completed");
  }, [id]);

  useEffect(() => {
    load();
    if (!isSupabaseConfigured()) return;
    const supabase = getSupabase();
    const ch = supabase
      .channel(`score-match-${id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "matches",
          filter: `id=eq.${id}`,
        },
        () => load()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [id, load]);

  if (!match || !teamA || !teamB) {
    return <p className="text-[var(--muted)]">Loading…</p>;
  }

  return (
    <div>
      <Link
        href={`/matches/${id}`}
        className="text-sm text-[var(--muted)] hover:text-white"
      >
        ← View scorecard
      </Link>
      <h1 className="mt-2 text-xl font-bold">
        {teamA.name} vs {teamB.name}
      </h1>

      {!squadReady && match.status !== "completed" && (
        <div className="mt-6">
          <SquadSetup
            match={match}
            playersA={playersA}
            playersB={playersB}
            onDone={() => {
              load();
              setSquadReady(true);
            }}
          />
        </div>
      )}

      {squadReady && match.sport === "football" && match.status !== "completed" && (
        <div className="mt-6">
          <FootballScorer
            match={match}
            teamA={teamA}
            teamB={teamB}
            playersA={playersA}
            playersB={playersB}
            squadIds={squadIds}
            onMatchUpdated={load}
          />
        </div>
      )}

      {squadReady && match.sport === "cricket" && match.status !== "completed" && (
        <div className="mt-6">
          <CricketScorer
            match={match}
            teamA={teamA}
            teamB={teamB}
            playersA={playersA}
            playersB={playersB}
            squadIds={squadIds}
          />
        </div>
      )}

      {match.status === "completed" && (
        <p className="card mt-6 text-center text-[var(--muted)]">
          Match finished.
        </p>
      )}
    </div>
  );
}