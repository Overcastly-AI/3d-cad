/**
 * One-press edits of a list (materials, colors) against a model of the truth,
 * over every order of what can happen in up to four steps, as
 * `lib/saveRule.test.ts` does for forms: nothing another window set is replaced
 * without the user having seen it, what it set elsewhere in the list stays, and
 * one window alone is never asked.
 */
import { expect, it, vi } from "vitest";

import { fetchPart, type PartResponse } from "../../api/parts";
import { noteOwnVersion } from "../../api/ownWrites";
import { ChangedElsewhereError } from "../../lib/saveOver";
import { type LastSave, savePart, setsUnseen } from "./savePart";

vi.mock("../../api/parts");

type List = Record<string, string>;
type Reply =
  "answered" | "stored, reply lost" | "stored, cut" | "never" | "late";
type Step =
  | { by: "A"; sets: string; reply: Reply }
  | { by: "A"; does: "sees" | "edits something else" }
  | { by: "B"; sets: [body: string, to: string] }
  | { by: "B"; does: "undo" };

const STEPS: Step[] = [
  ...["steel", "oak"].flatMap((sets) =>
    (
      [
        "answered",
        "stored, reply lost",
        "stored, cut",
        "never",
        "late",
      ] as const
    ).map((reply): Step => ({ by: "A", sets, reply })),
  ),
  { by: "A", does: "sees" },
  { by: "A", does: "edits something else" },
  { by: "B", sets: ["post", "steel"] },
  { by: "B", sets: ["post", "brass"] },
  { by: "B", sets: ["rib", "brass"] },
  { by: "B", does: "undo" },
];

const sequences = function* (length: number): Generator<Step[]> {
  if (length === 0) {
    yield [];
    return;
  }
  for (const head of sequences(length - 1)) {
    for (const step of STEPS) yield [...head, step];
  }
};

const same = (a: List, b: List) =>
  JSON.stringify(Object.entries(a).sort()) ===
  JSON.stringify(Object.entries(b).sort());

/** Each world is a document of its own. */
let worlds = 0;

/** A edits the post; B edits the post or the rib. */
class World {
  readonly id = `part ${(worlds += 1)}`;
  version = 5;
  list: List = { post: "pine" };
  history: List[] = [this.list];
  screen = { version: 5, list: this.list };
  /** What A has seen on the post, or put there. */
  known = "pine";
  sentFor = new Map<number, string[]>();
  last: LastSave<List> = { current: null };
  late: (() => void) | null = null;
  asked = false;
  wrong: string | null = null;

  store(list: List) {
    this.list = list;
    this.version += 1;
    this.history.push(list);
  }

  /** The versions A was told it made; the rule may count more as A's own. */
  readonly answered = new Set<number>();
  heard() {
    this.answered.add(this.version);
    noteOwnVersion(this.id, this.version);
  }

  arrive(version: number, list: List): boolean {
    if (version !== this.version) return false;
    const [was, next] = [this.list.post, list.post];
    // Set in the one version ours could be in, and the same: not to be told
    // from ours.
    let made = version;
    while (this.answered.has(made)) made -= 1;
    const twin = this.sentFor.get(made - 1)?.includes(was ?? "") ?? false;
    if (was !== this.known && was !== next && !twin)
      this.wrong = `${next} replaced ${was} unseen`;
    if (list.rib !== this.list.rib) this.wrong = "the rib was changed";
    this.store(list);
    this.known = next ?? "";
    return true;
  }

  async set(material: string, reply: Reply) {
    let fate = reply;
    let offline = false;
    vi.mocked(fetchPart).mockImplementation(async () => {
      if (offline) throw new TypeError("Failed to fetch");
      return {
        tree_version: this.version,
        list: this.list,
      } as unknown as PartResponse;
    });
    const listOf = (part: PartResponse) =>
      (part as unknown as { list: List }).list;
    const { screen } = this;
    try {
      await savePart<List>({
        partId: this.id,
        what: "This material",
        shown: {
          tree_version: screen.version,
          list: screen.list,
        } as unknown as PartResponse,
        last: this.last,
        plan: (part, seen = part) => {
          const now = listOf(part);
          const next = { ...now, post: material };
          const map = (list: List) => new Map(Object.entries(list));
          return {
            change: same(next, now) ? null : next,
            unseen: setsUnseen(map(listOf(seen)), map(now), map(next)),
          };
        },
        has: (sent, part) => same(sent, listOf(part)),
        send: async (next, version) => {
          const met = fate;
          fate = "answered";
          this.sentFor.set(version, [
            ...(this.sentFor.get(version) ?? []),
            next.post ?? "",
          ]);
          if (met === "never" || met === "late") {
            offline = true;
            if (met === "late")
              this.late = () => void this.arrive(version, next);
            throw new TypeError("Failed to fetch");
          }
          if (!this.arrive(version, next)) throw new Error("stale");
          offline = met === "stored, cut";
          if (met !== "answered") throw new TypeError("Failed to fetch");
          this.heard();
          return {
            tree_version: this.version,
            list: this.list,
          } as unknown as PartResponse;
        },
      });
      // The screen may be behind: `sees` is the page reading the part again.
    } catch (error) {
      if (!(error instanceof ChangedElsewhereError)) return;
      this.asked = true;
      this.see();
    }
  }

  see() {
    this.screen = { version: this.version, list: this.list };
    this.known = this.list.post ?? "";
  }

  async take(step: Step) {
    const late = this.late;
    this.late = null;
    if (step.by === "A") {
      if ("sets" in step) await this.set(step.sets, step.reply);
      else if (step.does === "sees") this.see();
      else {
        this.version += 1;
        this.heard();
      }
    } else if ("sets" in step) {
      this.store({ ...this.list, [step.sets[0]]: step.sets[1] });
    } else if (this.history.length > 1) {
      this.history.pop();
      this.list = this.history.at(-1) as List;
      this.version += 1;
    }
    late?.();
  }
}

it("replaces nothing unseen and never asks a window alone, in any order", async () => {
  const wrong: string[] = [];
  let count = 0;
  for (const length of [1, 2, 3, 4]) {
    for (const steps of sequences(length)) {
      count += 1;
      const world = new World();
      for (const step of steps) {
        await world.take(step);
        if (world.wrong !== null) break;
      }
      const told = steps.map((step) => Object.values(step).join(" "));
      if (world.wrong !== null)
        wrong.push(`${told.join(" / ")}: ${world.wrong}`);
      if (world.asked && steps.every((step) => step.by === "A"))
        wrong.push(`${told.join(" / ")}: asked`);
    }
  }
  expect(wrong.slice(0, 12)).toEqual([]);
  expect(wrong).toHaveLength(0);
  expect(count).toBeGreaterThan(50_000);
}, 120_000);
