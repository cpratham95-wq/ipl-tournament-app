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
import { formatDbError } from "@/lib/errors";
import type { Match, Player, Team } from "@/lib/types";

/** Undo ending the match: back to live, result cleared, last innings open again. */
async function reopenLastInnings(matchId: string) {
  if (!window.confirm("Reopen the last innings? The result will be cleared until it ends again.")) return;
  const supabase = getSupabase();
  const { data: last } = await supabase
    .from("cricket_innings")
    .select("id, innings_number")
    .eq("match_id", matchId)
    .order("innings_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  const r1 = last
    ? await supabase.from("cricket_innings").update({ completed: false }).eq("id", last.id)
    : { error: null };
  const r2 = await supabase
    .from("matches")
    .update({
      status: "live",
      winner_team_id: null,
      result_text: null,
      // a super over that was played stays chosen; a "shared points" choice is undone
      ...(last && last.innings_number <= 2 ? { tie_resolution: null } : {}),
    })
    .eq("id", matchId);
  const err = r1.error ?? r2.error;
  if (err) alert(formatDbError(err));
}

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
            onSquadChanged={load}
          />
        </div>
      )}

      {match.status === "completed" && (
        <div className="card mt-6 flex flex-col gap-2 text-center">
          <p className="text-[var(--muted)]">{match.result_text ?? "Match finished."}</p>
          {match.sport === "cricket" && (
            <button
              type="button"
              onClick={() => reopenLastInnings(match.id).then(load)}
              className="text-sm text-[var(--muted)] underline"
            >
              Ended the match by mistake? Reopen the last innings
            </button>
          )}
        </div>
      )}
    </div>
  );
}