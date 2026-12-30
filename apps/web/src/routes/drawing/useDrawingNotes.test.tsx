/**
 * Editing, moving and deleting a note against a model of the truth, over every
 * order of what can happen in up to three steps (as `lib/saveRule.test.ts` does
 * for one object), through the page's own hooks and write queue.
 *
 * Checked at every step:
 *  - nothing another window wrote is replaced or deleted unless this window's
 *    sheet had shown it when the gesture began;
 *  - one window alone is never asked.
 */
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { type ReactNode, StrictMode } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  deleteAnnotation,
  fetchDrawing,
  updateAnnotation,
} from "../../api/drawings";
import { noteOwnVersion } from "../../api/ownWrites";
import { useDrawingNotes } from "./useDrawingNotes";
import { useDrawingWrites } from "./useDrawingWrites";

vi.mock("../../api/drawings", async (original) => ({
  ...(await original<object>()),
  fetchDrawing: vi.fn(),
  updateAnnotation: vi.fn(),
  deleteAnnotation: vi.fn(),
}));

class StaleDrawingVersionError extends Error {
  override name = "StaleDrawingVersionError";
}

type Reply =
  "answered" | "stored, reply lost" | "stored, cut" | "never arrived";
type Step =
  | { by: "A"; does: "type"; text: string; reply: Reply }
  | { by: "A"; does: "drag"; x: number; reply: Reply }
  | {
      by: "A";
      does: "open" | "type twice" | "delete" | "undo" | "read" | "see";
    }
  | { by: "B"; does: "type"; text: string }
  | { by: "B"; does: "drag"; x: number }
  | { by: "B"; does: "undo" | "edit something else" | "delete" };

const STEPS: Step[] = [
  { by: "A", does: "type", text: "mine", reply: "answered" },
  { by: "A", does: "type", text: "mine", reply: "stored, reply lost" },
  { by: "A", does: "type", text: "mine", reply: "stored, cut" },
  { by: "A", does: "type", text: "mine", reply: "never arrived" },
  { by: "A", does: "type", text: "also mine", reply: "answered" },
  { by: "A", does: "drag", x: 30, reply: "answered" },
  { by: "A", does: "drag", x: 40, reply: "stored, cut" },
  { by: "A", does: "open" },
  { by: "A", does: "type twice" },
  { by: "A", does: "delete" },
  { by: "A", does: "undo" },
  { by: "A", does: "read" },
  { by: "A", does: "see" },
  { by: "B", does: "type", text: "theirs" },
  { by: "B", does: "drag", x: 90 },
  { by: "B", does: "undo" },
  { by: "B", does: "delete" },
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

interface Note {
  text: string;
  x: number;
}
interface Doc {
  version: number;
  note: Note | null;
}

const treeOf = ({ version, note }: Doc) =>
  ({
    doc_version: version,
    sheets: [
      {
        sheet: { id: "sheet" },
        annotations:
          note === null
            ? []
            : [
                {
                  id: "n",
                  annotation: {
                    type: "note",
                    text: note.text,
                    position: { x_mm: note.x, y_mm: 10 },
                  },
                },
              ],
      },
    ],
  }) as never;

/** Each world is a document of its own. */
let worlds = 0;

class World {
  readonly id = `notes ${(worlds += 1)}`;
  doc: Doc = { version: 5, note: { text: "note", x: 20 } };
  history: (Note | null)[] = [this.doc.note];
  /** The version in which the other window last wrote each part, if it did. */
  theirs: Partial<Record<keyof Note, number>> = {};
  /** What window A's sheet was drawn from. */
  drawn: Doc = this.doc;
  /** What A was looking at when each part's gesture began. */
  began: { version: number; note: Note | null } = this.doc;
  /** The same for the first of two edits made one straight after the other. */
  before: Note | null = null;
  opened: { version: number; note: Note | null } | null = null;
  fate: Reply = "answered";
  offline = false;
  wrong: string | null = null;
  said: string[] = [];
  readonly client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  readonly hook;

  constructor() {
    this.client.setQueryData(["drawing", this.id], treeOf(this.doc));
    vi.mocked(fetchDrawing).mockImplementation(async () => {
      if (this.offline) throw new TypeError("offline");
      return treeOf(this.doc);
    });
    vi.mocked(updateAnnotation).mockImplementation((async (
      _: string,
      __: string,
      body: {
        expected_version: number;
        text?: string;
        position?: { x_mm: number };
      },
    ) =>
      this.arrive(body.expected_version, (note) => ({
        text: body.text ?? note.text,
        x: body.position?.x_mm ?? note.x,
      }))) as never);
    vi.mocked(deleteAnnotation).mockImplementation((async (
      _: string,
      __: string,
      version: number,
    ) => this.arrive(version, () => null)) as never);
    const setError = (message: string | null) => {
      if (message !== null) this.said.push(message);
    };
    this.hook = renderHook(
      ({ drawn }: { drawn: Doc }) => {
        const tree = useQuery({
          queryKey: ["drawing", this.id],
          queryFn: () => fetchDrawing(this.id),
        }).data as unknown as {
          sheets: [{ sheet: object; annotations: never[] }];
        };
        const writes = useDrawingWrites(this.id, this.client, setError);
        const notesOf = (doc: Doc) =>
          (treeOf(doc) as typeof tree).sheets[0].annotations;
        return useDrawingNotes(
          {
            sheet: tree.sheets[0].sheet as never,
            composed: {
              notes:
                drawn.note === null
                  ? []
                  : [{ text: drawn.note.text, x: drawn.note.x, y: 10 }],
            } as never,
            annotations: tree.sheets[0].annotations,
            shownAnnotations: notesOf(drawn),
            shownVersion: drawn.version,
          },
          {
            drawingId: this.id,
            queryClient: this.client,
            setActionError: setError,
            ...writes,
          },
        );
      },
      {
        initialProps: { drawn: this.drawn },
        wrapper: ({ children }: { children: ReactNode }) => (
          <StrictMode>
            <QueryClientProvider client={this.client}>
              {children}
            </QueryClientProvider>
          </StrictMode>
        ),
      },
    );
  }

  private store(note: Note | null, by: "A" | "B") {
    const was = this.doc.note;
    const version = this.doc.version + 1;
    for (const part of ["text", "x"] as const) {
      if (was?.[part] === note?.[part]) continue;
      if (by === "B") this.theirs[part] = version;
      else delete this.theirs[part];
    }
    this.doc = { version, note };
  }
  private put(note: Note | null, by: "A" | "B") {
    this.store(note, by);
    this.history.push(note);
  }
  private undo(by: "A" | "B") {
    if (this.history.length < 2) return false;
    this.history.pop();
    this.store(this.history.at(-1) as Note | null, by);
    return true;
  }

  /** A write of A's reaches the server, or does not. */
  private arrive(version: number, edit: (note: Note) => Note | null) {
    const { fate } = this;
    this.fate = "answered";
    if (fate === "never arrived") {
      this.offline = true;
      throw new TypeError("lost");
    }
    const was = this.doc.note;
    if (version !== this.doc.version || was === null)
      throw new StaleDrawingVersionError("stale");
    const next = edit(was);
    for (const part of ["text", "x"] as const) {
      if (next !== null && next[part] === was[part]) continue;
      const at = this.theirs[part];
      // Not what this sheet had shown, nor the same all over again.
      if (
        at !== undefined &&
        at > this.began.version &&
        was[part] !== this.began.note?.[part] &&
        was[part] !== this.before?.[part]
      )
        this.wrong = `${part} ${was[part]} was replaced unseen`;
    }
    this.put(next, "A");
    if (fate === "answered") {
      noteOwnVersion(this.id, this.doc.version);
      return { doc_version: this.doc.version };
    }
    this.offline = fate === "stored, cut";
    throw new TypeError("lost");
  }

  private get notes() {
    return this.hook.result.current;
  }
  /** The note as it is on A's screen. */
  private shown() {
    const to = this.notes.onSheet.changed.get("n");
    const { version, note } = this.drawn;
    return {
      version,
      note: note && { text: to?.text ?? note.text, x: to?.at?.x ?? note.x },
    };
  }
  private async settle() {
    const said = this.said.length;
    for (let turn = 0; turn < 50; turn += 1) {
      await act(() => new Promise((done) => setTimeout(done, 0)));
      if (!this.notes.noteSaving && !this.notes.noteBusy) break;
    }
    this.offline = false;
    // The text came back: told, the user knows what is stored by now.
    if (this.notes.editing !== null)
      this.opened = this.said
        .slice(said)
        .some((message) => message.includes("another window"))
        ? this.doc
        : this.began;
  }
  private open() {
    if (this.notes.editing !== null) return;
    this.opened = this.shown();
    act(() => this.notes.onSheet.onEdit("n"));
  }
  private type(text: string) {
    this.open();
    const { editing } = this.notes;
    this.began = this.opened as NonNullable<typeof this.opened>;
    this.opened = null;
    act(() => {
      if (editing !== null) this.notes.handleEditNote(editing, text);
      this.notes.closeEditor();
    });
  }

  async take(step: Step) {
    if (step.by === "B") {
      const { note } = this.doc;
      if (step.does === "undo") this.undo("B");
      else if (step.does === "edit something else") this.put(note, "B");
      else if (step.does === "delete") this.put(null, "B");
      else if (note !== null && ("text" in step || "x" in step))
        this.put(
          "text" in step
            ? { ...note, text: step.text }
            : { ...note, x: step.x },
          "B",
        );
      return;
    }
    if (step.does === "undo") {
      if (this.undo("A")) noteOwnVersion(this.id, this.doc.version);
      act(() => {
        this.client.setQueryData(["drawing", this.id], treeOf(this.doc));
      });
    } else if (step.does === "read" || step.does === "see") {
      await act(() =>
        this.client.invalidateQueries({ queryKey: ["drawing", this.id] }),
      );
      if (step.does === "see") {
        this.drawn = this.doc;
        this.hook.rerender({ drawn: this.doc });
      }
    } else if (this.drawn.note === null) return;
    else if (step.does === "open") this.open();
    else {
      if ("reply" in step) this.fate = step.reply;
      if (step.does === "type") this.type(step.text);
      else if (step.does === "type twice") {
        this.type("first");
        // Begun on what the first one says, which only this window has written.
        const { version, note } = this.began;
        this.before = note;
        this.type("second");
        this.began = { ...this.began, version };
      } else {
        this.began = this.shown();
        act(() => {
          if (step.does === "delete") this.notes.handleDeleteNote("n");
          else if ("x" in step) {
            this.notes.onSheet.onPress("n");
            this.notes.onSheet.onMove("n", { x: step.x, y: 10 });
          }
        });
      }
      await this.settle();
      this.before = null;
    }
  }
}

const told = (steps: Step[]) =>
  steps.map((step) => Object.values(step).join(" ")).join(" / ");

describe("text that was refused", () => {
  const theirs: Step = { by: "B", does: "type", text: "theirs" };
  const mine: Step = {
    by: "A",
    does: "type",
    text: "mine",
    reply: "answered",
  };
  it.each([
    ["with nothing read in between", []],
    ["read in between", [{ by: "A", does: "read" }]],
    ["read and drawn in between", [{ by: "A", does: "see" }]],
  ] as [string, Step[]][])("stays in the editor, %s", async (_, between) => {
    const world = new World();
    await world.take({ by: "A", does: "open" });
    for (const step of [theirs, ...between, mine]) await world.take(step);
    expect(world.doc.note?.text).toBe("theirs");
    const { editing } = world.hook.result.current;
    expect(editing).toMatchObject({ text: "theirs", refused: "mine" });
    expect(new Set(world.said).size).toBe(1);
    expect(world.said[0]).toContain('now says "theirs"');
    // Told once: the same again is the user's own choice.
    await world.take(mine);
    expect(world.doc.note?.text).toBe("mine");
    expect(world.hook.result.current.editing).toBeNull();
    cleanup();
  });

  it("is handed back when the note is gone", async () => {
    const world = new World();
    await world.take({ by: "A", does: "open" });
    for (const step of [
      theirs,
      mine,
      { by: "B", does: "delete" },
      { by: "A", does: "see" },
    ] as Step[])
      await world.take(step);
    expect(world.hook.result.current.editing).toBeNull();
    expect(world.hook.result.current.unsavedNotes).toMatchObject([
      { text: "mine" },
    ]);
    cleanup();
  });
});

describe("changing a note beside another window", () => {
  it("replaces nothing unseen and never asks a window alone, in any order", async () => {
    const wrong: string[] = [];
    let count = 0;
    for (const length of [1, 2, 3]) {
      for (const steps of sequences(length)) {
        count += 1;
        const world = new World();
        for (const step of steps) {
          await world.take(step);
          if (world.wrong !== null) break;
        }
        if (world.wrong !== null) wrong.push(`${told(steps)}: ${world.wrong}`);
        if (
          steps.every((step) => step.by === "A") &&
          world.said.some((message) => message.includes("another window"))
        )
          wrong.push(`${told(steps)}: asked`);
        cleanup();
        world.client.clear();
      }
    }
    expect(
      wrong.filter((_, i) => i % Math.ceil(wrong.length / 24) === 0),
    ).toEqual([]);
    expect(wrong).toHaveLength(0);
    expect(count).toBeGreaterThan(5_000);
  }, 300_000);
});
