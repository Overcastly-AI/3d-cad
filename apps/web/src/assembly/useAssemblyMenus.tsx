/**
 * The assembly's right-click menus: works out what was asked about in the 3D
 * view or the tree, and keeps the open menu's rows live. What it is about is
 * settled by id when it opens; the menu closes once that is gone. It never
 * touches the selection, so closing it changes nothing.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import type { InstanceResponse, MateResponse } from "../api/assemblies";
import type { RowMenuRequest } from "../components/MenuRow";
import type { MenuPlace } from "../components/useMenuPress";
import { RightClickMenu } from "../components/RightClickMenu";
import {
  componentKey,
  pickedCopies,
  useAssemblyBrowserStore,
} from "../features/assemblyBrowserStore";
import { renderView } from "../features/output";
import { useLastCommandStore } from "../shortcuts/lastCommand";
import { useWorkspaceCommands } from "../shortcuts/workspaceCommands";
import type { ComponentProbe } from "../viewport/AssemblyMenuProbe";
import type { MenuRequest } from "../viewport/useMenuGesture";
import { type Projection, useViewCommandStore } from "../viewport/viewCommands";
import {
  type AssemblyMenu,
  componentMenu,
  type ComponentActions,
  type ComponentMenuState,
  emptyAssemblyMenu,
  jointMenu,
  type JointMenuInput,
  openCommandMenu,
  type OpenCommandInput,
} from "./assemblyMenus";

export type LiveCommands = Pick<
  Parameters<typeof emptyAssemblyMenu>[0],
  "commands"
>;

/** The menu of a picked row the tree builds: one that copies of a part share,
 * or a part inside a sub-assembly. */
export type GroupRows = (
  key: string,
  live: LiveCommands,
) => AssemblyMenu | null;

type Asked =
  | {
      about: "component";
      id: string;
      inTree: boolean;
      /** What was pointed at in the 3D view, by occurrence. */
      occurrenceId?: string;
    }
  | { about: "joint"; id: string }
  /** Another row of the tree, by what builds its rows. */
  | { about: "row"; rows: (live: LiveCommands) => AssemblyMenu | null }
  | { about: "empty" }
  | { about: "command"; name: string };

export interface AssemblyMenusInput {
  instances: readonly InstanceResponse[];
  mates: readonly MateResponse[];
  selectedInstanceId: string | null;
  /** Put the selection back as it was before a finger's press changed it. */
  setSelected: (id: string | null) => void;
  /** Drop a drag the held finger started; nothing is written. */
  dropPress: () => void;
  /** The open command, or null. */
  command: (Omit<OpenCommandInput, "commands"> & { name: string }) | null;
  /** What is drawn, by occurrence, for a row picked inside a sub-assembly. */
  drawnInside: (key: string | null) => readonly string[];
  component: (
    instance: InstanceResponse,
    occurrenceId?: string,
  ) => {
    state: Omit<ComponentMenuState, "last">;
    actions: ComponentActions;
  };
  joint: (mate: MateResponse) => JointMenuInput;
  /** Null when nothing is hidden. */
  showAll: (() => void) | null;
  partsList: () => void;
}

const TEST_IDS: Record<Asked["about"], string> = {
  component: "instance-context-menu",
  joint: "joint-context-menu",
  row: "tree-context-menu",
  empty: "viewport-context-menu",
  command: "viewport-context-menu",
};

/** Where a menu opened from the keyboard goes: at the component's name. */
function atName(id: string): { x: number; y: number } | null {
  const rect = document
    .querySelector(`[data-occurrence-id="${id}"], [data-component-id="${id}"]`)
    ?.getBoundingClientRect();
  return rect === undefined
    ? null
    : { x: rect.left + rect.width / 2, y: rect.bottom };
}

type OpenMenu = RowMenuRequest & {
  asked: Asked;
  /** The tree row it was opened on. */
  rowKey?: string;
};

/** The menu's rows now, or null once what it was about is gone. */
function rowsFor(
  asked: Asked,
  input: AssemblyMenusInput,
  live: Pick<Parameters<typeof emptyAssemblyMenu>[0], "commands" | "last"> & {
    projection: Projection;
  },
): AssemblyMenu | null {
  const { instances, mates, command } = input;
  switch (asked.about) {
    case "component": {
      const instance = instances.find((i) => i.id === asked.id);
      if (instance === undefined) return null;
      const { state, actions } = input.component(instance, asked.occurrenceId);
      return componentMenu(
        instance,
        { ...state, last: asked.inTree ? null : live.last },
        actions,
      );
    }
    case "joint": {
      const mate = mates.find((mate) => mate.id === asked.id);
      return mate === undefined ? null : jointMenu(input.joint(mate));
    }
    case "row":
      return asked.rows(live);
    case "empty":
      return command !== null
        ? null
        : emptyAssemblyMenu({
            ...live,
            showAll: input.showAll,
            renderView: input.instances.length > 0 ? renderView : null,
            partsList: input.partsList,
          });
    case "command":
      return command?.name === asked.name
        ? openCommandMenu({ ...command, commands: live.commands })
        : null;
  }
}

/**
 * The open menu. Apart from the page because the command band publishes its
 * commands on every render: a page that read them would never stop rendering.
 */
function LiveMenu({
  menu,
  input,
  onClose,
}: {
  menu: OpenMenu;
  input: AssemblyMenusInput;
  onClose: () => void;
}) {
  const commands = useWorkspaceCommands((s) => s.commands);
  const last = useLastCommandStore((s) => s.assembly);
  const projection = useViewCommandStore((s) => s.projection);
  const rows = rowsFor(menu.asked, input, { commands, last, projection });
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
      note={rows.note}
      aria-label={
        rows.heading === undefined
          ? "Assembly actions"
          : `Actions for ${rows.heading.label}`
      }
      data-testid={TEST_IDS[menu.asked.about]}
      sections={rows.sections}
      onClose={onClose}
    />
  );
}

export function useAssemblyMenus(input: AssemblyMenusInput) {
  const { selectedInstanceId, command } = input;
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const probeRef = useRef<ComponentProbe | null>(null);
  const groupRowsRef = useRef<GroupRows | null>(null);
  /** The selection when the finger went down: the tap itself toggles it. */
  const beforePress = useRef<{
    selected: string | null;
    picked: string | null;
    pickedIds: readonly string[];
  }>({ selected: null, picked: null, pickedIds: [] });

  const openViewMenu = (request: MenuRequest) => {
    const touch = request.from === "touch";
    const before = beforePress.current;
    const selected = touch ? before.selected : selectedInstanceId;
    if (touch) {
      input.dropPress();
      input.setSelected(selected);
      if (selected === null)
        useAssemblyBrowserStore
          .getState()
          .pick(before.picked, before.pickedIds);
    }
    const browser = useAssemblyBrowserStore.getState();
    const group = pickedCopies(browser);
    const insideLit = input.drawnInside(browser.picked);
    let rowKey: string | undefined;
    let at: { x: number; y: number } | null = null;
    let asked: Asked = { about: "empty" };
    if (command !== null) {
      asked = { about: "command", name: command.name };
    } else {
      const focused = selected ?? group[0] ?? insideLit[0] ?? null;
      const hit =
        request.from !== "keyboard"
          ? (probeRef.current?.(request.x, request.y, selected) ?? null)
          : focused === null
            ? null
            : { componentId: focused, occurrenceId: focused };
      if (hit !== null) {
        const { componentId: id, occurrenceId } = hit;
        const key = browser.picked;
        if (
          key !== null &&
          (group.includes(id) || insideLit.includes(occurrenceId))
        ) {
          // One of the copies selected together, or the part that is lit
          // inside a sub-assembly: the menu is for what is selected.
          rowKey = key;
          asked = {
            about: "row",
            rows: (live) => groupRowsRef.current?.(key, live) ?? null,
          };
        } else asked = { about: "component", id, inTree: false, occurrenceId };
        if (request.from === "keyboard") at = atName(id);
      }
    }
    setMenu({
      x: at?.x ?? request.x,
      y: at?.y ?? request.y,
      touch,
      asked,
      ...(rowKey === undefined ? {} : { rowKey }),
    });
  };
  const close = useCallback(() => setMenu(null), []);

  const asked = menu?.asked ?? null;
  return {
    probeRef,
    /** The tree says how a shared row's menu is built. */
    groupRowsRef,
    notePress: () => {
      const { picked, pickedIds } = useAssemblyBrowserStore.getState();
      beforePress.current = { selected: selectedInstanceId, picked, pickedIds };
    },
    openViewMenu,
    /** A row of the tree: a component, a joint, or anything `rows` lists. */
    openRowMenu: (
      rowKey: string,
      about:
        | { component: string }
        | { joint: string }
        | { rows: (live: LiveCommands) => AssemblyMenu | null },
      { x, y, touch = false }: MenuPlace,
    ) =>
      setMenu({
        x,
        y,
        touch,
        rowKey,
        asked:
          "component" in about
            ? { about: "component", id: about.component, inTree: true }
            : "joint" in about
              ? { about: "joint", id: about.joint }
              : { about: "row", rows: about.rows },
      }),
    /** The component the open menu is about: lit while it is open. */
    menuInstanceId: asked?.about === "component" ? asked.id : null,
    /** The tree row the open menu is about. */
    menuRowKey:
      menu?.rowKey ??
      (asked?.about === "component" ? componentKey(asked.id) : null),
    menu:
      menu === null ? null : (
        <LiveMenu menu={menu} input={input} onClose={close} />
      ),
  };
}
