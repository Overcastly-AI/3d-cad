/**
 * The right-click menu of the 3D view and of a sketch: works out what was
 * asked about, and gives the selection back when the menu closes without a
 * choice. The thing asked about is settled when the menu opens; its rows are
 * rebuilt while it is open, so a command that becomes ready is not left gray. The rows are in `viewportMenu` and `sketchMenu`.
 */
import type { ContextMenuItem, ContextMenuSection } from "@loft/design";
import { useCallback, useEffect, useRef, useState } from "react";

import { RightClickMenu } from "../../components/RightClickMenu";
import type { OverlayFace, PlanarFaceSignature } from "../../api/parts";
import { renderView } from "../../features/output";
import { useLastCommandStore } from "../../shortcuts/lastCommand";
import { useWorkspaceCommands } from "../../shortcuts/workspaceCommands";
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
import { bodyProbe } from "../../viewport/bodyProbe";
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
import { pickerMenuActions } from "./pickerMenus";
import { KEEPS_SELECTION, sketchMenu } from "./sketchMenu";
import {
  emptySpaceMenu,
  faceMenu,
  type PartMenu,
  type ViewportMenuInput,
} from "./viewportMenu";
import type { Appearances } from "./useAppearances";

type SketchableFace = OverlayFace & { signature: PlanarFaceSignature };

interface ViewportMenuParams {
  mode: SketchMode;
  finishSketch: () => void;
  /** The open command, as the band names it ("Fillet"), or null. */
  command: string | null;
  cancelCommand: () => void;
  /** A pick inside the command, or the plane step's face pick, has Escape. */
  escapeTaken: boolean;
  cancelPlanePick: () => void;
  measuring: boolean;
  sectioning: boolean;
  /** The mesh on screen is the part's, so its face numbers mean something. */
  onScreen: boolean;
  hasBody: boolean;
  /** This face of the mesh, when a sketch can sit on it and it is known. */
  sketchableFace: (face: number) => SketchableFace | null;
  /** A menu about a face is open (null: none), so its details are wanted. */
  onMenuFace: (face: number | null) => void;
  sketchOnFace: (face: SketchableFace) => void;
  /** The last face selected: the one the keyboard's menu is about. */
  selectedFace: OverlayFace | null;
  colorFace: (face: number) => void;
  picker: Pick<Appearances, "openOn">;
}

/** What an open menu is about. */
type Asked =
  | { about: "plane" | "sketch-command" | "command" | "measure" }
  | { about: "sketch"; subject: SketchSubject; markText: string | null }
  | {
      about: "part";
      /** The face the menu is about, lit while it is open. */
      face: number | null;
      /** A face of the body it is about: the same one, except on a section's
       * cut face. */
      bodyFace: number | null;
      /** On a body, though perhaps not on one that is known. */
      onBody: boolean;
    };

interface OpenMenu {
  x: number;
  y: number;
  touch: boolean;
  asked: Asked;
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

/** Everything the rows are made from that can change while a menu is open. */
const readLive = () => ({
  commands: useWorkspaceCommands.getState().commands,
  sketch: useSketchStore.getState(),
  last: useLastCommandStore.getState(),
  body: usePartViewStore.getState(),
  projection: useViewCommandStore.getState().projection,
});
type Live = ReturnType<typeof readLive>;

const useLive = (): Live => ({
  commands: useWorkspaceCommands((s) => s.commands),
  sketch: useSketchStore(),
  last: useLastCommandStore(),
  body: usePartViewStore(),
  projection: useViewCommandStore((s) => s.projection),
});

/** What the workspace is doing, which decides the kind of menu. */
function aboutNow(params: ViewportMenuParams, live: Live): Asked["about"] {
  if (params.mode === "plane") return "plane";
  if (params.mode === "draw") {
    return sketchCommandMenu(live.sketch, sketchFit.current) === null
      ? "sketch"
      : "sketch-command";
  }
  if (params.command !== null) return "command";
  return params.measuring ? "measure" : "part";
}

/** The menu's rows now, or null once what it was about is over. */
function menuFor(
  asked: Asked,
  params: ViewportMenuParams,
  live: Live,
): PartMenu | null {
  const { commands, sketch, last, body } = live;
  if (asked.about !== aboutNow(params, live)) return null;
  switch (asked.about) {
    case "plane":
      return planePickMenu(params.cancelPlanePick, !params.escapeTaken);
    case "sketch-command":
      return sketchCommandMenu(sketch, sketchFit.current);
    case "command":
      return editorMenu({
        label: params.command ?? "",
        commands,
        cancel: params.cancelCommand,
        escCancels: !params.escapeTaken,
      });
    case "measure":
      return measureMenu(commands);
    case "sketch":
      return sketchMenu({
        subject: asked.subject,
        state: sketch,
        commands: sketchCommands({
          hasSelection: sketch.selection.length > 0,
          canUndo: sketch.past.length > 0,
          canRedo: sketch.future.length > 0,
          finish: params.finishSketch,
        }),
        last: last.sketch,
        markText: asked.markText,
        fit: sketchFit.current,
      });
    case "part": {
      const { face, bodyFace, onBody } = asked;
      const flat = face === null ? null : params.sketchableFace(face);
      const input: ViewportMenuInput = {
        commands,
        last: last.part,
        projection: live.projection,
        sectioning: params.sectioning,
        picker: params.hasBody
          ? pickerMenuActions(
              params.picker,
              bodyFace !== null ? { bodyFace } : onBody ? "body" : "part",
            )
          : null,
        renderView: params.hasBody ? renderView : null,
        showAll:
          hiddenBodyCount(body.view, body.bodies) > 0 ? body.showAll : null,
      };
      return face === null
        ? emptySpaceMenu(input)
        : faceMenu(input, {
            sketchHere: flat === null ? null : () => params.sketchOnFace(flat),
            colorFace: () => params.colorFace(face),
          });
    }
  }
}

function LiveMenu({
  menu,
  params,
  onChosen,
  onClose,
}: {
  menu: OpenMenu;
  params: ViewportMenuParams;
  onChosen: () => void;
  onClose: () => void;
}) {
  const rows = menuFor(menu.asked, params, useLive());
  const over = rows === null;
  useEffect(() => {
    if (over) onClose();
  }, [over, onClose]);
  if (rows === null) return null;
  return (
    <RightClickMenu
      x={menu.x}
      y={menu.y}
      touch={menu.touch}
      heading={rows.heading}
      aria-label={rows.heading?.label ?? "Viewport actions"}
      data-testid="viewport-context-menu"
      sections={reporting(rows.sections, onChosen)}
      onClose={onClose}
    />
  );
}

export function useViewportMenu(params: ViewportMenuParams) {
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const chosen = useRef(false);

  const open = (request: MenuRequest) => {
    const fromKeys = request.from === "keyboard";
    let at: { x: number; y: number } | null = null;
    let restore = () => {};
    let asked: Asked;
    const about = aboutNow(params, readLive());
    if (about === "sketch") {
      const subject = sketchSubject(
        sketchAsk(request),
        useSketchStore.getState(),
      );
      const mark = subject.kind === "constraint" ? markOf(subject.index) : null;
      asked = { about, subject, markText: mark?.textContent ?? null };
      if (fromKeys) at = besideSubject(subject);
      restore = lendSelection(subject);
    } else if (about === "part") {
      const selected = params.selectedFace?.index;
      const hit = fromKeys
        ? selected === undefined
          ? null
          : { face: selected, bodyFace: selected }
        : (bodyProbe.current?.(request.x, request.y) ?? null);
      asked = {
        about,
        face: params.onScreen ? (hit?.face ?? null) : null,
        bodyFace: params.onScreen ? (hit?.bodyFace ?? null) : null,
        onBody: hit !== null,
      };
    } else {
      asked = { about };
    }
    const rows = menuFor(asked, params, readLive());
    if (rows === null || rows.sections.length === 0) {
      restore();
      return;
    }
    chosen.current = false;
    setMenu({
      x: at?.x ?? request.x,
      y: at?.y ?? request.y,
      touch: request.from === "touch",
      asked,
      restore,
    });
  };

  const close = useCallback(() => {
    if (menu !== null && !chosen.current) menu.restore();
    setMenu(null);
  }, [menu]);
  const noteChosen = useCallback(() => {
    chosen.current = true;
  }, []);

  const menuFace = menu?.asked.about === "part" ? menu.asked.face : null;
  const { onMenuFace } = params;
  useEffect(() => onMenuFace(menuFace), [menuFace, onMenuFace]);

  return {
    openViewportMenu: open,
    /** The face the open menu is about. */
    menuFace,
    viewportMenu:
      menu === null ? null : (
        <LiveMenu
          menu={menu}
          params={params}
          onChosen={noteChosen}
          onClose={close}
        />
      ),
  };
}
