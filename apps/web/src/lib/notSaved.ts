import { ChangedElsewhereError } from "./saveOver";

/** What to say when a save failed: what is not saved, and why. A request that
 * never got an answer rejects with the browser's own words ("Failed to fetch"),
 * which say neither. One refused over another window's change says it all. */
export function notSaved(what: string, failure: unknown): string {
  if (failure instanceof ChangedElsewhereError) return failure.message;
  const why =
    failure instanceof TypeError || !(failure instanceof Error)
      ? "The server could not be reached. Check your connection and try again."
      : failure.message;
  return `${what} was not saved. ${why}`;
}
