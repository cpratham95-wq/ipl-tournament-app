"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDbError } from "@/lib/errors";
import { getSupabase } from "@/lib/supabase";
import type { FootballGoal, Match, Player, Team } from "@/lib/types";

type Props = {
  match: Match;
  teamA: Team;
  teamB: Team;
  playersA: Player[];
  playersB: Player[];
  squadIds: Set<string>;
  onMatchUpdated?: () => void;
};

export function FootballScorer({
  match,
  teamA,
  teamB,
  playersA,
  playersB,
  squadIds,
  onMatchUpdated,
}: Props) {
  const [goals, setGoals] = useState<FootballGoal[]>([]);
  const [scoringTeam, setScoringTeam] = useState<string>(match.team_a_id);
  const [step, setStep] = useState<"scorer" | "assist" | null>(null);
  const [pendingScorer, setPendingScorer] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [ending, setEnding] = useState(false);

  const roster = (teamId: string) => {
    const list = teamId === teamA.id ? playersA : playersB;
    return list.filter((p) => squadIds.has(p.id));
  };

  const load = useCallback(async () => {
    const supabase = getSupabase();
    const { data } = await supabase
      .from("football_goals")
      .select("*")
      .eq("match_id", match.id)
      .order("created_at");
    setGoals(data ?? []);
  }, [match.id]);

  useEffect(() => {
    load();
    const supabase = getSupabase();
    const ch = supabase
      .channel(`fb-${match.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "football_goals",
          filter: `match_id=eq.${match.id}`,
        },
        () => load()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [match.id, load]);

  const scoreA = goals.filter((g) => g.team_id === teamA.id).length;
  const scoreB = goals.filter((g) => g.team_id === teamB.id).length;

  async function addGoal(scorerId: string, assistId: string | null) {
    setFeedback("");
    const supabase = getSupabase();
    const { error } = await supabase.from("football_goals").insert({
      match_id: match.id,
      team_id: scoringTeam,
      scorer_player_id: scorerId,
      assist_player_id: assistId,
    });
    if (error) {
      setFeedback(formatDbError(error));
      return;
    }
    await load();
    setStep(null);
    setPendingScorer(null);
  }

  async function undoLast() {
    if (goals.length === 0) return;
    const last = goals[goals.length - 1];
    const supabase = getSupabase();
    await supabase.from("football_goals").delete().eq("id", last.id);
  }

  async function completeMatch() {
    setFeedback("");
    setEnding(true);
    try {
      const supabase = getSupabase();
      let winner: string | null = null;
      if (scoreA > scoreB) winner = teamA.id;
      else if (scoreB > scoreA) winner = teamB.id;
      const { error } = await supabase
        .from("matches")
        .update({ status: "completed", winner_team_id: winner })
        .eq("id", match.id);
      if (error) throw error;
      setFeedback(
        winner
          ? `Match complete — ${
              winner === teamA.id ? teamA.name : teamB.name
            } won.`
          : "Match complete — draw."
      );
      onMatchUpdated?.();
    } catch (err) {
      setFeedback(formatDbError(err));
    } finally {
      setEnding(false);
    }
  }

  const pname = (id: string) =>
    [...playersA, ...playersB].find((p) => p.id === id)?.name ?? "?";

  return (
    <div className="flex flex-col gap-4">
      <div className="card text-center">
        <p className="text-4xl font-bold tabular-nums">
          {scoreA} – {scoreB}
        </p>
        <p className="mt-1 text-sm text-[var(--muted)]">
          {teamA.name} vs {teamB.name}
        </p>
      </div>

      {!step && (
        <>
          <p className="text-sm text-[var(--muted)]">Goal for</p>
          <div className="flex gap-2">
            {[teamA, teamB].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setScoringTeam(t.id)}
                className={`tap-target flex-1 ${
                  scoringTeam === t.id
                    ? "bg-[var(--football)]"
                    : "bg-[var(--surface-2)]"
                }`}
              >
                {t.name}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setStep("scorer")}
            className="tap-target h-16 bg-[var(--accent)] text-xl text-black"
          >
            Goal
          </button>
        </>
      )}

      {step === "scorer" && (
        <div>
          <p className="mb-2 font-medium">Scorer</p>
          <div className="grid grid-cols-2 gap-2">
            {roster(scoringTeam).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPendingScorer(p.id);
                  setStep("assist");
                }}
                className="tap-target bg-[var(--surface-2)] text-sm"
              >
                {p.name}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="mt-2 text-sm text-[var(--muted)]"
            onClick={() => setStep(null)}
          >
            Cancel
          </button>
        </div>
      )}

      {step === "assist" && pendingScorer && (
        <div>
          <p className="mb-2 font-medium">Assist (optional)</p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => addGoal(pendingScorer, null)}
              className="tap-target col-span-2 bg-[var(--surface-2)]"
            >
              No assist
            </button>
            {roster(scoringTeam)
              .filter((p) => p.id !== pendingScorer)
              .map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addGoal(pendingScorer, p.id)}
                  className="tap-target bg-[var(--surface-2)] text-sm"
                >
                  {p.name}
                </button>
              ))}
          </div>
        </div>
      )}

      {goals.length > 0 && (
        <ul className="card space-y-2 text-sm">
          {[...goals].reverse().map((g) => (
            <li key={g.id}>
              <strong>{pname(g.scorer_player_id)}</strong>
              {g.assist_player_id && (
                <span className="text-[var(--muted)]">
                  {" "}
                  (assist: {pname(g.assist_player_id)})
                </span>
              )}
              <span className="float-right text-[var(--muted)]">
                {g.team_id === teamA.id ? teamA.name : teamB.name}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={undoLast}
          className="tap-target flex-1 bg-[var(--surface-2)]"
        >
          Undo last
        </button>
        <button
          type="button"
          disabled={ending}
          onClick={completeMatch}
          className="tap-target flex-1 border border-[var(--accent)] text-[var(--accent)] disabled:opacity-50"
        >
          {ending ? "Saving…" : "End match"}
        </button>
      </div>
      {feedback && (
        <p className="text-center text-sm text-amber-300" role="alert">
          {feedback}
        </p>
      )}
    </div>
  );
}