/**
 * Adding something new against a model of the truth, over every order of what
 * can happen in up to four steps (as `saveRule.test.ts` does for changes).
 *
 * Checked at every step, for a dialog, a one-press command and a sketch draft:
 *  - what was added once is not added again without a click by a user who was
 *    told, also when another window has undone it;
 *  - nothing another window has is replaced;
 *  - one window alone is never asked.
 */
import { describe, expect, it } from "vitest";

import { noteOwnVersion } from "../api/ownWrites";
import { addNew, type LastAdd } from "./saveEdit";
import {
  type Basis,
  basisOf,
  ChangedElsewhereError,
  MaybeAddedError,
  saveOver,
} from "./saveOver";

class StaleVersionError extends Error {
  override name = "StaleTreeVersionError";
}

type Reply =
  "answered" | "stored, reply lost" | "stored, cut" | "never arrived" | "late";
type Step =
  | { by: "A"; does: "add"; value: number; reply: Reply }
  | { by: "A"; does: "refused" | "reload" | "close" | "see" }
  | { by: "A"; does: "edit something else" }
  | { by: "B"; does: "add"; value: number }
  | { by: "B"; does: "undo" | "edit something else" };

const REPLIES: Reply[] = [
  "answered",
  "stored, reply lost",
  "stored, cut",
  "never arrived",
  "late",
];
const STEPS: Step[] = [
  ...[28, 31].flatMap((value) =>
    REPLIES.map((reply): Step => ({ by: "A", does: "add", value, reply })),
  ),
  { by: "A", does: "refused" },
  { by: "A", does: "reload" },
  { by: "A", does: "close" },
  { by: "A", does: "see" },
  { by: "A", does: "edit something else" },
  { by: "B", does: "add", value: 28 },
  { by: "B", does: "add", value: 44 },
  { by: "B", does: "undo" },
  { by: "B", does: "edit something else" },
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

interface Thing {
  id: string;
  value: number;
  by: "A" | "B";
  /** Which of A's wishes it came from. */
  wish: number;
  /** The version that added it. */
  at: number;
}
interface Doc {
  version: number;
  things: Thing[];
}
/** A dialog or a draft is one wish until it is saved; a press is one until the
 * user has seen what became of it. */
type Way = "dialog" | "press";

/** Each world is a document of its own. */
let worlds = 0;

class World {
  readonly id = `new ${(worlds += 1)}`;
  doc: Doc = { version: 5, things: [] };
  history: Thing[][] = [[]];
  basis: Basis<number> = basisOf<number>(null);
  last: LastAdd = { current: null };
  /** What window A shows. */
  screen: Doc = this.doc;
  wish = 0;
  value = 28;
  pressed: number | null = null;
  /** Wishes stored at some time, and not since told about. */
  stored = new Set<number>();
  late: (() => void) | null = null;
  asked = false;
  wrong: string | null = null;
  ids = 0;
  /** What A sent to be added, by the version it was for. */
  sentFor = new Map<number, number[]>();

  constructor(readonly way: Way) {}

  put(things: Thing[]) {
    this.doc = { version: this.doc.version + 1, things };
    this.history.push(things);
  }

  arrive(version: number, id: string | null, value: number, wish: number) {
    if (version !== this.doc.version) return null;
    if (id === null) {
      if (this.stored.has(wish)) this.wrong = `${value} was added twice`;
      this.stored.add(wish);
      this.ids += 1;
      const made: Thing = {
        id: `n${this.ids}`,
        value,
        by: "A",
        wish,
        at: version + 1,
      };
      this.put([...this.doc.things, made]);
      return made;
    }
    const was = this.doc.things.find((thing) => thing.id === id);
    if (was === undefined) return null;
    // Added in the one version ours could be in, and the same: nobody can tell
    // it from ours without an id made here.
    const same = this.sentFor.get(was.at - 1)?.includes(was.value) ?? false;
    if (was.by === "B" && was.value !== value && !same)
      this.wrong = `${value} replaced theirs`;
    const next = { ...was, value, by: same ? ("A" as const) : was.by };
    this.put(this.doc.things.map((thing) => (thing.id === id ? next : thing)));
    return next;
  }

  async add(value: number, reply: Reply | "refused") {
    if (this.way === "press") {
      // Another press of the same is the same wish until the user has seen.
      if (this.pressed !== value) this.wish += 1;
      this.pressed = value;
    }
    const { wish } = this;
    this.value = value;
    let fate = reply;
    let offline = false;
    const fetch = () =>
      offline
        ? Promise.reject(new TypeError("offline"))
        : Promise.resolve(this.doc);
    const send = (version: number, id: string | null): Promise<Thing> => {
      const met = fate;
      fate = "answered";
      if (id === null && met !== "refused")
        this.sentFor.set(version, [
          ...(this.sentFor.get(version) ?? []),
          value,
        ]);
      if (met === "refused")
        return Promise.reject(new StaleVersionError("refused"));
      if (met === "never arrived" || met === "late") {
        offline = true;
        if (met === "late")
          this.late = () => void this.arrive(version, id, value, wish);
        return Promise.reject(new TypeError("lost"));
      }
      const made = this.arrive(version, id, value, wish);
      if (made === null) return Promise.reject(new StaleVersionError("stale"));
      if (met === "answered") {
        noteOwnVersion(this.id, this.doc.version);
        return Promise.resolve(made);
      }
      offline = met === "stored, cut";
      return Promise.reject(new TypeError("lost"));
    };
    const rows = (doc: Doc) =>
      doc.things.map((thing) => ({ id: thing.id, object: thing.value }));
    try {
      if (this.way === "press") {
        await addNew<Doc, number, unknown>({
          doc: this.id,
          last: this.last,
          add: { rows, body: value, is: (now) => now === value },
          shown: this.screen,
          versionOf: (doc) => doc.version,
          fetch,
          send: (version) => send(version, null),
          landed: () => null,
        });
      } else {
        const { basis } = this;
        const at = (doc: Doc) => ({
          version: doc.version,
          now: doc.things.find((thing) => thing.id === basis.id)?.value ?? null,
          rows: rows(doc),
        });
        await saveOver<number, number, unknown>({
          doc: this.id,
          basis,
          cached: at(this.screen),
          fetch: async () => at(await fetch()),
          changed: (opened, now) => opened !== now,
          holds: (sent, now) => sent === now,
          payload: () => value,
          send: (version) => send(version, basis.id ?? null),
          landed: () => null,
          refusal: (now) => new ChangedElsewhereError("This", now),
          retry: () => reply !== "refused",
        });
      }
      this.done();
      this.screen = this.doc;
    } catch (error) {
      if (!(error instanceof ChangedElsewhereError)) return;
      this.asked = true;
      this.screen = this.doc;
      // Told: another press is a click by a user who knows.
      this.stored.delete(wish);
      if (error instanceof MaybeAddedError) this.basis = basisOf<number>(null);
      else this.basis = { ...this.basis, ...basisOf(error.now as number) };
      this.pressed = null;
    }
  }

  /** The wish was granted, or given up: what follows is another. */
  done() {
    this.wish += 1;
    this.pressed = null;
    this.basis = basisOf<number>(null);
  }

  async take(step: Step) {
    const late = this.late;
    this.late = null;
    if (step.by === "B") {
      if (step.does === "add") {
        this.ids += 1;
        const theirs: Thing = {
          id: `n${this.ids}`,
          value: step.value,
          by: "B",
          wish: -1,
          at: this.doc.version + 1,
        };
        this.put([...this.doc.things, theirs]);
      } else if (step.does === "undo") {
        if (this.history.length > 1) {
          this.history.pop();
          this.doc = {
            version: this.doc.version + 1,
            things: this.history.at(-1) as Thing[],
          };
        }
      } else this.doc = { ...this.doc, version: this.doc.version + 1 };
    } else if (step.does === "add") await this.add(step.value, step.reply);
    else if (step.does === "refused") await this.add(28, "refused");
    else if (step.does === "edit something else") {
      this.doc = { ...this.doc, version: this.doc.version + 1 };
      noteOwnVersion(this.id, this.doc.version);
    } else if (step.does === "close") this.done();
    else if (step.does === "see") {
      this.screen = this.doc;
      if (this.way === "press") this.pressed = null;
    } else {
      // The draft comes back from disk, and is saved again.
      this.screen = this.doc;
      if (this.way === "press") {
        this.last = { current: null };
        this.pressed = null;
      } else if (this.basis.sentAt !== null) {
        this.basis = JSON.parse(JSON.stringify(this.basis)) as Basis<number>;
        await this.add(this.value, "answered");
      }
    }
    late?.();
  }
}

const told = (steps: Step[]) =>
  steps
    .map((step) =>
      [
        step.by,
        step.does,
        "value" in step ? step.value : "",
        "reply" in step ? step.reply : "",
      ]
        .join(" ")
        .trim(),
    )
    .join(" / ");

describe.each(["dialog", "press"] as const)("adding by a %s", (way) => {
  it("adds once, replaces nothing and never asks a window alone", async () => {
    const wrong: string[] = [];
    let count = 0;
    for (const length of [1, 2, 3, 4]) {
      for (const steps of sequences(length)) {
        count += 1;
        const world = new World(way);
        for (const step of steps) {
          await world.take(step);
          if (world.wrong !== null) break;
        }
        if (world.wrong !== null) wrong.push(`${told(steps)}: ${world.wrong}`);
        if (world.asked && steps.every((step) => step.by === "A"))
          wrong.push(`${told(steps)}: asked`);
      }
    }
    expect(wrong.slice(0, 12)).toEqual([]);
    expect(wrong).toHaveLength(0);
    expect(count).toBeGreaterThan(100_000);
  }, 120_000);
});
