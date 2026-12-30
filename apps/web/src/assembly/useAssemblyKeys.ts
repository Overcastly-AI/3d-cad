/**
 * The assembly's own keys, in the 3D view and wherever no field or tree row has
 * the keyboard: A opens Add part, I checks interference, V hides, M moves, and
 * J, F, N, K, D, G arm a joint or a mate. Escape and Enter belong to the open
 * command (`useOneCommand`).
 */
import { useEffect } from "react";

import type { InstanceResponse } from "../api/assemblies";
import { isTypingTarget } from "../lib/isTypingTarget";
import { KEY_COPY_INSTANCE, KEY_MOVE_INSTANCE } from "../shortcuts/registry";
import { moveBlocker } from "./assemblyMenus";
import type { MateTool } from "./mateStore";

export function useAssemblyKeys({
  canMate,
  canCheckInterference,
  runInterference,
  toggleTool,
  selectedInstanceId,
  copies,
  hiddenCount,
  isolate,
  showAll,
  toggleVisibility,
  toggleSeveral,
  selectedInstance,
  startMove,
  jointDialogOpen,
  copyComponent,
  toggleAdd,
}: {
  canMate: boolean;
  canCheckInterference: boolean;
  runInterference: () => void;
  toggleTool: (tool: MateTool) => void;
  selectedInstanceId: string | null;
  /** Selected together in the tree ("Select all"). */
  copies: readonly string[];
  hiddenCount: number;
  isolate: (ids: string | readonly string[]) => void;
  showAll: () => void;
  toggleVisibility: (id: string) => void;
  toggleSeveral: (ids: readonly string[]) => void;
  selectedInstance: InstanceResponse | null;
  startMove: (instance: InstanceResponse) => void;
  jointDialogOpen: boolean;
  copyComponent: (instance: InstanceResponse) => void;
  toggleAdd: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      const key = event.key.toLowerCase();
      // Ctrl/⌘+D copies the selected component (the browser's bookmark chord
      // is the workspace's here, selection or not).
      const chord = event.ctrlKey || event.metaKey;
      if (
        chord &&
        !event.altKey &&
        !event.shiftKey &&
        key === KEY_COPY_INSTANCE
      ) {
        event.preventDefault();
        if (selectedInstance !== null) copyComponent(selectedInstance);
        return;
      }
      if (chord || event.altKey) return;
      if (key === "a") {
        event.preventDefault();
        toggleAdd();
        return;
      }
      // M moves the selected component (Fusion's accelerator).
      if (key === KEY_MOVE_INSTANCE && !event.shiftKey) {
        event.preventDefault();
        if (selectedInstance !== null && moveBlocker(selectedInstance) === null)
          startMove(selectedInstance);
        return;
      }
      if (key === "i" && !event.shiftKey && canCheckInterference) {
        event.preventDefault();
        runInterference();
        return;
      }
      // V shows/hides the addressed component; Shift+V isolates it — and, when
      // anything is already hidden, Shift+V is the way BACK (show all), so the
      // one accelerator can never strand a modeler in a scene with no parts in
      // it. Both are no-ops with nothing selected and nothing hidden.
      if (key === "v") {
        event.preventDefault();
        if (event.shiftKey) {
          if (hiddenCount > 0) showAll();
          else if (selectedInstanceId !== null) isolate(selectedInstanceId);
          else if (copies.length > 0) isolate(copies);
        } else if (copies.length > 0) toggleSeveral(copies);
        else if (selectedInstanceId !== null) {
          toggleVisibility(selectedInstanceId);
        }
        return;
      }
      if (!canMate) return;
      if (jointDialogOpen) return;
      const map: Record<string, MateTool> = {
        j: "joint",
        f: "coincident",
        n: "concentric",
        k: "lock",
        d: "distance",
        g: "angle",
      };
      const next = map[key];
      if (next !== undefined) {
        event.preventDefault();
        toggleTool(next);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    canMate,
    canCheckInterference,
    runInterference,
    toggleTool,
    selectedInstanceId,
    hiddenCount,
    isolate,
    showAll,
    toggleVisibility,
    toggleSeveral,
    copies,
    selectedInstance,
    startMove,
    jointDialogOpen,
    copyComponent,
    toggleAdd,
  ]);
}
