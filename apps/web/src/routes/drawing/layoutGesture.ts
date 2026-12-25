/**
 * Laying out a drawing is one gesture of several writes: its sheets, then their
 * views. Each goes in once, also when only the reply to it was lost, at the
 * drawing's newest version. A gesture that broke off goes on where it stopped,
 * so pressing the button again does not start a second set.
 */
import { type DrawingTreeResponse, fetchDrawing } from "../../api/drawings";
import {
  addNew,
  type EditOf,
  type LastAdd,
  type NewOf,
  saveEdit,
} from "../../lib/saveEdit";
import { ChangedElsewhereError } from "../../lib/saveOver";

/** What a write of the gesture is sent with. */
export interface GestureStep {
  expected_version: number;
  /** Part of the undo step that the write before it began. */
  sameStep: boolean;
}

const LAID_OUT =
  "This drawing was laid out in another window, so nothing was added here. Look at it as it is now.";
const TAKEN_BACK =
  "This drawing was changed in another window while it was being laid out, so the rest was not added. Look at it as it is now, then lay it out again.";

const idsIn = (tree: DrawingTreeResponse) =>
  new Set(
    tree.sheets.flatMap(({ sheet, views }) => [
      sheet.id,
      ...(views ?? []).map((view) => view.id),
    ]),
  );
const hasViews = (tree: DrawingTreeResponse) =>
  tree.sheets.some((entry) => (entry.views ?? []).length > 0);

export class LayoutGesture {
  /** What it has put in, by the caller's name for it. */
  private readonly made = new Map<string, string>();
  private readonly adds = new Map<string, LastAdd>();
  /** The version its own last write made. */
  private own: number | null = null;

  constructor(
    /** What is being laid out, to tell a second press from another command. */
    readonly name: string,
    private readonly drawingId: string,
    /** The drawing on screen, moved on to the version of our last write. */
    private tree: DrawingTreeResponse,
  ) {}

  /** Whether a press of *name* on a screen showing *version* goes on with this. */
  goesOn(name: string, version: number): boolean {
    return name === this.name && version <= this.tree.doc_version;
  }

  /** Add a sheet or a view, unless this gesture has. Answers its id. */
  async add<T>(
    key: string,
    what: NewOf<DrawingTreeResponse, T>,
    send: (step: GestureStep) => Promise<{ id: string; doc_version: number }>,
  ): Promise<string> {
    const there = this.made.get(key);
    if (there !== undefined) return there;
    const last = this.adds.get(key) ?? { current: null };
    this.adds.set(key, last);
    const reply = await addNew<
      DrawingTreeResponse,
      T,
      { id: string; doc_version: number }
    >({
      doc: this.drawingId,
      last,
      add: what,
      shown: this.tree,
      versionOf: (tree) => tree.doc_version,
      fetch: () => this.read(last.current?.sentAt != null),
      send: (version) => send(this.step(version)),
      landed: ({ id }, { doc_version }) => ({ id, doc_version }),
    });
    this.made.set(key, reply.id);
    this.wrote(reply.doc_version);
    return reply.id;
  }

  /** Change what was there before, once. */
  async change(
    key: string,
    edit: EditOf<DrawingTreeResponse>,
    send: (step: GestureStep) => Promise<{ doc_version: number }>,
  ): Promise<void> {
    if (this.adds.has(key)) return;
    const reply = await saveEdit<DrawingTreeResponse, { doc_version: number }>({
      doc: this.drawingId,
      edit,
      shown: this.tree,
      version: this.tree.doc_version,
      versionOf: (tree) => tree.doc_version,
      fetch: () => this.read(false),
      send: (version) => send(this.step(version)),
      landed: ({ doc_version }) => ({ doc_version }),
    });
    this.adds.set(key, { current: null });
    this.wrote(reply.doc_version);
  }

  /** Another window's edit in between is an undo step of its own. */
  private step(version: number): GestureStep {
    return { expected_version: version, sameStep: version === this.own };
  }

  private wrote(version: number) {
    this.own = version;
    this.tree = { ...this.tree, doc_version: version };
  }

  private async read(unanswered: boolean): Promise<DrawingTreeResponse> {
    const tree = await fetchDrawing(this.drawingId);
    const ids = idsIn(tree);
    const mine = [...this.made.values()];
    if (mine.some((id) => !ids.has(id))) {
      throw new ChangedElsewhereError("", tree, TAKEN_BACK);
    }
    if (mine.length === 0 && !unanswered && hasViews(tree)) {
      throw new ChangedElsewhereError("", tree, LAID_OUT);
    }
    this.tree = tree;
    return tree;
  }
}

/** A create's reply, as the gesture takes it. */
export async function sent(
  reply: Promise<
    { doc_version: number } & (
      { sheet: { id: string } } | { view: { id: string } }
    )
  >,
): Promise<{ id: string; doc_version: number }> {
  const made = await reply;
  const { id } = "sheet" in made ? made.sheet : made.view;
  return { id, doc_version: made.doc_version };
}
