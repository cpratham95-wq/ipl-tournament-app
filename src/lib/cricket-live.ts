export type CricketLiveState = {
  inningsId: string;
  inningsNumber: 1 | 2;
  battingTeamId: string;
  striker: string;
  nonStriker: string;
  bowler: string;
  nextOrder: number;
  /** Legal balls bowled in the current over (0–5; becomes 6 then resets) */
  ballsInOver: number;
};

export const LIVE_KEY = (matchId: string) => `cricket_live_${matchId}`;

export function swapStriker(live: CricketLiveState): CricketLiveState {
  return {
    ...live,
    striker: live.nonStriker,
    nonStriker: live.striker,
  };
}

/** After a legal delivery with runs scored by the batsmen */
export function afterLegalRuns(
  live: CricketLiveState,
  runs: number
): { live: CricketLiveState; overComplete: boolean } {
  let next = { ...live };
  if (runs % 2 === 1) next = swapStriker(next);
  next.ballsInOver += 1;
  let overComplete = false;
  if (next.ballsInOver >= 6) {
    overComplete = true;
    next.ballsInOver = 0;
    next = swapStriker(next);
  }
  return { live: next, overComplete };
}

export function afterRunoutRuns(
  live: CricketLiveState,
  runs: number,
  legalBall: boolean
): { live: CricketLiveState; overComplete: boolean } {
  let next = { ...live };
  if (runs % 2 === 1) next = swapStriker(next);
  let overComplete = false;
  if (legalBall) {
    next.ballsInOver += 1;
    if (next.ballsInOver >= 6) {
      overComplete = true;
      next.ballsInOver = 0;
      next = swapStriker(next);
    }
  }
  return { live: next, overComplete };
}