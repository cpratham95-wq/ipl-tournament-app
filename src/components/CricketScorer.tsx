"use client";

import { useCallback, useEffect, useState } from "react";
import {
  afterDismissal,
  afterLegalRuns,
  type CricketLiveState,
  swapStriker,
} from "@/lib/cricket-live";
import { formatOvers, oversToBalls } from "@/lib/cricket";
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
  noBall?: boolean;
  fielderId?: string;
  outId?: string;
};

type Picker = "striker" | "non_striker" | "bowler" | "fielder" | "out_batsman";

/** The innings being scored: the latest one that hasn't been ended. */
function currentOf(list: CricketInnings[]): CricketInnings | undefined {
  return list.find((i) => !i.completed);
}

/**
 * Live state comes from the database so any device can resume scoring.
 * Ball-in-over is always derived from the innings' legal balls.
 */
function liveOf(inn: CricketInnings | undefined): CricketLiveState | null {
  if (!inn) return null;
  const base: CricketLiveState = inn.live_state ?? {
    inningsId: inn.id,
    inningsNumber: inn.innings_number,
    battingTeamId: inn.batting_team_id,
    striker: "",
    nonStriker: "",
    bowler: "",
    nextOrder: 0,
    ballsInOver: 0,
  };
  return { ...base, ballsInOver: oversToBalls(inn.total_overs) % 6 };
}

/** The first empty slot that has to be filled before the next ball. */
function nextPicker(ls: CricketLiveState): Picker | null {
  if (!ls.striker) return "striker";
  if (!ls.nonStriker) return "non_striker";
  if (!ls.bowler) return "bowler";
  return null;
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
  const [loaded, setLoaded] = useState(false);
  const [battingTeam, setBattingTeam] = useState(match.team_a_id);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [ui, setUi] = useState<"main" | "noball" | "wicket">("main");
  const [wicket, setWicket] = useState<WicketFlow | null>(null);
  const [busy, setBusy] = useState(false);
  const [matchDone, setMatchDone] = useState(false);
  const [msg, setMsg] = useState("");

  const current = currentOf(innings);
  const live = liveOf(current);
  const setupInnings: 1 | 2 = innings.length === 0 ? 1 : 2;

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

  const fielders = () =>
    live ? squadBatters(bowlersTeamId(live.battingTeamId)) : [];

  const applyState = useCallback((s: MatchScoreState) => {
    setInnings(s.innings);
    setBatting(s.batting);
    setBowling(s.bowling);
  }, []);

  const refresh = useCallback(async () => {
    const supabase = getSupabase();
    const { data: inn } = await supabase
      .from("cricket_innings")
      .select("*")
      .eq("match_id", match.id)
      .order("innings_number");
    const list = (inn ?? []) as CricketInnings[];
    const ids = list.map((i) => i.id);
    let b: CricketBatting[] = [];
    let w: CricketBowling[] = [];
    if (ids.length > 0) {
      const [br, wr] = await Promise.all([
        supabase.from("cricket_batting").select("*").in("innings_id", ids),
        supabase.from("cricket_bowling").select("*").in("innings_id", ids),
      ]);
      b = (br.data ?? []) as CricketBatting[];
      w = (wr.data ?? []) as CricketBowling[];
    }
    applyState({ innings: list, batting: b, bowling: w });
    setLoaded(true);
    if (match.status === "completed") setMatchDone(true);
  }, [match.id, match.status, applyState]);

  useEffect(() => {
    refresh();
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

  // Second innings: default the batting side to the team that bowled first.
  useEffect(() => {
    if (innings.length === 1 && innings[0].completed) {
      setBattingTeam(
        innings[0].batting_team_id === match.team_a_id
          ? match.team_b_id
          : match.team_a_id
      );
    }
  }, [innings, match.team_a_id, match.team_b_id]);

  /** Save the live state on the innings (pickers, swap strike). */
  async function persistLive(state: CricketLiveState) {
    setInnings((list) =>
      list.map((i) => (i.id === state.inningsId ? { ...i, live_state: state } : i))
    );
    const { error } = await getSupabase()
      .from("cricket_innings")
      .update({ live_state: state })
      .eq("id", state.inningsId);
    if (error) alert(formatDbError(error));
  }

  /** Adds the batter to the scorecard at the next batting position. */
  async function insertBattingLine(inningsId: string, playerId: string) {
    const rows = batting.filter((b) => b.innings_id === inningsId);
    if (rows.some((b) => b.player_id === playerId)) return;
    const order = rows.reduce((m, b) => Math.max(m, b.batting_order), 0) + 1;
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("cricket_batting")
      .insert({ innings_id: inningsId, player_id: playerId, batting_order: order })
      .select()
      .single();
    if (error) {
      // Another device may have added them already.
      const { data: ex } = await supabase
        .from("cricket_batting")
        .select("*")
        .eq("innings_id", inningsId)
        .eq("player_id", playerId)
        .maybeSingle();
      if (!ex) throw error;
      setBatting((list) => [...list, ex as CricketBatting]);
      return;
    }
    setBatting((list) => [...list, data as CricketBatting]);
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

  function mkCtx(ls: CricketLiveState, after: CricketLiveState) {
    return {
      inningsId: ls.inningsId,
      strikerId: ls.striker,
      bowlerId: ls.bowler,
      strikerOrder: strikerOrder(),
      liveBefore: { ...ls },
      liveAfter: after,
    };
  }

  /** After a ball: open whichever picker is needed next (new batter, then bowler). */
  function promptNext(after: CricketLiveState, overComplete: boolean) {
    const p = nextPicker(after);
    setPicker(p);
    if (overComplete) {
      setMsg(
        p === "bowler"
          ? "Over complete — pick next bowler"
          : "Over complete — pick new batter, then next bowler"
      );
    }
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
        live_state: {
          inningsId: "",
          inningsNumber: setupInnings,
          battingTeamId: battingTeam,
          striker: "",
          nonStriker: "",
          bowler: "",
          nextOrder: 0,
          ballsInOver: 0,
        },
      })
      .select()
      .single();
    if (error) {
      setBusy(false);
      alert(error.message);
      return;
    }
    // live_state needs the new innings id
    await persistLive({ ...(data.live_state as CricketLiveState), inningsId: data.id });
    await refresh();
    setBusy(false);
    setPicker("striker");
  }

  async function pickPlayer(id: string) {
    if (!live) return;
    const next = { ...live };

    if (picker === "fielder" && wicket) {
      setPicker(null);
      await finishDismissal({ ...wicket, fielderId: id });
      return;
    }
    if (picker === "out_batsman" && wicket) {
      setWicket({ ...wicket, outId: id });
      setPicker("fielder");
      return;
    }

    setBusy(true);
    try {
      if (picker === "striker") {
        next.striker = id;
        await insertBattingLine(live.inningsId, id);
      } else if (picker === "non_striker") {
        next.nonStriker = id;
        await insertBattingLine(live.inningsId, id);
      } else if (picker === "bowler") {
        next.bowler = id;
        setMsg("");
      }
      await persistLive(next);
      setPicker(nextPicker(next));
    } catch (e) {
      alert(formatDbError(e));
    } finally {
      setBusy(false);
    }
  }

  async function onLegalRuns(r: number) {
    if (!live?.striker || !live.bowler) return;
    setMsg("");
    setBusy(true);
    try {
      const { live: nl, overComplete } = afterLegalRuns(live, r);
      applyState(await scoreLegalRuns(getSupabase(), mkCtx(live, nl), r));
      if (overComplete) promptNext(nl, true);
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
      const nl = r % 2 === 1 ? swapStriker(live) : { ...live };
      applyState(await scoreNoBallRuns(getSupabase(), mkCtx(live, nl), r));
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
          liveAfter: { ...live },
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
    }

    setBusy(true);
    try {
      if (kind === "retired_hurt") {
        const after = {
          ...live,
          striker: outId === live.striker ? "" : live.striker,
          nonStriker: outId === live.nonStriker ? "" : live.nonStriker,
        };
        applyState(
          await scoreRetireHurt(getSupabase(), { ...mkCtx(live, after), outId })
        );
        promptNext(after, false);
      } else {
        const { live: afterOut, overComplete } = afterDismissal(
          live,
          outId,
          w.runsBeforeOut,
          w.legalBall
        );
        applyState(
          await scoreDismissal(getSupabase(), {
            ...mkCtx(live, afterOut),
            outId,
            kind,
            fielderId: w.fielderId,
            runsBeforeOut: w.runsBeforeOut,
            legalBall: w.legalBall,
            creditBowlerWicket: credit,
            dismissalLabel: label,
            noBall: w.noBall,
          })
        );
        promptNext(afterOut, overComplete);
      }
      setUi("main");
      setWicket(null);
    } catch (e) {
      alert(formatDbError(e));
    } finally {
      setBusy(false);
    }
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
        setUi("main");
        setWicket(null);
        setPicker(null);
        setMsg("");
      }
    } catch (e) {
      alert(formatDbError(e));
    } finally {
      setBusy(false);
    }
  }

  async function finishMatch(list: CricketInnings[]) {
    const [first, second] = list;
    let winner: string | null = null;
    if (first.total_runs > second.total_runs) winner = first.batting_team_id;
    else if (second.total_runs > first.total_runs)
      winner = second.batting_team_id;
    const { error } = await getSupabase()
      .from("matches")
      .update({ status: "completed", winner_team_id: winner })
      .eq("id", match.id);
    if (error) throw error;
    setMatchDone(true);
  }

  async function handleEndInningsClick() {
    if (!current) return;
    const n = current.innings_number;
    const ok = window.confirm(
      n === 2
        ? "End innings 2? This completes the match and records the result."
        : `End innings 1 at ${current.total_runs}/${current.total_wickets}? You can reopen it until innings 2 starts.`
    );
    if (!ok) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { error } = await supabase
        .from("cricket_innings")
        .update({ completed: true })
        .eq("id", current.id);
      if (error) throw error;
      const list = innings.map((i) =>
        i.id === current.id ? { ...i, completed: true } : i
      );
      setInnings(list);
      setPicker(null);
      setUi("main");
      setMsg("");
      if (n === 2 && list.length >= 2) await finishMatch(list);
    } catch (e) {
      alert(formatDbError(e));
    } finally {
      setBusy(false);
    }
  }

  /** Undo an accidental "End innings 1" (only before innings 2 starts). */
  async function reopenInnings(inn: CricketInnings) {
    if (!window.confirm(`Reopen innings ${inn.innings_number} and keep scoring?`)) return;
    setBusy(true);
    try {
      const { error } = await getSupabase()
        .from("cricket_innings")
        .update({ completed: false })
        .eq("id", inn.id);
      if (error) throw error;
      await refresh();
    } catch (e) {
      alert(formatDbError(e));
    } finally {
      setBusy(false);
    }
  }

  const needsNewInnings =
    loaded &&
    !current &&
    innings.length < 2 &&
    !matchDone &&
    match.status !== "completed";

  const reopenable =
    needsNewInnings && innings.length === 1 ? innings[0] : undefined;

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

  const pickerList = () => {
    if (!live) return [];
    if (picker === "fielder") return fielders();
    if (picker === "bowler") {
      // No bowler bowls two overs in a row (unless there's nobody else).
      const all = fielders();
      const others = all.filter((p) => p.id !== live.prevBowler);
      return others.length > 0 ? others : all;
    }
    if (picker === "out_batsman")
      return [live.striker, live.nonStriker]
        .map((id) => squadBatters(live.battingTeamId).find((p) => p.id === id))
        .filter(Boolean) as Player[];
    return remainingBatters().filter(
      (p) => p.id !== live.striker && p.id !== live.nonStriker
    );
  };

  const pickerTitle = () => {
    if (!picker) return "";
    if (picker === "bowler" && live?.prevBowler)
      return `bowler (not ${pname(live.prevBowler)} — bowled last over)`;
    return picker.replace("_", " ");
  };

  if (matchDone || match.status === "completed") {
    return (
      <p className="card text-center text-[var(--accent)]">Match completed.</p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {current && (
        <div className="card text-center">
          <p className="text-xs uppercase text-[var(--muted)]">
            Innings {current.innings_number}
          </p>
          <p className="text-4xl font-bold tabular-nums">
            {current.total_runs}/{current.total_wickets}
          </p>
          <p className="text-sm text-[var(--muted)]">
            {formatOvers(current.total_overs)} ov · ball{" "}
            {(live?.ballsInOver ?? 0) + 1}/6 · extras {current.extras}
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
          {reopenable && (
            <button
              type="button"
              disabled={busy}
              onClick={() => reopenInnings(reopenable)}
              className="text-sm text-[var(--muted)] underline"
            >
              Ended innings 1 by mistake? Reopen it
            </button>
          )}
        </div>
      )}

      {live && !readyToScore && !picker && ui === "main" && (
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
                  disabled={busy}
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
              if (picker === "fielder" || picker === "out_batsman") {
                setWicket(null);
                setUi("main");
              }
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
              disabled={busy}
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

      {ui === "noball" && live && !picker && (
        <div className="card flex flex-col gap-2">
          <p className="font-medium">No ball — runs off the bat (+1 penalty)</p>
          <div className="grid grid-cols-4 gap-2">
            {[0, 1, 2, 3, 4, 6].map((n) => (
              <button
                key={n}
                type="button"
                disabled={busy}
                onClick={() => onNoBallRuns(n)}
                className="tap-target bg-[var(--surface-2)]"
              >
                +{n}
              </button>
            ))}
          </div>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Run out on the no ball (+1 penalty)
          </p>
          <div className="grid grid-cols-2 gap-2">
            {[0, 1, 2, 3].map((r) => (
              <button
                key={r}
                type="button"
                disabled={busy}
                onClick={() => {
                  setWicket({
                    kind: "run_out",
                    runsBeforeOut: r,
                    legalBall: false,
                    noBall: true,
                  });
                  setPicker("out_batsman");
                }}
                className="tap-target bg-red-600/70 text-sm"
              >
                Run out after {r} run{r !== 1 ? "s" : ""}
              </button>
            ))}
          </div>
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
            disabled={busy}
            className="tap-target bg-[var(--surface-2)]"
            onClick={() =>
              finishDismissal({
                kind: "bowled",
                runsBeforeOut: 0,
                legalBall: true,
                outId: live.striker,
              })
            }
          >
            Bowled
          </button>
          <button
            type="button"
            disabled={busy}
            className="tap-target bg-[var(--surface-2)]"
            onClick={() => {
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
          {[0, 1, 2, 3].map((r) => (
            <button
              key={r}
              type="button"
              disabled={busy}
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
            disabled={busy}
            className="tap-target border border-white/20"
            onClick={() =>
              finishDismissal({
                kind: "retired_hurt",
                runsBeforeOut: 0,
                legalBall: false,
                outId: live.striker,
              })
            }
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

      {current && (
        <button
          type="button"
          disabled={busy}
          onClick={handleEndInningsClick}
          className="tap-target border border-amber-400/50 bg-amber-500/10"
        >
          End innings {current.innings_number}
          {!live?.striker || !live?.nonStriker
            ? " (all out or incomplete lineup)"
            : ""}
        </button>
      )}

      {current && (
        <details className="card text-sm">
          <summary className="cursor-pointer font-medium">Scorecard</summary>
          <ul className="mt-2 space-y-1">
            {batting
              .filter((b) => b.innings_id === current.id)
              .sort((a, b) => a.batting_order - b.batting_order)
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
