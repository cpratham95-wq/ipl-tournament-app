const KEY = "tournament_scorer_ok";

export function isScorerUnlocked(): boolean {
  if (typeof window === "undefined") return false;
  return sessionStorage.getItem(KEY) === "1";
}

export function setScorerUnlocked(): void {
  sessionStorage.setItem(KEY, "1");
}

export function clearScorerUnlock(): void {
  sessionStorage.removeItem(KEY);
}