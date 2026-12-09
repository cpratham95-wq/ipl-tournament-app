/** Decimal overs: 3.4 = 3 overs 4 balls */
export function oversToBalls(overs: number): number {
  const whole = Math.floor(overs);
  const balls = Math.round((overs - whole) * 10);
  return whole * 6 + balls;
}

export function ballsToOvers(balls: number): number {
  const whole = Math.floor(balls / 6);
  const rem = balls % 6;
  return whole + rem / 10;
}

export function addBallToOvers(currentOvers: number): number {
  return ballsToOvers(oversToBalls(currentOvers) + 1);
}

export function economy(runs: number, overs: number): string {
  const b = oversToBalls(overs);
  if (b === 0) return "—";
  return ((runs / b) * 6).toFixed(1);
}

export function strikeRate(runs: number, balls: number): string {
  if (balls === 0) return "—";
  return ((runs / balls) * 100).toFixed(1);
}

export function formatOvers(overs: number): string {
  const whole = Math.floor(overs);
  const balls = Math.round((overs - whole) * 10);
  return `${whole}.${balls}`;
}