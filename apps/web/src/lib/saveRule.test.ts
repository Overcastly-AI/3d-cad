/**
 * The save rule against a model of the truth, over every order of what can
 * happen to one object in up to four steps, not over cases somebody thought of.
 *
 * Two promises are checked at every step:
 *  - no change by another window is replaced without a click here;
 *  - one window alone is never asked.
 */
import { describe, expect, it } from "vitest";

import { basisOf, ChangedElsewhereError, saveOver } from "./saveOver";
import { type Basis, judge } from "./saveRule";

class StaleVersionError extends Error {
  override name = "StaleTreeVersionError";
}

/** What can become of one save. `cut`: lost, and the window cannot look again. */
type Reply =
  "answered" | "stored, reply lost" | "stored, cut" | "never arrived";

type Step =
  | { by: "A"; does: "save"; value: number; reply: Reply | "late" }
  | { by: "A"; does: "refused" | "reload" | "undo and reopen" | "click" }
  | { by: "B"; does: "save"; value: number }
  | { by: "B"; does: "undo" | "edit something else" };

const REPLIES = [
  "answered",
  "stored, reply lost",
  "stored, cut",
  "never arrived",
  "late",
] as const;

const STEPS: Step[] = [
  ...[28, 31].flatMap((value) =>
    REPLIES.map((reply): Step => ({ by: "A", does: "save", value, reply })),
  ),
  { by: "A", does: "save", value: 20, reply: "answered" },
  { by: "A", does: "refused" },
  { by: "A", does: "reload" },
  { by: "A", does: "undo and reopen" },
  { by: "A", does: "click" },
  { by: "B", does: "save", value: 28 },
  { by: "B", does: "save", value: 44 },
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

/** One object on a server, a form in window A, and what really happened. */
class World {
  version = 5;
  value = 20;
  history = [20];
  /** What A was shown last, or stored itself since: what it may replace. */
  known = 20;
  /** What A sent, by the version it was for. */
  sentFor = new Map<number, number[]>();
  basis: Basis<number> = basisOf(20);
  typed = 20;
  unsaved = false;
  told: number | null = null;
  /** Which opening of the form this is. */
  form = 0;
  /** A request still on its way. */
  late: (() => void) | null = null;
  asked = false;
  /** The form was closed with a save still on its way: the next form is shown
   * something else, and may be asked about it. */
  forgotten = false;
  wrong: string | null = null;

  /** *full*: storage was, so the draft kept no unanswered saves. */
  constructor(readonly full: boolean) {}

  store(value: number) {
    this.value = value;
    this.version += 1;
    this.history.push(value);
  }

  undo() {
    if (this.history.length < 2) return;
    this.history.pop();
    this.value = this.history.at(-1) as number;
    this.version += 1;
  }

  /** A save of A's reaches the server. */
  arrive(version: number, value: number, form = this.form): boolean {
    if (version !== this.version) return false;
    // Stored in the one version ours could be in, and the same: nobody can
    // tell it from ours, and it is what this user typed.
    const same = this.sentFor.get(version - 1)?.includes(this.value) ?? false;
    if (this.value !== this.known && this.value !== value && !same) {
      this.wrong = `${value} replaced ${this.value} unseen`;
    }
    this.store(value);
    if (form === this.form) this.known = value;
    return true;
  }

  async save(value: number, reply: Reply | "late" | "refused") {
    this.typed = value;
    this.unsaved = true;
    let fate: Reply | "late" | "refused" = reply;
    let offline = false;
    try {
      await saveOver<number, number, null>({
        basis: this.basis,
        cached: { version: this.version, now: this.value },
        fetch: () =>
          offline
            ? Promise.reject(new TypeError("offline"))
            : Promise.resolve({ version: this.version, now: this.value }),
        changed: (opened, now) => opened !== now,
        holds: (sent, now) => sent === now,
        payload: () => value,
        send: (version, body) => {
          // What the first try meets; the second is an ordinary one.
          const met = fate;
          fate = "answered";
          if (met === "refused") {
            return Promise.reject(new StaleVersionError("refused"));
          }
          this.sentFor.set(version, [
            ...(this.sentFor.get(version) ?? []),
            body,
          ]);
          if (met === "never arrived" || met === "late") {
            offline = true;
            if (met === "late") {
              const { form } = this;
              this.late = () => this.arrive(version, body, form);
            }
            return Promise.reject(new TypeError("lost"));
          }
          const stored = this.arrive(version, body);
          if (!stored) return Promise.reject(new StaleVersionError("stale"));
          if (met === "answered") return Promise.resolve(null);
          offline = met === "stored, cut";
          return Promise.reject(new TypeError("lost"));
        },
        landed: () => null,
        refusal: (now) => new ChangedElsewhereError("This", now),
        retry: () => reply !== "refused",
      });
      this.basis = basisOf(value);
      this.known = value;
      this.unsaved = false;
      this.told = null;
    } catch (error) {
      if (!(error instanceof ChangedElsewhereError)) return;
      this.asked = true;
      this.told = error.now as number;
    }
  }

  async take(step: Step) {
    const late = this.late;
    this.late = null;
    if (step.by === "B") {
      if (step.does === "save") this.store(step.value);
      else if (step.does === "undo") this.undo();
      else this.version += 1;
    } else if (step.does === "save") {
      await this.save(step.value, step.reply);
    } else if (step.does === "refused") {
      await this.save(28, "refused");
    } else if (step.does === "click") {
      // Told what is stored, and saving all the same.
      if (this.told !== null) {
        this.basis = basisOf(this.told);
        this.known = this.told;
        await this.save(this.typed, "answered");
      }
    } else if (step.does === "reload" && this.unsaved) {
      const draft = JSON.parse(JSON.stringify(this.basis)) as Basis<number>;
      this.basis = this.full ? { ...draft, sent: [] } : draft;
      this.told = null;
      await this.save(this.typed, "answered");
    } else {
      if (step.does === "undo and reopen") this.undo();
      this.forgotten ||= late !== null;
      this.form += 1;
      this.basis = basisOf(this.value);
      this.known = this.value;
      this.unsaved = false;
      this.told = null;
    }
    late?.();
  }
}

async function run(steps: Step[], full = false) {
  const world = new World(full);
  for (const step of steps) {
    await world.take(step);
    if (world.wrong !== null) break;
  }
  return world;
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

describe("the save rule", () => {
  it("replaces nothing unseen and never asks a window alone, in any order", async () => {
    const wrong: string[] = [];
    let count = 0;
    for (const length of [1, 2, 3, 4]) {
      for (const steps of sequences(length)) {
        for (const full of [false, true]) {
          count += 1;
          const world = await run(steps, full);
          if (world.wrong !== null)
            wrong.push(`${told(steps)}: ${world.wrong}`);
          const alone = steps.every((step) => step.by === "A");
          if (alone && !full && world.asked && !world.forgotten)
            wrong.push(`${told(steps)}: asked`);
        }
      }
    }
    expect(wrong.slice(0, 20)).toEqual([]);
    expect(wrong).toHaveLength(0);
    expect(count).toBeGreaterThan(200_000);
  }, 120_000);

  const holds = (sent: unknown, now: number) => sent === now;
  const changed = (opened: number, now: number) => opened !== now;
  const lost = { opened: 20, sent: [28], sentAt: 7 };
  it.each([
    ["answered, the same", basisOf(20), 9, 20, "unchanged"],
    ["answered, another", basisOf(20), 9, 44, "theirs"],
    ["lost, nothing stored since", lost, 7, 20, "unchanged"],
    ["lost, and it is there", lost, 8, 28, "ours"],
    ["lost, and somebody wrote elsewhere", lost, 8, 20, "unchanged"],
    ["lost, and somebody was first", lost, 8, 44, "theirs"],
    ["lost, and perhaps undone since", lost, 9, 20, "theirs"],
    ["lost, and there two versions later", lost, 9, 28, "theirs"],
    ["a new object", { ...lost, opened: null }, 9, 28, "unchanged"],
  ] as const)("%s", (_, basis, version, now, verdict) => {
    expect(
      judge<number>(
        { ...basis, sent: [...basis.sent] },
        { version, now },
        changed,
        holds,
      ),
    ).toBe(verdict);
  });
});
