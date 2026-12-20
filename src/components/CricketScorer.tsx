"use client";

import { useCallback, useEffect, useState } from "react";
import {
  afterDismissal,
  afterLegalRuns,
  type CricketLiveState,
  LIVE_KEY,
  swapStriker,
} from "@/lib/cricket-live";
import { formatOvers } from "@/lib/cricket";
import { formatDbError } from "@/lib/errors";
import {
  scoreDismissal,
  scoreLegalRuns,
  scoreNoBallRuns,
  scoreRetireHurt,
  scoreWide,
  undoLastCricketEvent,
  type DismissalKind,
  type MatchScoreState,
} from "@/lib/cricket-scoring";
import { getSupabase } from "@/lib/supabase";
import type {
  CricketBatting,
  CricketBowling,
  CricketInnings,
  Match,
  Player,
  Team,
} from "@/lib/types";

type Props = {
  match: Match;
  teamA: Team;
  teamB: Team;
  playersA: Player[];
  playersB: Player[];
  squadIds: Set<string>;
};

type WicketFlow = {
  kind: DismissalKind;
  runsBeforeOut: number;
  legalBall: boolean;
  fielderId?: string;
  outId?: string;
};

function normalizeLive(raw: CricketLiveState): CricketLiveState {
  return { ...raw, ballsInOver: raw.ballsInOver ?? 0 };
}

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
  const [, setBowling] = useState<CricketBowling[]>([]);
  const [live, setLive] = useState<CricketLiveState | null>(null);
  const [setupInnings, setSetupInnings] = useState<1 | 2>(1);
  const [battingTeam, setBattingTeam] = useState(match.team_a_id);
  const [picker, setPicker] = useState<
    "striker" | "non_striker" | "bowler" | "new_batsman" | "fielder" | "out_batsman" | null
  >(null);
  const [ui, setUi] = useState<"main" | "noball" | "wicket">("main");
  const [wicket, setWicket] = useState<WicketFlow | null>(null);
  const [busy, setBusy] = useState(false);
  const [matchDone, setMatchDone] = useState(false);
  const [msg, setMsg] = useState("");
  // Wicket on the last ball: pick the new batter first, then the next bowler.
  const [bowlerDue, setBowlerDue] = useState(false);
  const [fillSlot, setFillSlot] = useState<"striker" | "non_striker" | null>(
    null
  );

  const allPlayers = [...playersA, ...playersB];
  const pname = (id: string) =>
    allPlayers.find((p) => p.id === id)?.name ?? "?";

  const bowlersTeamId = (batTeam: string) =>
    batTeam === teamA.id ? teamB.id : teamA.id;

  const squadBatters = (teamId: string) =>
    (teamId === teamA.id ? playersA : playersB).filter((p) =>
      squadIds.has(p.id)
    );

  const isDismissed = (playerId: string) => {
    if (!live) return false;
    const row = batting.find(
      (b) => b.innings_id === live.inningsId && b.player_id === playerId
    );
    return Boolean(row?.dismissal);
  };

  async function insertBattingLine(
    playerId: string,
    order: number
  ) {
    const supabase = getSupabase();
    if (!live) return;
    const { data: ex } = await supabase
      .from("cricket_batting")
      .select("id")
      .eq("innings_id", live.inningsId)
      .eq("player_id", playerId)
      .maybeSingle();
    if (!ex) {
      await supabase.from("cricket_batting").insert({
        innings_id: live.inningsId,
        player_id: playerId,
        batting_order: order,
      });
    }
  }

  const fielders = () =>
    live ? squadBatters(bowlersTeamId(live.battingTeamId)) : [];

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

  // Scoring RPCs return the updated scorecard, so no refetch is needed.
  const applyState = useCallback((s: MatchScoreState) => {
    setInnings(s.innings);
    setBatting(s.batting);
    setBowling(s.bowling);
  }, []);

  useEffect(() => {
    refresh();
    const raw = sessionStorage.getItem(LIVE_KEY(match.id));
    if (raw) {
      try {
        setLive(normalizeLive(JSON.parse(raw) as CricketLiveState));
      } catch {
        sessionStorage.removeItem(LIVE_KEY(match.id));
      }
    }
    const supabase = getSupabase();
    // One ball touches 3 tables; coalesce the resulting change events into one refetch.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChange = () => {
      clearTimeout(timer);
      timer = setTimeout(() => refresh(), 300);
    };
    const ch = supabase
      .channel(`cr-${match.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "cricket_innings" }, onChange)
      .on("postgres_changes", { event: "*", schema: "public", table: "cricket_batting" }, onChange)
      .on("postgres_changes", { event: "*", schema: "public", table: "cricket_bowling" }, onChange)
      .subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(ch);
    };
  }, [match.id, refresh]);

  useEffect(() => {
    if (innings.length === 0) setSetupInnings(1);
    else if (innings.length === 1 && !live) {
      setSetupInnings(2);
      const first = innings[0];
      setBattingTeam(
        first.batting_team_id === match.team_a_id
          ? match.team_b_id
          : match.team_a_id
      );
    }
  }, [innings, live, match.team_a_id, match.team_b_id]);

  function persistLive(state: CricketLiveState | null) {
    if (state) {
      sessionStorage.setItem(LIVE_KEY(match.id), JSON.stringify(state));
    } else {
      sessionStorage.removeItem(LIVE_KEY(match.id));
    }
    setLive(state);
  }

  function strikerOrder() {
    if (!live) return 1;
    return (
      batting.find(
        (b) =>
          b.innings_id === live.inningsId && b.player_id === live.striker
      )?.batting_order ?? 1
    );
  }

  function mkCtx(ls: CricketLiveState) {
    return {
      inningsId: ls.inningsId,
      strikerId: ls.striker,
      bowlerId: ls.bowler,
      strikerOrder: strikerOrder(),
      liveBefore: { ...ls },
    };
  }

  function afterOver(ls: CricketLiveState, overComplete: boolean) {
    if (overComplete) {
      setMsg("Over complete — pick next bowler");
      setPicker("bowler");
    }
    persistLive(ls);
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
      ballsInOver: 0,
    });
    setPicker("striker");
    await refresh();
  }

  async function pickPlayer(id: string) {
    if (!live) return;
    const next = { ...live };

    if (picker === "striker") {
      next.striker = id;
      await insertBattingLine(id, 1);
    } else if (picker === "non_striker") {
      next.nonStriker = id;
      await insertBattingLine(id, 2);
    } else if (picker === "bowler") {
      next.bowler = id;
      next.ballsInOver = 0;
      setMsg("");
    } else if (picker === "new_batsman") {
      const slot = fillSlot ?? "striker";
      if (slot === "striker") next.striker = id;
      else next.nonStriker = id;
      await insertBattingLine(id, next.nextOrder);
      next.nextOrder += 1;
      setFillSlot(null);
      if (bowlerDue) {
        setBowlerDue(false);
        persistLive(next);
        setMsg("Over complete — pick next bowler");
        setPicker("bowler");
        await refresh();
        return;
      }
    } else if (picker === "fielder" && wicket) {
      setPicker(null);
      await finishDismissal({ ...wicket, fielderId: id });
      return;
    } else if (picker === "out_batsman" && wicket) {
      const w = { ...wicket, outId: id };
      setWicket(w);
      if (wicket.kind === "run_out") {
        setPicker("fielder");
      }
      return;
    }

    persistLive(next);
    setPicker(null);
    await refresh();
  }

  async function onLegalRuns(r: number) {
    if (!live?.striker || !live.bowler) return;
    setMsg("");
    setBusy(true);
    try {
      applyState(await scoreLegalRuns(getSupabase(), mkCtx(live), r));
      const { live: nl, overComplete } = afterLegalRuns(live, r);
      afterOver(nl, overComplete);
    } catch (e) {
      alert(formatDbError(e));
    } finally {
      setBusy(false);
    }
  }

  async function onNoBallRuns(r: number) {
    if (!live?.striker || !live.bowler) return;
    setMsg("");
    setBusy(true);
    try {
      applyState(await scoreNoBallRuns(getSupabase(), mkCtx(live), r));
      let nl = { ...live };
      if (r % 2 === 1) nl = swapStriker(nl);
      persistLive(nl);
      setUi("main");
    } catch (e) {
      alert(formatDbError(e));
    } finally {
      setBusy(false);
    }
  }

  async function onWide() {
    if (!live?.bowler) return;
    setMsg("");
    setBusy(true);
    try {
      applyState(
        await scoreWide(getSupabase(), {
          inningsId: live.inningsId,
          bowlerId: live.bowler,
          liveBefore: { ...live },
        })
      );
    } catch (e) {
      alert(formatDbError(e));
    } finally {
      setBusy(false);
    }
  }

  async function finishDismissal(w: WicketFlow) {
    if (!live) return;
    const outId = w.outId ?? live.striker;
    const kind = w.kind;
    let label: string = kind;
    let credit = false;
    if (kind === "bowled") {
      label = "bowled";
      credit = true;
    } else if (kind === "caught" && w.fielderId) {
      label = `c ${pname(w.fielderId)}`;
      credit = true;
    } else if (kind === "run_out" && w.fielderId) {
      label = `run out (${pname(w.fielderId)})`;
    } else if (kind === "retired_hurt") {
      applyState(
        await scoreRetireHurt(getSupabase(), {
          ...mkCtx(live),
          outId,
        })
      );
      const nl = { ...live, striker: outId === live.striker ? "" : live.striker };
      if (outId === live.striker) {
        persistLive({ ...nl, striker: "" });
        setFillSlot("striker");
      } else {
        persistLive({ ...nl, nonStriker: "" });
        setFillSlot("non_striker");
      }
      setPicker("new_batsman");
      setUi("main");
      setWicket(null);
      return;
    }

    const state = await scoreDismissal(getSupabase(), {
      ...mkCtx(live),
      outId,
      kind,
      fielderId: w.fielderId,
      runsBeforeOut: w.runsBeforeOut,
      legalBall: w.legalBall,
      creditBowlerWicket: credit,
      dismissalLabel: label,
    });
    applyState(state);

    const { live: afterOut, overComplete, fillSlot: slot } = afterDismissal(
      live,
      outId,
      w.runsBeforeOut,
      w.legalBall
    );
    persistLive(afterOut);
    if (overComplete) {
      setBowlerDue(true);
      setMsg("Over complete — pick new batter, then next bowler");
    }
    setFillSlot(slot);
    setPicker("new_batsman");
    setUi("main");
    setWicket(null);
  }

  async function onUndo() {
    if (!live) return;
    setBusy(true);
    try {
      const { liveBefore: restored, state } = await undoLastCricketEvent(
        getSupabase(),
        live.inningsId
      );
      applyState(state);
      if (restored) {
        persistLive(normalizeLive(restored));
        setUi("main");
        setWicket(null);
        setPicker(null);
        setFillSlot(null);
        setBowlerDue(false);
        setMsg("");
      }
    } catch (e) {
      alert(formatDbError(e));
    } finally {
      setBusy(false);
    }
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
    await supabase
      .from("matches")
      .update({
        status: "completed",
        winner_team_id: winner,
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
    if ((allInn?.length ?? 0) >= 2) await finishMatch();
  }

  const needsNewInnings =
    !live && innings.length < 2 && !matchDone && match.status !== "completed";

  const readyToScore =
    Boolean(live?.striker && live.nonStriker && live.bowler && !picker && ui === "main");

  const remainingBatters = () => {
    if (!live) return [];
    return squadBatters(live.battingTeamId).filter((p) => !isDismissed(p.id));
  };

  const canPickStriker = () => {
    if (!live) return false;
    return remainingBatters().some((p) => p.id !== live.nonStriker);
  };

  const canPickNonStriker = () => {
    if (!live) return false;
    return remainingBatters().some((p) => p.id !== live.striker);
  };

  const inningsInProgress = Boolean(live && currentInnings);

  const pickerList = () => {
    if (!live) return [];
    if (picker === "bowler" || picker === "fielder")
      return fielders();
    if (picker === "out_batsman")
      return [live.striker, live.nonStriker]
        .map((id) => squadBatters(live.battingTeamId).find((p) => p.id === id))
        .filter(Boolean) as Player[];
    const pool = squadBatters(live.battingTeamId).filter(
      (p) => !isDismissed(p.id)
    );
    return pool.filter((p) => {
      if (picker === "striker") return p.id !== live.nonStriker;
      if (picker === "non_striker") return p.id !== live.striker;
      if (picker === "new_batsman") {
        return p.id !== live.striker && p.id !== live.nonStriker;
      }
      return true;
    });
  };

  const pickerTitle = () => {
    if (!picker) return "";
    if (picker === "new_batsman" && fillSlot) {
      return `New ${fillSlot === "striker" ? "striker" : "non-striker"}`;
    }
    return picker.replace("_", " ");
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
            {formatOvers(currentInnings.total_overs)} ov · ball{" "}
            {(live?.ballsInOver ?? 0) + 1}/6 · extras{" "}
            {currentInnings.extras}
          </p>
        </div>
      )}

      {msg && <p className="text-center text-sm text-amber-300">{msg}</p>}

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

      {live &&
        (!live.striker || !live.nonStriker || !live.bowler) &&
        !picker && (
          <div className="flex flex-col gap-2">
            {!live.striker &&
              (canPickStriker() ? (
                <button
                  type="button"
                  onClick={() => setPicker("striker")}
                  className="tap-target bg-[var(--surface-2)]"
                >
                  Pick striker
                </button>
              ) : (
                !live.nonStriker && (
                  <p className="text-center text-sm text-amber-300">
                    All batters out — end innings below.
                  </p>
                )
              ))}
            {!live.nonStriker &&
              (canPickNonStriker() ? (
                <button
                  type="button"
                  onClick={() => setPicker("non_striker")}
                  className="tap-target bg-[var(--surface-2)]"
                >
                  Pick non-striker
                </button>
              ) : (
                live.striker && (
                  <p className="text-center text-sm text-amber-300">
                    All batters out — end innings below.
                  </p>
                )
              ))}
            {!live.bowler && (
              <button
                type="button"
                onClick={() => setPicker("bowler")}
                className="tap-target bg-[var(--surface-2)]"
              >
                Pick bowler
              </button>
            )}
          </div>
        )}

      {picker && (
        <div>
          <p className="mb-2 text-sm font-medium capitalize">
            Select {pickerTitle()}
          </p>
          {pickerList().length === 0 ? (
            <p className="mb-2 text-sm text-amber-300">
              No one left to select. Use End innings below.
            </p>
          ) : (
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
          )}
          <button
            type="button"
            className="mt-2 text-sm text-[var(--muted)]"
            onClick={() => {
              setPicker(null);
              setFillSlot(null);
            }}
          >
            Cancel
          </button>
        </div>
      )}

      {readyToScore && live && (
        <>
          <div className="card text-sm">
            <p>
              <span className="text-[var(--cricket)]">●</span>{" "}
              {pname(live.striker)}
            </p>
            <p className="text-[var(--muted)]">{pname(live.nonStriker)}</p>
            <p className="mt-2 text-[var(--muted)]">
              Bowler: {pname(live.bowler)}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2, 3, 4, 6].map((n) => (
              <button
                key={n}
                type="button"
                disabled={busy}
                onClick={() => onLegalRuns(n)}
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

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="tap-target bg-amber-700/80"
              onClick={() => setUi("noball")}
            >
              No ball
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setUi("wicket")}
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
              onClick={() => persistLive(swapStriker(live))}
              className="tap-target bg-[var(--surface-2)]"
            >
              Swap strike
            </button>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onUndo}
            className="tap-target bg-[var(--surface-2)]"
          >
            Undo last
          </button>
        </>
      )}

      {ui === "noball" && live && (
        <div className="card flex flex-col gap-2">
          <p className="font-medium">No ball — runs off the bat (+1 penalty)</p>
          <div className="grid grid-cols-4 gap-2">
            {[0, 1, 2, 3, 4, 6].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => onNoBallRuns(n)}
                className="tap-target bg-[var(--surface-2)]"
              >
                +{n}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setWicket({
                kind: "run_out",
                runsBeforeOut: 0,
                legalBall: false,
              });
              setPicker("out_batsman");
            }}
            className="tap-target bg-red-600/70"
          >
            Run out (no ball)
          </button>
          <button
            type="button"
            onClick={() => setUi("main")}
            className="text-sm text-[var(--muted)]"
          >
            Back
          </button>
        </div>
      )}

      {ui === "wicket" && live && !picker && (
        <div className="card flex flex-col gap-2">
          <p className="font-medium">How out?</p>
          <button
            type="button"
            className="tap-target bg-[var(--surface-2)]"
            onClick={async () => {
              await finishDismissal({
                kind: "bowled",
                runsBeforeOut: 0,
                legalBall: true,
                outId: live.striker,
              });
            }}
          >
            Bowled
          </button>
          <button
            type="button"
            className="tap-target bg-[var(--surface-2)]"
            onClick={() => {
              setUi("main");
              setWicket({
                kind: "caught",
                runsBeforeOut: 0,
                legalBall: true,
                outId: live.striker,
              });
              setPicker("fielder");
            }}
          >
            Caught — pick fielder
          </button>
          <button
            type="button"
            className="tap-target bg-[var(--surface-2)]"
            onClick={() => setWicket({ kind: "run_out", runsBeforeOut: 0, legalBall: true, outId: undefined })}
          >
            Run out (pick runs first)
          </button>
          {[0, 1, 2, 3].map((r) => (
            <button
              key={r}
              type="button"
              className="tap-target text-sm bg-[var(--surface-2)]"
              onClick={() => {
                setWicket({
                  kind: "run_out",
                  runsBeforeOut: r,
                  legalBall: true,
                });
                setPicker("out_batsman");
              }}
            >
              Run out after {r} run{r !== 1 ? "s" : ""}
            </button>
          ))}
          <button
            type="button"
            className="tap-target border border-white/20"
            onClick={async () => {
              await finishDismissal({
                kind: "retired_hurt",
                runsBeforeOut: 0,
                legalBall: false,
                outId: live.striker,
              });
            }}
          >
            Retire hurt (striker)
          </button>
          <button
            type="button"
            onClick={() => setUi("main")}
            className="text-sm text-[var(--muted)]"
          >
            Back
          </button>
        </div>
      )}

      {inningsInProgress && (
        <button
          type="button"
          disabled={busy}
          onClick={handleEndInningsClick}
          className="tap-target border border-amber-400/50 bg-amber-500/10"
        >
          End innings
          {!live?.striker || !live?.nonStriker
            ? " (all out or incomplete lineup)"
            : ""}
        </button>
      )}

      {currentInnings && (
        <details className="card text-sm">
          <summary className="cursor-pointer font-medium">Scorecard</summary>
          <ul className="mt-2 space-y-1">
            {batting
              .filter((b) => b.innings_id === currentInnings.id)
              .map((b) => (
                <li key={b.id} className="flex justify-between">
                  <span>
                    {pname(b.player_id)}{" "}
                    <span className="text-[var(--muted)]">
                      {b.dismissal ?? ""}
                    </span>
                  </span>
                  <span>
                    {b.runs} ({b.balls})
                  </span>
                </li>
              ))}
          </ul>
        </details>
      )}
    </div>
  );
}