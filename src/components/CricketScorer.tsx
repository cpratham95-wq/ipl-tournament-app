"use client";

import { useCallback, useEffect, useState } from "react";
import {
  addExtra,
  addRuns,
  recordWicket,
} from "@/lib/cricket-db";
import { formatOvers } from "@/lib/cricket";
import { formatDbError } from "@/lib/errors";
import { getSupabase } from "@/lib/supabase";
import type {
  CricketBatting,
  CricketBowling,
  CricketInnings,
  Match,
  Player,
  Team,
} from "@/lib/types";

const LIVE_KEY = (matchId: string) => `cricket_live_${matchId}`;

type LiveState = {
  inningsId: string;
  inningsNumber: 1 | 2;
  battingTeamId: string;
  striker: string;
  nonStriker: string;
  bowler: string;
  nextOrder: number;
};

type Props = {
  match: Match;
  teamA: Team;
  teamB: Team;
  playersA: Player[];
  playersB: Player[];
  squadIds: Set<string>;
};

export function CricketScorer({
  match,
  teamA,
  teamB,
  playersA,
  playersB,
  squadIds,
}: Props) {
  const [innings, setInnings] = useState<CricketInnings[]>([]);
  const [batting, setBatting] = useState<CricketBatting[]>([]);
  const [bowling, setBowling] = useState<CricketBowling[]>([]);
  const [live, setLive] = useState<LiveState | null>(null);
  const [setupInnings, setSetupInnings] = useState<1 | 2>(1);
  const [battingTeam, setBattingTeam] = useState(match.team_a_id);
  const [picker, setPicker] = useState<
    "striker" | "non_striker" | "bowler" | "new_batsman" | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [matchDone, setMatchDone] = useState(false);

  const allPlayers = [...playersA, ...playersB];
  const pname = (id: string) =>
    allPlayers.find((p) => p.id === id)?.name ?? "?";

  const bowlersTeamId = (batTeam: string) =>
    batTeam === teamA.id ? teamB.id : teamA.id;

  const squadBatters = (teamId: string) =>
    (teamId === teamA.id ? playersA : playersB).filter((p) =>
      squadIds.has(p.id)
    );

  const currentInnings = live
    ? innings.find((i) => i.id === live.inningsId)
    : undefined;

  const refresh = useCallback(async () => {
    const supabase = getSupabase();
    const { data: inn } = await supabase
      .from("cricket_innings")
      .select("*")
      .eq("match_id", match.id)
      .order("innings_number");
    const list = (inn ?? []) as CricketInnings[];
    setInnings(list);

    const ids = list.map((i) => i.id);
    if (ids.length > 0) {
      const [b, w] = await Promise.all([
        supabase.from("cricket_batting").select("*").in("innings_id", ids),
        supabase.from("cricket_bowling").select("*").in("innings_id", ids),
      ]);
      setBatting((b.data ?? []) as CricketBatting[]);
      setBowling((w.data ?? []) as CricketBowling[]);
    }
    if (match.status === "completed") setMatchDone(true);
  }, [match.id, match.status]);

  useEffect(() => {
    refresh();
    const raw = sessionStorage.getItem(LIVE_KEY(match.id));
    if (raw) {
      try {
        setLive(JSON.parse(raw) as LiveState);
      } catch {
        sessionStorage.removeItem(LIVE_KEY(match.id));
      }
    }
    const supabase = getSupabase();
    const ch = supabase
      .channel(`cr-${match.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "cricket_innings" },
        () => refresh()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "cricket_batting" },
        () => refresh()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "cricket_bowling" },
        () => refresh()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [match.id, refresh]);

  useEffect(() => {
    if (innings.length === 0) {
      setSetupInnings(1);
    } else if (innings.length === 1 && !live) {
      setSetupInnings(2);
      const first = innings[0];
      setBattingTeam(
        first.batting_team_id === match.team_a_id
          ? match.team_b_id
          : match.team_a_id
      );
    }
  }, [innings, live, match.team_a_id, match.team_b_id]);

  function persistLive(state: LiveState | null) {
    if (state) {
      sessionStorage.setItem(LIVE_KEY(match.id), JSON.stringify(state));
    } else {
      sessionStorage.removeItem(LIVE_KEY(match.id));
    }
    setLive(state);
  }

  async function createInnings() {
    setBusy(true);
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("cricket_innings")
      .insert({
        match_id: match.id,
        innings_number: setupInnings,
        batting_team_id: battingTeam,
      })
      .select()
      .single();
    setBusy(false);
    if (error) {
      alert(error.message);
      return;
    }
    persistLive({
      inningsId: data.id,
      inningsNumber: setupInnings,
      battingTeamId: battingTeam,
      striker: "",
      nonStriker: "",
      bowler: "",
      nextOrder: 3,
    });
    setPicker("striker");
    await refresh();
  }

  async function pickPlayer(id: string) {
    if (!live) return;
    const next = { ...live };
    if (picker === "striker") {
      next.striker = id;
      const supabase = getSupabase();
      await supabase.from("cricket_batting").insert({
        innings_id: live.inningsId,
        player_id: id,
        batting_order: 1,
      });
    } else if (picker === "non_striker") {
      next.nonStriker = id;
      const supabase = getSupabase();
      await supabase.from("cricket_batting").insert({
        innings_id: live.inningsId,
        player_id: id,
        batting_order: 2,
      });
    } else if (picker === "bowler") {
      next.bowler = id;
    } else if (picker === "new_batsman") {
      next.striker = id;
      const supabase = getSupabase();
      await supabase.from("cricket_batting").insert({
        innings_id: live.inningsId,
        player_id: id,
        batting_order: next.nextOrder,
      });
      next.nextOrder += 1;
    }
    persistLive(next);
    setPicker(null);
    await refresh();
  }

  async function onRuns(r: number) {
    if (!live?.striker || !live.bowler) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const strikerRow = batting.find(
        (b) =>
          b.innings_id === live.inningsId && b.player_id === live.striker
      );
      await addRuns(
        supabase,
        live.inningsId,
        live.striker,
        live.bowler,
        r,
        strikerRow?.batting_order ?? 1
      );
      let striker = live.striker;
      let nonStriker = live.nonStriker;
      if (r % 2 === 1) {
        [striker, nonStriker] = [nonStriker, striker];
      }
      persistLive({ ...live, striker, nonStriker });
      await refresh();
    } catch (err) {
      alert(formatDbError(err));
    } finally {
      setBusy(false);
    }
  }

  async function onWicket() {
    if (!live?.striker || !live.bowler) return;
    setBusy(true);
    await recordWicket(
      getSupabase(),
      live.inningsId,
      live.striker,
      live.bowler,
      "out"
    );
    persistLive({ ...live, striker: "" });
    setPicker("new_batsman");
    setBusy(false);
    await refresh();
  }

  async function onWide() {
    if (!live?.bowler) return;
    setBusy(true);
    await addExtra(getSupabase(), live.inningsId, live.bowler, 1);
    setBusy(false);
    await refresh();
  }

  function swapStrike() {
    if (!live) return;
    persistLive({
      ...live,
      striker: live.nonStriker,
      nonStriker: live.striker,
    });
  }

  async function finishMatch() {
    const supabase = getSupabase();
    const { data: allInn } = await supabase
      .from("cricket_innings")
      .select("*")
      .eq("match_id", match.id)
      .order("innings_number");
    if (!allInn || allInn.length < 2) return;
    const [first, second] = allInn;
    let winner: string | null = null;
    if (first.total_runs > second.total_runs) winner = first.batting_team_id;
    else if (second.total_runs > first.total_runs)
      winner = second.batting_team_id;

    const innA =
      allInn.find((i) => i.batting_team_id === match.team_a_id)?.total_overs ??
      0;
    const innB =
      allInn.find((i) => i.batting_team_id === match.team_b_id)?.total_overs ??
      0;

    await supabase
      .from("matches")
      .update({
        status: "completed",
        winner_team_id: winner,
        team_a_overs: innA,
        team_b_overs: innB,
      })
      .eq("id", match.id);
    setMatchDone(true);
  }

  async function handleEndInningsClick() {
    persistLive(null);
    await refresh();
    const supabase = getSupabase();
    const { data: allInn } = await supabase
      .from("cricket_innings")
      .select("id")
      .eq("match_id", match.id);
    if ((allInn?.length ?? 0) >= 2) {
      await finishMatch();
    }
  }

  const needsNewInnings =
    !live && innings.length < 2 && !matchDone && match.status !== "completed";

  const readyToScore =
    Boolean(live?.striker && live.nonStriker && live.bowler && !picker);

  const pickerList = () => {
    if (!live) return [];
    if (picker === "bowler") return squadBatters(bowlersTeamId(live.battingTeamId));
    return squadBatters(live.battingTeamId).filter((p) => {
      if (picker === "new_batsman") {
        const row = batting.find(
          (b) => b.innings_id === live.inningsId && b.player_id === p.id
        );
        return !row?.dismissal;
      }
      return true;
    });
  };

  if (matchDone || match.status === "completed") {
    return (
      <p className="card text-center text-[var(--accent)]">Match completed.</p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {currentInnings && (
        <div className="card text-center">
          <p className="text-xs uppercase text-[var(--muted)]">
            Innings {currentInnings.innings_number}
          </p>
          <p className="text-4xl font-bold tabular-nums">
            {currentInnings.total_runs}/{currentInnings.total_wickets}
          </p>
          <p className="text-sm text-[var(--muted)]">
            {formatOvers(currentInnings.total_overs)} ov · extras{" "}
            {currentInnings.extras}
          </p>
        </div>
      )}

      {needsNewInnings && (
        <div className="card flex flex-col gap-3">
          <p className="font-semibold">Start innings {setupInnings}</p>
          <div className="flex gap-2">
            {[teamA, teamB].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setBattingTeam(t.id)}
                className={`tap-target flex-1 text-sm ${
                  battingTeam === t.id
                    ? "bg-[var(--cricket)] text-black"
                    : "bg-[var(--surface-2)]"
                }`}
              >
                {t.name} bats
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={createInnings}
            className="tap-target bg-[var(--accent)] text-black"
          >
            Open innings
          </button>
        </div>
      )}

      {live && (!live.striker || !live.nonStriker || !live.bowler) && !picker && (
        <div className="flex flex-wrap gap-2">
          {!live.striker && (
            <button
              type="button"
              onClick={() => setPicker("striker")}
              className="tap-target flex-1 bg-[var(--surface-2)]"
            >
              Pick striker
            </button>
          )}
          {!live.nonStriker && (
            <button
              type="button"
              onClick={() => setPicker("non_striker")}
              className="tap-target flex-1 bg-[var(--surface-2)]"
            >
              Pick non-striker
            </button>
          )}
          {!live.bowler && (
            <button
              type="button"
              onClick={() => setPicker("bowler")}
              className="tap-target flex-1 bg-[var(--surface-2)]"
            >
              Pick bowler
            </button>
          )}
        </div>
      )}

      {picker && (
        <div>
          <p className="mb-2 text-sm font-medium capitalize">
            Select {picker.replace("_", " ")}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {pickerList().map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => pickPlayer(p.id)}
                className="tap-target bg-[var(--surface-2)] text-sm"
              >
                {p.name}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="mt-2 text-sm text-[var(--muted)]"
            onClick={() => setPicker(null)}
          >
            Cancel
          </button>
        </div>
      )}

      {readyToScore && live && (
        <>
          <div className="card text-sm">
            <p>
              <span className="text-[var(--cricket)]">●</span> {pname(live.striker)}
            </p>
            <p className="text-[var(--muted)]">{pname(live.nonStriker)}</p>
            <p className="mt-2 text-[var(--muted)]">
              Bowler: {pname(live.bowler)}
            </p>
            <button
              type="button"
              onClick={() => setPicker("bowler")}
              className="mt-2 text-xs text-[var(--football)]"
            >
              Change bowler
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2, 3, 4, 6].map((n) => (
              <button
                key={n}
                type="button"
                disabled={busy}
                onClick={() => onRuns(n)}
                className={`tap-target text-lg ${
                  n === 4 || n === 6
                    ? "bg-[var(--cricket)] text-black"
                    : "bg-[var(--surface-2)]"
                }`}
              >
                +{n}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onWicket}
              className="tap-target bg-red-600/80"
            >
              Wicket
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onWide}
              className="tap-target bg-[var(--surface-2)]"
            >
              Wide +1
            </button>
            <button
              type="button"
              onClick={swapStrike}
              className="tap-target bg-[var(--surface-2)]"
            >
              Swap
            </button>
          </div>

          <button
            type="button"
            onClick={handleEndInningsClick}
            className="tap-target border border-white/20"
          >
            End innings
          </button>
        </>
      )}

      {currentInnings && (
        <details className="card text-sm">
          <summary className="cursor-pointer font-medium">Scorecard</summary>
          <p className="mt-2 text-[var(--muted)]">Batting</p>
          <ul className="space-y-1">
            {batting
              .filter((b) => b.innings_id === currentInnings.id)
              .map((b) => (
                <li key={b.id} className="flex justify-between">
                  <span>
                    {pname(b.player_id)}{" "}
                    {b.dismissal && (
                      <span className="text-[var(--muted)]">{b.dismissal}</span>
                    )}
                  </span>
                  <span>
                    {b.runs} ({b.balls})
                  </span>
                </li>
              ))}
          </ul>
          <p className="mt-3 text-[var(--muted)]">Bowling</p>
          <ul className="space-y-1">
            {bowling
              .filter((b) => b.innings_id === currentInnings.id)
              .map((b) => (
                <li key={b.id} className="flex justify-between">
                  <span>{pname(b.player_id)}</span>
                  <span>
                    {formatOvers(b.overs)} · {b.runs_conceded}/{b.wickets}
                  </span>
                </li>
              ))}
          </ul>
        </details>
      )}
    </div>
  );
}