/**
 * COMMAND SEARCH (benchmark 2026-12, top-15 item 14) — the pure half.
 *
 * Fusion's S box and SolidWorks' command search: type part of a command's
 * name and run it, so a command buried in a menu (Draft under Modify > more)
 * is three keystrokes away, and a user who does not know a shortcut learns it
 * from the row. No store, no DOM: `CommandSearch` draws what this ranks.
 */

/** One runnable command. */
export interface CommandEntry {
  /** Stable id; also the row's test id suffix (`command-<id>`). */
  id: string;
  /** What the interface calls it: "Extrude", "Top view". */
  label: string;
  /** The group it belongs to, printed on the row: "Create", "View". */
  group: string;
  /** Other words a user may type for it: "pocket" for Extrude, "fit". */
  keywords?: readonly string[];
  /** The shortcut, in the key card's vocabulary (`formatChord` input). */
  keys?: string;
  /** Null when it can run; else why not ("needs a body"), shown on the row. */
  unavailable: string | null;
  run: () => void;
}

/** How well `query` matches `entry`: 0 = no match, higher = better. */
export function commandScore(entry: CommandEntry, query: string): number {
  const q = query.trim().toLowerCase();
  if (q === "") return 1;
  const label = entry.label.toLowerCase();
  if (label === q) return 100;
  if (label.startsWith(q)) return 80;
  const words = [
    ...label.split(/[^a-z0-9]+/),
    ...(entry.keywords ?? []).map((k) => k.toLowerCase()),
  ].filter((w) => w !== "");
  const tokens = q.split(/\s+/);
  if (tokens.every((t) => words.some((w) => w.startsWith(t)))) return 60;
  if (label.includes(q)) return 40;
  if ((entry.keywords ?? []).some((k) => k.toLowerCase().includes(q))) {
    return 20;
  }
  return 0;
}

/**
 * The commands matching `query`, best first; a command that can run ranks
 * ahead of one that cannot at the same score, and ties keep the given order
 * (the band's left-to-right order, which is what a user scans).
 */
export function rankCommands(
  commands: readonly CommandEntry[],
  query: string,
): CommandEntry[] {
  return commands
    .map((entry, index) => ({
      entry,
      index,
      score: commandScore(entry, query),
    }))
    .filter((row) => row.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(a.entry.unavailable !== null) -
          Number(b.entry.unavailable !== null) ||
        a.index - b.index,
    )
    .map((row) => row.entry);
}
