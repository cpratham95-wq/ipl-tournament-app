type PostgrestLike = {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
};

export function formatDbError(err: unknown): string {
  if (err && typeof err === "object") {
    const e = err as PostgrestLike;
    const parts = [e.message, e.details, e.hint, e.code && `code: ${e.code}`].filter(
      Boolean
    );
    if (parts.length) return parts.join(" — ");
  }
  if (err instanceof Error) return err.message;
  return String(err ?? "Unknown error");
}