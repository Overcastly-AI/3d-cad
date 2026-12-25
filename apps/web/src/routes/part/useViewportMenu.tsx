/**
 * The right-click menu of the 3D view and of a sketch: works out what was
 * asked about, builds that menu once, and gives the selection back when it
 * closes without a choice. The rows are in `viewportMenu` and `sketchMenu`.
 */
import type { ContextMenuItem, ContextMenuSection } from "@loft/design";
import { type RefObject, useCallback, useRef, useState } from "react";

import { RightClickMenu } from "../../components/RightClickMenu";
import type { OverlayFace, PlanarFaceSignature } from "../../api/parts";
import type { CommandEntry } from "../../shortcuts/commandSearch";
import { useLastCommandStore } from "../../shortcuts/lastCommand";
import { datumFrame, withDatums } from "../../sketch/datum";
import { lendSelection } from "../../sketch/menuSelection";
import {
  type SketchAsk,
  sketchSubject,
  type SketchSubject,
} from "../../sketch/menuSubject";
import { pickAnchor } from "../../sketch/pick";
import { sketchCommands } from "../../sketch/sketchCommands";
import { type SketchMode, useSketchStore } from "../../sketch/store";
import { hiddenBodyCount, usePartViewStore } from "../../viewport/partView";
import { sketchProbe } from "../../viewport/SketchMenuProbe";
import type { MenuRequest } from "../../viewport/useMenuGesture";
import { sketchFit } from "../../viewport/useSketchFraming";
import { useViewCommandStore } from "../../viewport/viewCommands";
import {
  editorMenu,
  measureMenu,
  planePickMenu,
  sketchCommandMenu,
} from "./commandMenu";
import { KEEPS_SELECTION, sketchMenu } from "./sketchMenu";
import {
  emptySpaceMenu,
  faceMenu,
  type PartMenu,
  type ViewportMenuInput,
} from "./viewportMenu";

type SketchableFace = OverlayFace & { signature: PlanarFaceSignature };

interface ViewportMenuParams {
  mode: SketchMode;
  /** The workspace's commands as the search lists them (`PartCommandBand`). */
  commandsRef: RefObject<readonly CommandEntry[]>;
  finishSketch: () => void;
  /** The open command, as the band names it ("Fillet"), or null. */
  command: string | null;
  cancelCommand: () => void;
  /** A pick inside the command, or the plane step's face pick, has Escape. */
  escapeTaken: boolean;
  cancelPlanePick: () => void;
  measuring: boolean;
  sectioning: boolean;
  /** Faces answer the pointer: no command is open and nothing is measuring. */
  facesLive: boolean;
  /** The face under the pointer, by its number in the mesh. */
  hoveredFace: number | null;
  /** The same face when a sketch can sit on it. */
  sketchableFace: SketchableFace | null;
  sketchOnFace: (face: SketchableFace) => void;
  /** The face selected before any command, for the menu key. */
  selectedFace: number | null;
  sketchOnSelectedFace: () => void;
  colorFace: (face: number) => void;
}

interface OpenMenu extends PartMenu {
  x: number;
  y: number;
  touch: boolean;
  /** The face the menu is about, lit while it is open. */
  face: number | null;
  /** Give back what opening it changed. */
  restore: () => void;
}

/** What a right-click in a sketch asked about. */
function sketchAsk(request: MenuRequest): SketchAsk {
  const mark = request.target?.closest<HTMLElement>("[data-glyph-index]");
  if (mark != null) {
    return { from: "mark", index: Number(mark.dataset.glyphIndex) };
  }
  if (request.from === "keyboard") return { from: "keyboard" };
  const at = sketchProbe.current?.planeAt(request.x, request.y) ?? null;
  return at === null ? { from: "keyboard" } : { from: "pointer", ...at };
}

/** A constraint's mark on the sheet. */
const markOf = (index: number): Element | null =>
  document.querySelector(`[data-glyph-index="${index}"]`);

/** Where a menu opened from the keyboard goes: beside the thing it is about. */
function besideSubject(
  subject: SketchSubject,
): { x: number; y: number } | null {
  if (subject.kind === "constraint") {
    const rect = markOf(subject.index)?.getBoundingClientRect();
    return rect === undefined ? null : { x: rect.right, y: rect.bottom };
  }
  const [first] = subject.kind === "picks" ? subject.picks : [];
  if (first === undefined) return null;
  const { entities, datumFrameHalfMm } = useSketchStore.getState();
  const anchor = pickAnchor(
    first,
    withDatums(entities, datumFrame(datumFrameHalfMm)),
    { x: 0, y: 0 },
  );
  return anchor === null
    ? null
    : (sketchProbe.current?.clientAt(anchor) ?? null);
}

/** Every row that takes the thing reports that it was chosen, then runs. */
function reporting(
  sections: readonly ContextMenuSection[],
  chosen: () => void,
): ContextMenuSection[] {
  const row = (item: ContextMenuItem): ContextMenuItem => ({
    ...item,
    onSelect: () => {
      if (!KEEPS_SELECTION.has(item.key)) chosen();
      item.onSelect();
    },
    ...(item.submenu === undefined ? {} : { submenu: item.submenu.map(row) }),
  });
  return sections.map((section) => ({
    ...section,
    items: section.items.map(row),
  }));
}

export function useViewportMenu(params: ViewportMenuParams) {
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const chosen = useRef(false);

  const open = (request: MenuRequest) => {
    const place = (at: { x: number; y: number } | null) => ({
      x: at?.x ?? request.x,
      y: at?.y ?? request.y,
      touch: request.from === "touch",
    });
    const show = (next: OpenMenu) => {
      if (next.sections.length === 0) {
        next.restore();
        return;
      }
      chosen.current = false;
      setMenu({
        ...next,
        sections: reporting(next.sections, () => {
          chosen.current = true;
        }),
      });
    };

    /** The click is about the open command, so nothing else is touched. */
    const showCommand = (command: PartMenu) =>
      show({ ...place(null), ...command, face: null, restore: () => {} });

    if (params.mode === "plane") {
      showCommand(planePickMenu(params.cancelPlanePick, !params.escapeTaken));
      return;
    }
    if (params.mode === "draw") {
      const open = sketchCommandMenu(
        useSketchStore.getState(),
        sketchFit.current,
      );
      if (open !== null) {
        showCommand(open);
        return;
      }
      const subject = sketchSubject(
        sketchAsk(request),
        useSketchStore.getState(),
      );
      const mark = subject.kind === "constraint" ? markOf(subject.index) : null;
      const restore = lendSelection(subject);
      const state = useSketchStore.getState();
      show({
        ...place(request.from === "keyboard" ? besideSubject(subject) : null),
        ...sketchMenu({
          subject,
          state,
          commands: sketchCommands({
            hasSelection: state.selection.length > 0,
            canUndo: state.past.length > 0,
            canRedo: state.future.length > 0,
            finish: params.finishSketch,
          }),
          last: useLastCommandStore.getState().sketch,
          markText: mark?.textContent ?? null,
          fit: sketchFit.current,
        }),
        face: null,
        restore,
      });
      return;
    }
    const commands = params.commandsRef.current;
    if (params.command !== null) {
      showCommand(
        editorMenu({
          label: params.command,
          commands,
          cancel: params.cancelCommand,
          escCancels: !params.escapeTaken,
        }),
      );
      return;
    }
    if (params.measuring) {
      showCommand(measureMenu(commands));
      return;
    }

    const body = usePartViewStore.getState();
    const input: ViewportMenuInput = {
      commands,
      last: useLastCommandStore.getState().part,
      projection: useViewCommandStore.getState().projection,
      sectioning: params.sectioning,
      showAll:
        hiddenBodyCount(body.view, body.bodies) > 0 ? body.showAll : null,
    };
    const fromKeys = request.from === "keyboard";
    const face = !params.facesLive
      ? null
      : fromKeys
        ? params.selectedFace
        : params.hoveredFace;
    const flat = params.sketchableFace;
    const sketchHere = fromKeys
      ? params.sketchOnSelectedFace
      : flat === null || flat.index !== face
        ? null
        : () => params.sketchOnFace(flat);
    show({
      ...place(null),
      ...(face === null
        ? emptySpaceMenu(input)
        : faceMenu(input, {
            sketchHere,
            colorFace: () => params.colorFace(face),
          })),
      face,
      restore: () => {},
    });
  };

  const close = useCallback(() => {
    if (menu !== null && !chosen.current) menu.restore();
    setMenu(null);
  }, [menu]);

  return {
    openViewportMenu: open,
    /** The face the open menu is about. */
    menuFace: menu?.face ?? null,
    viewportMenu:
      menu === null ? null : (
        <RightClickMenu
          x={menu.x}
          y={menu.y}
          touch={menu.touch}
          heading={menu.heading}
          aria-label={menu.heading?.label ?? "Viewport actions"}
          data-testid="viewport-context-menu"
          sections={menu.sections}
          onClose={close}
        />
      ),
  };
}
