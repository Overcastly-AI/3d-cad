/**
 * The assembly page's verbs, bound for its right-click menus (`assemblyMenus`
 * has the rows, `useAssemblyMenus` the opening). Everything here takes the
 * component or joint the menu names, never the selection.
 */
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import type { InstanceResponse, MateResponse } from "../api/assemblies";
import { useAssemblyBrowserStore } from "../features/assemblyBrowserStore";
import { useLastCommandStore } from "../shortcuts/lastCommand";
import {
  visibilityModeOf,
  type VisibilityMode,
  type VisibilityState,
} from "../viewport/instanceVisibility";
import type { AssemblyCommand } from "./assemblyCommands";
import { useEditInPlace } from "./InContextIssues";
import { isJoint, jointLabels } from "./joints";
import type { InnerActions } from "./assemblyMenus";
import type { InnerParts, InnerRow } from "./innerParts";
import { mateLabel, mateTags, mateToolLabel } from "./mates";
import { isParametricMate, useMateAuthoringStore } from "./mateStore";
import { usePatternPickStore } from "./patternStore";
import { type AssemblyMenusInput, useAssemblyMenus } from "./useAssemblyMenus";
import type { FastenersApi } from "./useFasteners";
import type { JointDialogApi } from "./useJointDialog";
import type { JointDriveApi } from "./useJointDrive";
import type { Mirrors } from "./useMirrors";
import type { PartMoves } from "./usePartMoves";
import type { Patterns } from "./usePatterns";

export interface AssemblyPageMenusInput extends Pick<
  AssemblyMenusInput,
  | "instances"
  | "mates"
  | "selectedInstanceId"
  | "setSelected"
  | "dropPress"
  | "partsList"
> {
  assemblyId: string;
  /** The open command (`useOneCommand`). */
  command: AssemblyCommand | null;
  /** The parts that belong to this assembly. */
  own: ReadonlySet<string>;
  /** The component being moved, or null. */
  moving: InstanceResponse | null;
  /** A write or a history step is in flight. */
  writing: boolean;
  view: {
    visibility: VisibilityState;
    hiddenCount: number;
    toggleVisibility: (id: string) => void;
    setVisibilityMode: (id: string, mode: VisibilityMode) => void;
    isolate: (id: string) => void;
    showAll: () => void;
    modeInside: (row: InnerRow) => VisibilityMode;
    setModeInside: (row: InnerRow, mode: VisibilityMode) => void;
    toggleInside: (row: InnerRow) => void;
    isolateInside: (row: InnerRow) => void;
  };
  /** What is inside the sub-assemblies. */
  inner: InnerParts;
  jointDialog: JointDialogApi;
  drive: JointDriveApi;
  fasteners: FastenersApi;
  patterns: Patterns;
  mirrors: Mirrors;
  partMoves: PartMoves;
  startMove: (instance: InstanceResponse) => void;
  copyComponent: (instance: InstanceResponse) => void;
  /** Puts the tree's name field on it. */
  rename: (instance: InstanceResponse) => void;
  toggleGrounded: (instance: InstanceResponse) => unknown;
  release: (instance: InstanceResponse) => unknown;
  remove: (instance: InstanceResponse) => unknown;
  removeMate: (mate: MateResponse) => unknown;
  /** Link a part is open; an interference check is running (for Repeat). */
  adding: boolean;
  checking: boolean;
}

const COMMAND_LABELS: Readonly<Record<string, string>> = {
  mate: "Joint",
  move: "Move",
  add: "Link a part",
  "new component": "New component",
  pattern: "Pattern",
  mirror: "Mirror",
  fastener: "Fastener",
  "fastener-edit": "Edit fastener",
};

/** Why a joint cannot be driven right now, or null. */
function driveBlocker(
  mate: MateResponse,
  instances: readonly InstanceResponse[],
  drive: JointDriveApi,
): string | null {
  if (!isJoint(mate.mate)) return null;
  const moving = instances.find(
    (instance) =>
      instance.id === (isJoint(mate.mate) && mate.mate.b.instance_id),
  );
  if (moving === undefined) return "Its part is inside a sub-assembly";
  if (moving.grounded) return `Unground ${moving.name} to drive it`;
  const target = drive.targetFor(moving.id);
  if (target === null) return "The joint is not solved yet";
  return target.mateId === mate.id
    ? null
    : `${moving.name} is driven by ${target.label}`;
}

export function useAssemblyPageMenus(page: AssemblyPageMenusInput) {
  const { instances, mates, command, view, drive, fasteners, writing, inner } =
    page;
  const navigate = useNavigate();
  const editInPlace = useEditInPlace(page.assemblyId);
  const tool = useMateAuthoringStore((s) => s.tool);
  const picks = useMateAuthoringStore((s) => s.picks);
  const resetPicks = useMateAuthoringStore((s) => s.resetPicks);
  const setTool = useMateAuthoringStore((s) => s.setTool);
  const patternPicking = usePatternPickStore((s) => s.picking !== null);

  // What ran last, for Repeat. The rest note themselves where they start.
  const note = useLastCommandStore((s) => s.note);
  const { adding, checking } = page;
  const fastening = command?.name === "fastener";
  useEffect(() => {
    if (tool !== null) note("assembly", `mate-${tool}`);
  }, [tool, note]);
  useEffect(() => {
    if (adding) note("assembly", "add-part");
  }, [adding, note]);
  useEffect(() => {
    if (fastening) note("assembly", "fastener");
  }, [fastening, note]);
  useEffect(() => {
    if (checking) note("assembly", "interference");
  }, [checking, note]);

  const openDocument = (kind: "part" | "assembly", id: string) =>
    void (kind === "assembly"
      ? navigate({
          to: "/assemblies/$assemblyId",
          params: { assemblyId: id },
        })
      : navigate({ to: "/parts/$partId", params: { partId: id } }));

  const { setSelected } = page;
  /** The same for what is inside a sub-assembly. */
  const inside = (
    row: InnerRow,
  ): { visibility: VisibilityMode; actions: InnerActions } => {
    // Copies of one part are opened as that part.
    const [first] = row.is === "set" ? row.parts : [row];
    const alike =
      row.is === "part" || row.kind === "copies" ? (first ?? null) : null;
    const own = row.is === "part" && !row.copy ? row : null;
    const [occurrenceId] = own === null ? [] : inner.drawn(own);
    return {
      visibility: view.modeInside(row),
      actions: {
        open:
          alike === null || alike.kind === "fastener"
            ? null
            : {
                kind: alike.kind,
                run: () =>
                  openDocument(
                    alike.kind === "part" ? "part" : "assembly",
                    alike.documentId,
                  ),
              },
        editInPlace:
          own?.kind === "part" && occurrenceId !== undefined
            ? () => editInPlace(own.documentId, occurrenceId)
            : null,
        select:
          row.is === "part"
            ? null
            : () => {
                setSelected(null);
                useAssemblyBrowserStore.getState().pick(row.key);
              },
        openOwner: () => openDocument("assembly", row.owner.documentId),
        toggleVisibility: () => view.toggleInside(row),
        isolate: () => view.isolateInside(row),
        setVisibility: (mode) => view.setModeInside(row, mode),
      },
    };
  };

  /** What can be done with a component: its menu, and the right panel. */
  const component: AssemblyMenusInput["component"] = (
    instance,
    occurrenceId,
  ) => {
    const { id } = instance;
    const pointed =
      occurrenceId === undefined ? null : inner.drawnAs(occurrenceId);
    const fastener = fasteners.editable(instance);
    return {
      state: {
        visibility: visibilityModeOf(view.visibility, id),
        alone: instances.length < 2,
        anyHidden: view.hiddenCount > 0,
        busy: writing,
        own: page.own.has(instance.ref_document_id),
      },
      actions: {
        // A library fastener's own part is read-only.
        ...(fastener
          ? { editFastener: () => fasteners.openEdit(instance) }
          : {
              open: () =>
                openDocument(
                  instance.ref_document_kind,
                  instance.ref_document_id,
                ),
            }),
        ...(!fastener && instance.ref_document_kind === "part"
          ? { editInPlace: () => editInPlace(instance.ref_document_id, id) }
          : {}),
        move: () => page.startMove(instance),
        copy: () => page.copyComponent(instance),
        rename: () => page.rename(instance),
        toggleGrounded: () => void page.toggleGrounded(instance),
        ...(instance.hold == null
          ? {}
          : { release: () => void page.release(instance) }),
        toggleVisibility: () => view.toggleVisibility(id),
        isolate: () => view.isolate(id),
        setVisibility: (mode: VisibilityMode) =>
          view.setVisibilityMode(id, mode),
        showAll: view.showAll,
        joint: () => setTool("joint"),
        pattern: () => page.patterns.createFrom(id),
        mirror: () => page.mirrors.createFrom(id),
        remove: () => void page.remove(instance),
        partFile: page.partMoves.of(instance),
        ...(pointed === null
          ? {}
          : {
              selectInside: {
                name: pointed.name,
                run: () => {
                  setSelected(null);
                  useAssemblyBrowserStore.getState().pick(pointed.key);
                },
              },
            }),
      },
    };
  };

  const menus = useAssemblyMenus({
    instances,
    mates,
    selectedInstanceId: page.selectedInstanceId,
    setSelected: page.setSelected,
    dropPress: page.dropPress,
    drawnInside: (key) => {
      const row = inner.at(key);
      return row === null ? [] : inner.drawn(row);
    },
    partsList: page.partsList,
    showAll: view.hiddenCount > 0 ? view.showAll : null,
    command:
      command === null
        ? null
        : {
            name: command.name,
            label:
              tool !== null
                ? mateToolLabel(tool)
                : (COMMAND_LABELS[command.name] ?? "Command"),
            detail: page.moving?.name,
            ok:
              command.ok !== undefined
                ? { run: command.ok, blocker: null }
                : tool !== null && isParametricMate(tool)
                  ? { run: () => {}, blocker: "Pick two faces first" }
                  : null,
            cancel: command.cancel,
            // The parts added so far stay.
            ...(command.name === "add" ? { cancelLabel: "Done" } : {}),
            escCancels: !patternPicking,
            clearPicks: tool !== null && picks.length > 0 ? resetPicks : null,
          },
    component,
    joint: (mate) => {
      const joint = isJoint(mate.mate) ? mate.mate : null;
      const free =
        joint !== null && joint.motion !== "rigid" && joint.motion !== "ball";
      const moving = instances.find((i) => i.id === joint?.b.instance_id);
      return {
        label: jointLabels(mates).get(mate.id) ?? mateLabel(mate.mate),
        tag: mateTags(mates).get(mate.id) ?? "",
        edit: joint === null ? null : () => page.jointDialog.openEdit(mate),
        drive: free
          ? {
              run: () => moving !== undefined && page.startMove(moving),
              blocker: driveBlocker(mate, instances, drive),
            }
          : null,
        remove: () => void page.removeMate(mate),
        busy: writing,
      };
    },
  });
  return { ...menus, component, inside };
}
