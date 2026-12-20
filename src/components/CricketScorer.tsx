"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  afterDismissal,
  afterLegalRuns,
  afterNoBall,
  afterRetirement,
  afterWide,
  type CricketLiveState,
  type RunOutEnd,
  swapStriker,
} from "@/lib/cricket-live";
import { formatOvers, oversToBalls } from "@/lib/cricket";
import {
  allowedOnFreeHit,
  creditsBowler,
  dismissalLabel,
  eligibleBowlers,
  inningsStatus,
  isOut,
  isSuperOver,
  resultOf,
  type DismissalKind,
  type MatchRules,
} from "@/lib/cricket-rules";
import { formatDbError } from "@/lib/errors";
import {
  scoreDismissal,
  scoreLegalRuns,
  scoreNoBallRuns,
  scoreRetireHurt,
  scoreWide,
  undoLastCricketEvent,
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
  /** Called after a late player is added to the squad. */
  onSquadChanged: () => void;
};

type WicketFlow = {
  kind: DismissalKind;
  runsBeforeOut: number;
  legalBall: boolean;
  noBall?: boolean;
  fielderId?: string;
  outId?: string;
  end?: RunOutEnd;
};

type Picker =
  | "striker"
  | "non_striker"
  | "bowler"
  | "fielder"
  | "out_batsman"
  | "end";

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

const REASON_TEXT = {
  overs: "Overs complete",
  all_out: "All out",
  target: "Target reached",
} as const;

export function CricketScorer({
  match,
  teamA,
  teamB,
  playersA,
  playersB,
  squadIds,
  onSquadChanged,
}: Props) {
  const [innings, setInnings] = useState<CricketInnings[]>([]);
  const [batting, setBatting] = useState<CricketBatting[]>([]);
  const [bowling, setBowling] = useState<CricketBowling[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [battingTeam, setBattingTeam] = useState(match.team_a_id);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [ui, setUi] = useState<"main" | "noball" | "wicket">("main");
  const [wicket, setWicket] = useState<WicketFlow | null>(null);
  const [busy, setBusy] = useState(false);
  const [matchDone, setMatchDone] = useState(false);
  const [msg, setMsg] = useState("");
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [newPlayerTeam, setNewPlayerTeam] = useState(teamA.id);
  const [newPlayerName, setNewPlayerName] = useState("");

  const rules: MatchRules = {
    oversLimit: match.overs_limit ?? null,
    oversPerBowler: match.overs_per_bowler ?? 1,
  };

  const current = currentOf(innings);
  const live = liveOf(current);
  const byNumber = (n: number) => innings.find((i) => i.innings_number === n);

  const allPlayers = [...playersA, ...playersB];
  const pname = (id: string) =>
    allPlayers.find((p) => p.id === id)?.name ?? "?";
  const teamName = (id: string) => (id === teamA.id ? teamA.name : teamB.name);

  const otherTeam = (t: string) => (t === teamA.id ? teamB.id : teamA.id);

  const squadOf = (teamId: string) =>
    (teamId === teamA.id ? playersA : playersB).filter((p) =>
      squadIds.has(p.id)
    );
  const squadSize = (teamId: string) => squadOf(teamId).length;

  const status = current
    ? inningsStatus(current, innings, rules, squadSize(current.batting_team_id))
    : null;

  const battingRow = (playerId: string) =>
    live
      ? batting.find(
          (b) => b.innings_id === live.inningsId && b.player_id === playerId
        )
      : undefined;
  const isDismissed = (playerId: string) => isOut(battingRow(playerId)?.dismissal);

  const fielders = () => (live ? squadOf(otherTeam(live.battingTeamId)) : []);

  // Bumped on every local write. A refetch that started before the latest
  // write is stale and must not overwrite what that write returned.
  const writeSeq = useRef(0);

  const applyState = useCallback((s: MatchScoreState) => {
    writeSeq.current++;
    setInnings(s.innings);
    setBatting(s.batting);
    setBowling(s.bowling);
  }, []);

  const refresh = useCallback(async () => {
    const seq = writeSeq.current;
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
    if (seq !== writeSeq.current) return; // a newer local write landed meanwhile
    setInnings(list);
    setBatting(b);
    setBowling(w);
    setLoaded(true);
    if (match.status === "completed") setMatchDone(true);
  }, [match.id, match.status]);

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

  // ── what comes next ──────────────────────────────────────────────────────

  const i1 = byNumber(1);
  const i2 = byNumber(2);
  const i3 = byNumber(3);
  const last = innings[innings.length - 1];
  const tiePending = Boolean(
    i1?.completed &&
      i2?.completed &&
      i1.total_runs === i2.total_runs &&
      !match.tie_resolution &&
      innings.length === 2 &&
      !matchDone
  );

  const nextInnings: 1 | 2 | 3 | 4 | null = (() => {
    if (!loaded || current || matchDone || match.status === "completed") return null;
    if (innings.length === 0) return 1;
    if (innings.length === 1 && i1?.completed) return 2;
    if (innings.length === 2 && match.tie_resolution === "super_over") return 3;
    if (innings.length === 3 && i3?.completed) return 4;
    return null;
  })();

  // Default batting side for the next innings.
  useEffect(() => {
    if (nextInnings === 2 && i1) setBattingTeam(otherTeam(i1.batting_team_id));
    // Super over: the side that batted second in the match bats first.
    if (nextInnings === 3 && i2) setBattingTeam(i2.batting_team_id);
    if (nextInnings === 4 && i3) setBattingTeam(otherTeam(i3.batting_team_id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextInnings, i1?.batting_team_id, i2?.batting_team_id, i3?.batting_team_id]);

  // ── persistence helpers ──────────────────────────────────────────────────

  /** Save the live state on the innings (pickers, swap strike). */
  async function persistLive(state: CricketLiveState) {
    writeSeq.current++;
    setInnings((list) =>
      list.map((i) => (i.id === state.inningsId ? { ...i, live_state: state } : i))
    );
    const { error } = await getSupabase()
      .from("cricket_innings")
      .update({ live_state: state })
      .eq("id", state.inningsId);
    writeSeq.current++; // a refetch that started mid-save may have read the old state
    if (error) alert(formatDbError(error));
  }

  /** Adds the batter at the next batting position, or brings back a retired-hurt batter. */
  async function insertBattingLine(inningsId: string, playerId: string) {
    const supabase = getSupabase();
    const rows = batting.filter((b) => b.innings_id === inningsId);
    const existing = rows.find((b) => b.player_id === playerId);
    if (existing) {
      if (existing.dismissal === "retired hurt") {
        const { error } = await supabase
          .from("cricket_batting")
          .update({ dismissal: null })
          .eq("id", existing.id);
        if (error) throw error;
        setBatting((list) =>
          list.map((b) => (b.id === existing.id ? { ...b, dismissal: null } : b))
        );
      }
      return;
    }
    const order = rows.reduce((m, b) => Math.max(m, b.batting_order), 0) + 1;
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

  async function updateMatch(fields: Partial<Match>) {
    const { error } = await getSupabase().from("matches").update(fields).eq("id", match.id);
    if (error) throw error;
  }

  function strikerOrder() {
    return (live && battingRow(live.striker)?.batting_order) || 1;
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

  /** Runs an action with the busy flag and an alert on failure. */
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      const text = formatDbError(e);
      if (text.includes("STALE_SCORER")) {
        await refresh();
        alert(text.replace(/^.*STALE_SCORER:\s*/, "").replace(/\s*—\s*code:.*$/, ""));
      } else {
        alert(text);
      }
    } finally {
      setBusy(false);
    }
  }

  // ── innings lifecycle ────────────────────────────────────────────────────

  function createInnings(n: 1 | 2 | 3 | 4) {
    return run(async () => {
      const { data, error } = await getSupabase()
        .from("cricket_innings")
        .insert({ match_id: match.id, innings_number: n, batting_team_id: battingTeam })
        .select()
        .single();
      if (error) throw error;
      await persistLive({
        inningsId: data.id,
        inningsNumber: n,
        battingTeamId: battingTeam,
        striker: "",
        nonStriker: "",
        bowler: "",
        nextOrder: 0,
        ballsInOver: 0,
      });
      await refresh();
      setMsg("");
      setPicker("striker");
    });
  }

  async function finishMatch(winner: string | null, text: string, tie?: "shared") {
    await updateMatch({
      status: "completed",
      winner_team_id: winner,
      result_text: text,
      ...(tie ? { tie_resolution: tie } : {}),
    });
    setMatchDone(true);
  }

  function endInnings() {
    if (!current) return;
    const n = current.innings_number;
    if (!status?.done) {
      const ok = window.confirm(
        n === 2 || n === 4
          ? `End innings ${n} now? This decides the result.`
          : `End innings ${n} at ${current.total_runs}/${current.total_wickets}? You can reopen it until the next innings starts.`
      );
      if (!ok) return;
    }
    return run(async () => {
      const { error } = await getSupabase()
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
      if (n === 2 || n === 4) {
        const first = list.find((i) => i.innings_number === n - 1)!;
        const r = resultOf(first, current, squadSize(current.batting_team_id), teamName);
        if (!r.tie) await finishMatch(r.winner, r.text);
        else if (n === 4) await finishMatch(null, r.text, "shared");
        // innings 2 tie: the scorer chooses super over or shared points
      }
    });
  }

  /** Undo an accidental "End innings" (only before the next innings starts). */
  function reopenInnings(inn: CricketInnings) {
    if (!window.confirm(`Reopen innings ${inn.innings_number} and keep scoring?`)) return;
    return run(async () => {
      const { error } = await getSupabase()
        .from("cricket_innings")
        .update({ completed: false })
        .eq("id", inn.id);
      if (error) throw error;
      await refresh();
    });
  }

  function resolveTie(choice: "super_over" | "shared") {
    return run(async () => {
      if (choice === "shared") {
        await finishMatch(null, "Match tied — points shared", "shared");
      } else {
        await updateMatch({ tie_resolution: "super_over" });
      }
    });
  }

  // ── settings and squad ───────────────────────────────────────────────────

  const oversEditable = !i2; // until innings 2 starts
  const minOvers = Math.max(1, Math.ceil(oversToBalls(i1?.total_overs ?? 0) / 6));

  function setOversLimit(v: number | null) {
    return run(() => updateMatch({ overs_limit: v }));
  }
  function setOversPerBowler(v: number) {
    return run(() => updateMatch({ overs_per_bowler: Math.max(1, v) }));
  }

  function addToSquad(playerId: string) {
    return run(async () => {
      const { error } = await getSupabase()
        .from("match_squads")
        .insert({ match_id: match.id, player_id: playerId });
      if (error) throw error;
      onSquadChanged();
    });
  }

  function addNewPlayer() {
    const name = newPlayerName.trim();
    if (!name) return;
    return run(async () => {
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from("players")
        .insert({ team_id: newPlayerTeam, name })
        .select()
        .single();
      if (error) throw error;
      const r = await supabase
        .from("match_squads")
        .insert({ match_id: match.id, player_id: data.id });
      if (r.error) throw r.error;
      setNewPlayerName("");
      onSquadChanged();
    });
  }

  // ── scoring ──────────────────────────────────────────────────────────────

  function pickPlayer(id: string) {
    if (!live) return;
    if (picker === "fielder" && wicket) {
      const w = { ...wicket, fielderId: id };
      if (w.kind === "run_out") {
        setWicket(w);
        setPicker("end");
      } else {
        setPicker(null);
        return finishDismissal(w);
      }
      return;
    }
    if (picker === "out_batsman" && wicket) {
      const w = { ...wicket, outId: id };
      if (w.kind === "run_out") {
        setWicket(w);
        setPicker("fielder");
      } else {
        setPicker(null);
        return finishDismissal(w);
      }
      return;
    }
    return run(async () => {
      const next = { ...live };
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
    });
  }

  function pickEnd(end: RunOutEnd) {
    if (!wicket) return;
    setPicker(null);
    return finishDismissal({ ...wicket, end });
  }

  function onLegalRuns(r: number) {
    if (!live?.striker || !live.bowler) return;
    setMsg("");
    return run(async () => {
      const res = afterLegalRuns(live, r);
      applyState(await scoreLegalRuns(getSupabase(), mkCtx(live, res.live), r, res.maiden));
      if (res.overComplete) promptNext(res.live, true);
    });
  }

  function onNoBallRuns(r: number) {
    if (!live?.striker || !live.bowler) return;
    setMsg("");
    return run(async () => {
      const nl = afterNoBall(live, r);
      applyState(await scoreNoBallRuns(getSupabase(), mkCtx(live, nl), r));
      setUi("main");
    });
  }

  function onWide() {
    if (!live?.bowler) return;
    setMsg("");
    return run(async () => {
      applyState(
        await scoreWide(getSupabase(), {
          inningsId: live.inningsId,
          bowlerId: live.bowler,
          liveBefore: { ...live },
          liveAfter: afterWide(live),
        })
      );
    });
  }

  function finishDismissal(w: WicketFlow) {
    if (!live) return;
    const outId = w.outId ?? live.striker;
    const kind = w.kind;
    return run(async () => {
      if (kind === "retired_hurt") {
        const after = afterRetirement(live, outId);
        applyState(await scoreRetireHurt(getSupabase(), { ...mkCtx(live, after), outId }));
        promptNext(after, false);
      } else if (kind === "retired_out") {
        const after = afterRetirement(live, outId);
        applyState(
          await scoreDismissal(getSupabase(), {
            ...mkCtx(live, after),
            outId,
            kind,
            runsBeforeOut: 0,
            legalBall: false,
            creditBowlerWicket: false,
            dismissalLabel: dismissalLabel(kind, pname(live.bowler)),
          })
        );
        promptNext(after, false);
      } else {
        const res = afterDismissal(live, outId, w.runsBeforeOut, w.legalBall, {
          noBall: w.noBall,
          end: w.end,
        });
        applyState(
          await scoreDismissal(getSupabase(), {
            ...mkCtx(live, res.live),
            outId,
            kind,
            fielderId: w.fielderId,
            runsBeforeOut: w.runsBeforeOut,
            legalBall: w.legalBall,
            creditBowlerWicket: creditsBowler(kind),
            dismissalLabel: dismissalLabel(
              kind,
              pname(live.bowler),
              w.fielderId ? pname(w.fielderId) : undefined,
              w.fielderId === live.bowler
            ),
            noBall: w.noBall,
            maiden: res.maiden,
          })
        );
        promptNext(res.live, res.overComplete);
      }
      setUi("main");
      setWicket(null);
    });
  }

  function onUndo() {
    if (!live) return;
    return run(async () => {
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
    });
  }

  // ── derived UI state ─────────────────────────────────────────────────────

  const reopenable =
    nextInnings !== null && last?.completed ? last : tiePending ? last : undefined;

  const readyToScore = Boolean(
    live?.striker && live.nonStriker && live.bowler && !picker && ui === "main" && !status?.done
  );

  const remainingBatters = () =>
    live ? squadOf(live.battingTeamId).filter((p) => !isDismissed(p.id)) : [];

  const bowlerChoice = () =>
    eligibleBowlers(
      fielders(),
      bowling.filter((b) => b.innings_id === live?.inningsId),
      live?.prevBowler,
      isSuperOver(current?.innings_number ?? 1) ? 1 : rules.oversPerBowler
    );

  const pickerList = (): Player[] => {
    if (!live) return [];
    if (picker === "fielder") return fielders();
    if (picker === "bowler") return bowlerChoice().list;
    if (picker === "out_batsman")
      return [live.striker, live.nonStriker]
        .map((id) => squadOf(live.battingTeamId).find((p) => p.id === id))
        .filter(Boolean) as Player[];
    return remainingBatters().filter(
      (p) => p.id !== live.striker && p.id !== live.nonStriker
    );
  };

  const pickerTitle = () => {
    if (!picker) return "";
    if (picker === "bowler") {
      const c = bowlerChoice();
      if (c.relaxed) return "bowler (everyone has bowled their overs)";
      if (live?.prevBowler) return `bowler (not ${pname(live.prevBowler)} — bowled last over)`;
    }
    if (picker === "fielder" && wicket?.kind === "stumped") return "wicket-keeper";
    if (picker === "fielder" && wicket?.kind === "caught") return "catcher (pick the bowler for c & b)";
    if (picker === "out_batsman") return "batter who is out";
    return picker.replace("_", " ");
  };

  const wicketOptions: { kind: DismissalKind; label: string }[] = [
    { kind: "bowled", label: "Bowled" },
    { kind: "caught", label: "Caught — pick catcher" },
    { kind: "stumped", label: "Stumped — pick keeper" },
    { kind: "hit_wicket", label: "Hit wicket" },
  ];

  function startWicket(kind: DismissalKind) {
    if (!live) return;
    if (kind === "bowled" || kind === "hit_wicket") {
      return finishDismissal({ kind, runsBeforeOut: 0, legalBall: true, outId: live.striker });
    }
    if (kind === "caught" || kind === "stumped") {
      setWicket({ kind, runsBeforeOut: 0, legalBall: true, outId: live.striker });
      setPicker("fielder");
      return;
    }
    // retirements: pick which batter
    setWicket({ kind, runsBeforeOut: 0, legalBall: false });
    setPicker("out_batsman");
  }

  function startRunOut(runs: number, noBall: boolean) {
    setWicket({ kind: "run_out", runsBeforeOut: runs, legalBall: !noBall, noBall });
    setPicker("out_batsman");
  }

  if (matchDone || match.status === "completed") {
    return (
      <p className="card text-center text-[var(--accent)]">
        {match.result_text ?? "Match completed."}
      </p>
    );
  }

  const inningsTitle = (n: number) =>
    n === 3 ? "Super over 1" : n === 4 ? "Super over 2" : `Innings ${n}`;

  return (
    <div className="flex flex-col gap-4">
      {current && (
        <div className="card text-center">
          <p className="text-xs uppercase text-[var(--muted)]">
            {inningsTitle(current.innings_number)} · {teamName(current.batting_team_id)}
          </p>
          <p className="text-4xl font-bold tabular-nums">
            {current.total_runs}/{current.total_wickets}
          </p>
          <p className="text-sm text-[var(--muted)]">
            {formatOvers(current.total_overs)}
            {isSuperOver(current.innings_number)
              ? " / 1"
              : rules.oversLimit
                ? ` / ${rules.oversLimit}`
                : ""}{" "}
            ov · ball {(live?.ballsInOver ?? 0) + 1}/6 · extras {current.extras}
            {current.extras > 0 && ` (wd ${current.wides}, nb ${current.no_balls})`}
          </p>
          {status?.target != null && (
            <p className="mt-1 text-sm font-medium">
              Target {status.target}
              {!status.done &&
                ` · need ${status.runsNeeded}${
                  status.ballsLeft != null ? ` off ${status.ballsLeft} ball${status.ballsLeft === 1 ? "" : "s"}` : ""
                }`}
            </p>
          )}
          {live?.freeHit && !status?.done && (
            <p className="mt-2 inline-block rounded bg-amber-400 px-2 py-0.5 text-xs font-bold text-black">
              FREE HIT
            </p>
          )}
        </div>
      )}

      {msg && !status?.done && (
        <p className="text-center text-sm text-amber-300">{msg}</p>
      )}

      {status?.done && current && (
        <div className="card flex flex-col gap-2 text-center">
          <p className="font-semibold text-amber-300">
            {REASON_TEXT[status.reason!]} — innings over
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={endInnings}
            className="tap-target bg-[var(--accent)] text-black"
          >
            End {inningsTitle(current.innings_number).toLowerCase()}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onUndo}
            className="text-sm text-[var(--muted)] underline"
          >
            Undo last ball
          </button>
        </div>
      )}

      {tiePending && (
        <div className="card flex flex-col gap-2 text-center">
          <p className="font-semibold">Match tied at {i1?.total_runs}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => resolveTie("super_over")}
            className="tap-target bg-[var(--accent)] text-black"
          >
            Play a super over (1 over, 2 wickets)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => resolveTie("shared")}
            className="tap-target bg-[var(--surface-2)]"
          >
            Share points (1 each)
          </button>
        </div>
      )}

      {nextInnings && (
        <div className="card flex flex-col gap-3">
          <p className="font-semibold">Start {inningsTitle(nextInnings).toLowerCase()}</p>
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
            onClick={() => createInnings(nextInnings)}
            className="tap-target bg-[var(--accent)] text-black"
          >
            Open innings
          </button>
        </div>
      )}

      {reopenable && (
        <button
          type="button"
          disabled={busy}
          onClick={() => reopenInnings(reopenable)}
          className="text-sm text-[var(--muted)] underline"
        >
          Ended {inningsTitle(reopenable.innings_number).toLowerCase()} by mistake? Reopen it
        </button>
      )}

      {live && !readyToScore && !picker && ui === "main" && !status?.done && (
        <div className="flex flex-col gap-2">
          {!live.striker && (
            <button
              type="button"
              onClick={() => setPicker("striker")}
              className="tap-target bg-[var(--surface-2)]"
            >
              Pick striker
            </button>
          )}
          {!live.nonStriker && (
            <button
              type="button"
              onClick={() => setPicker("non_striker")}
              className="tap-target bg-[var(--surface-2)]"
            >
              Pick non-striker
            </button>
          )}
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

      {picker === "end" && (
        <div className="card flex flex-col gap-2">
          <p className="text-sm font-medium">Where was the wicket broken?</p>
          <p className="text-xs text-[var(--muted)]">
            The new batter comes in at that end.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => pickEnd("striker_end")}
            className="tap-target bg-[var(--surface-2)]"
          >
            Striker&apos;s end (where {pname(live?.striker ?? "")} faced)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => pickEnd("non_striker_end")}
            className="tap-target bg-[var(--surface-2)]"
          >
            Non-striker&apos;s end (bowler&apos;s end)
          </button>
          <button
            type="button"
            className="mt-1 text-sm text-[var(--muted)]"
            onClick={() => {
              setPicker(null);
              setWicket(null);
              setUi("main");
            }}
          >
            Cancel
          </button>
        </div>
      )}

      {picker && picker !== "end" && !status?.done && (
        <div>
          <p className="mb-2 text-sm font-medium first-letter:uppercase">
            Select {pickerTitle()}
          </p>
          {pickerList().length === 0 ? (
            <p className="mb-2 text-sm text-amber-300">
              No one left to select. Add a late player below, or end the innings.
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
                  {battingRow(p.id)?.dismissal === "retired hurt" && " (returning)"}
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
              Wicket / retire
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
          <p className="font-medium">No ball — runs off the bat (+1, next ball free hit)</p>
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
                onClick={() => startRunOut(r, true)}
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
          {live.freeHit && (
            <p className="text-sm text-amber-300">
              Free hit — only a run out is possible.
            </p>
          )}
          {wicketOptions
            .filter((o) => !live.freeHit || allowedOnFreeHit(o.kind))
            .map((o) => (
              <button
                key={o.kind}
                type="button"
                disabled={busy}
                className="tap-target bg-[var(--surface-2)]"
                onClick={() => startWicket(o.kind)}
              >
                {o.label}
              </button>
            ))}
          {[0, 1, 2, 3].map((r) => (
            <button
              key={r}
              type="button"
              disabled={busy}
              className="tap-target text-sm bg-[var(--surface-2)]"
              onClick={() => startRunOut(r, false)}
            >
              Run out after {r} run{r !== 1 ? "s" : ""}
            </button>
          ))}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              className="tap-target border border-white/20 text-sm"
              onClick={() => startWicket("retired_hurt")}
            >
              Retired hurt (can return)
            </button>
            <button
              type="button"
              disabled={busy}
              className="tap-target border border-white/20 text-sm"
              onClick={() => startWicket("retired_out")}
            >
              Retired out
            </button>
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

      {current && !status?.done && (
        <button
          type="button"
          disabled={busy}
          onClick={endInnings}
          className="tap-target border border-amber-400/50 bg-amber-500/10"
        >
          End {inningsTitle(current.innings_number).toLowerCase()} early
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
                      {b.dismissal ?? "not out"}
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

      <details className="card text-sm" open={showAddPlayer} onToggle={(e) => setShowAddPlayer(e.currentTarget.open)}>
        <summary className="cursor-pointer font-medium">Match settings &amp; late players</summary>
        <div className="mt-3 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span>
              Overs per innings
              {!oversEditable && (
                <span className="block text-xs text-[var(--muted)]">Locked once innings 2 starts</span>
              )}
            </span>
            <span className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy || !oversEditable || rules.oversLimit === null}
                onClick={() =>
                  setOversLimit(
                    rules.oversLimit !== null && rules.oversLimit > minOvers
                      ? rules.oversLimit - 1
                      : rules.oversLimit
                  )
                }
                className="h-8 w-8 rounded bg-[var(--surface-2)] disabled:opacity-40"
              >
                −
              </button>
              <span className="w-16 text-center tabular-nums">
                {rules.oversLimit ?? "No limit"}
              </span>
              <button
                type="button"
                disabled={busy || !oversEditable}
                onClick={() =>
                  setOversLimit(rules.oversLimit === null ? Math.max(minOvers, 6) : rules.oversLimit + 1)
                }
                className="h-8 w-8 rounded bg-[var(--surface-2)] disabled:opacity-40"
              >
                +
              </button>
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>Overs per bowler</span>
            <span className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy || rules.oversPerBowler <= 1}
                onClick={() => setOversPerBowler(rules.oversPerBowler - 1)}
                className="h-8 w-8 rounded bg-[var(--surface-2)] disabled:opacity-40"
              >
                −
              </button>
              <span className="w-16 text-center tabular-nums">{rules.oversPerBowler}</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => setOversPerBowler(rules.oversPerBowler + 1)}
                className="h-8 w-8 rounded bg-[var(--surface-2)]"
              >
                +
              </button>
            </span>
          </div>

          <div className="border-t border-white/10 pt-3">
            <p className="mb-2 font-medium">Add a late player</p>
            <div className="mb-2 flex gap-2">
              {[teamA, teamB].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setNewPlayerTeam(t.id)}
                  className={`tap-target flex-1 text-sm ${
                    newPlayerTeam === t.id ? "bg-[var(--cricket)] text-black" : "bg-[var(--surface-2)]"
                  }`}
                >
                  {t.name} ({squadSize(t.id)})
                </button>
              ))}
            </div>
            {(newPlayerTeam === teamA.id ? playersA : playersB)
              .filter((p) => !squadIds.has(p.id)).length > 0 && (
              <div className="mb-2 grid grid-cols-2 gap-2">
                {(newPlayerTeam === teamA.id ? playersA : playersB)
                  .filter((p) => !squadIds.has(p.id))
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={busy}
                      onClick={() => addToSquad(p.id)}
                      className="tap-target bg-[var(--surface-2)] text-sm"
                    >
                      + {p.name}
                    </button>
                  ))}
              </div>
            )}
            <div className="flex gap-2">
              <input
                value={newPlayerName}
                onChange={(e) => setNewPlayerName(e.target.value)}
                placeholder="New player name"
                className="min-w-0 flex-1 rounded bg-[var(--surface-2)] px-3 py-2"
              />
              <button
                type="button"
                disabled={busy || !newPlayerName.trim()}
                onClick={addNewPlayer}
                className="rounded bg-[var(--accent)] px-3 text-black disabled:opacity-40"
              >
                Add
              </button>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}
