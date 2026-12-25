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

/**
 * American -> British. The interface reads American, and a user who types
 * "colour" or "centre" still finds the tool: every name is searched in both
 * spellings, so a half-typed word matches too.
 */
const BRITISH: readonly (readonly [RegExp, string])[] = [
  [/color/g, "colour"],
  [/center/g, "centre"],
  [/aluminum/g, "aluminium"],
  [/gray/g, "grey"],
  [/mold/g, "mould"],
  [/miter/g, "mitre"],
  [/fiber/g, "fibre"],
  [/millimeter/g, "millimetre"],
  [/modeling/g, "modelling"],
  [/\bstory/g, "storey"],
  [/catalog/g, "catalogue"],
];

/** `name` in lower case, then in British spelling where that differs. */
function spellings(name: string): string[] {
  const american = name.toLowerCase();
  const british = BRITISH.reduce(
    (text, [from, to]) => text.replace(from, to),
    american,
  );
  return british === american ? [american] : [american, british];
}

/** How well `query` matches `entry`: 0 = no match, higher = better. */
export function commandScore(entry: CommandEntry, query: string): number {
  const q = query.trim().toLowerCase();
  if (q === "") return 1;
  const labels = spellings(entry.label);
  if (labels.includes(q)) return 100;
  const names = (entry.keywords ?? []).flatMap(spellings);
  // Another tool's exact name for it ("boss") beats a label that only starts
  // the same way ("cut" is Extrude's cut before it is "Cut list").
  if (names.includes(q)) return 90;
  if (labels.some((label) => label.startsWith(q))) return 80;
  // Every word of a multi-word name counts, so "wizard hole" still finds it.
  const words = [...labels, ...names]
    .flatMap((name) => name.split(/[^a-z0-9]+/))
    .filter((w) => w !== "");
  const tokens = q.split(/\s+/);
  if (tokens.every((t) => words.some((w) => w.startsWith(t)))) {
    // A whole name that starts with the query beats words picked from several.
    return names.some((name) => name.startsWith(q)) ? 60 : 50;
  }
  return [...labels, ...names].some((name) => name.includes(q)) ? 20 : 0;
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
