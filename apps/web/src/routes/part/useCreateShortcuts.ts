/**
 * The Create/Modify accelerators' opener table, and the shortcut held while a
 * command saves. Split out of `PartPage.tsx`; behaviour unchanged.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import { isTypingTarget } from "../../lib/isTypingTarget";
import { useGlobalKeys } from "../../lib/modalGate";
import { PART_CREATE_SHORTCUTS } from "../../shortcuts/registry";
import type { OpenEditor } from "./openEditor";
import { typeIntoFocusedField } from "./typeAhead";

export type CreateOpeners = Record<
  string,
  { open: () => void; enabled: boolean }
>;

export interface CreateOpenerInputs {
  hasBody: boolean;
  hasSolvedSketch: boolean;
  canSweep: boolean;
  canLoft: boolean;
  startSketch: () => void;
  openCreateExtrude: () => void;
  openCreateRevolve: () => void;
  openCreateFillet: () => void;
  openCreateChamfer: () => void;
  openCreatePattern: () => void;
  openCreateSweep: () => void;
  openCreateLoft: () => void;
  openCreateShell: () => void;
  openCreateDraft: () => void;
  openCreateHole: () => void;
  openCreateMirror: () => void;
}

/**
 * Key -> opener, each gated on the same condition the band's own button uses.
 * The letters are read from `PART_CREATE_SHORTCUTS`, never written here: this
 * table maps a key to its OPENER, the registry decides what the key IS.
 */
export function useCreateOpeners(inputs: CreateOpenerInputs): CreateOpeners {
  const {
    hasBody,
    hasSolvedSketch,
    canSweep,
    canLoft,
    startSketch,
    openCreateExtrude,
    openCreateRevolve,
    openCreateFillet,
    openCreateChamfer,
    openCreatePattern,
    openCreateSweep,
    openCreateLoft,
    openCreateShell,
    openCreateDraft,
    openCreateHole,
    openCreateMirror,
  } = inputs;
  return useMemo<CreateOpeners>(
    () => ({
      k: { open: startSketch, enabled: true },
      e: { open: openCreateExtrude, enabled: hasSolvedSketch },
      r: { open: openCreateRevolve, enabled: hasSolvedSketch },
      f: { open: openCreateFillet, enabled: hasBody },
      c: { open: openCreateChamfer, enabled: hasBody },
      p: { open: openCreatePattern, enabled: hasBody },
      s: { open: openCreateSweep, enabled: canSweep },
      l: { open: openCreateLoft, enabled: canLoft },
      h: { open: openCreateShell, enabled: hasBody },
      d: { open: openCreateDraft, enabled: hasBody },
      o: { open: openCreateHole, enabled: hasBody },
      i: { open: openCreateMirror, enabled: hasBody },
    }),
    [
      hasBody,
      hasSolvedSketch,
      canSweep,
      canLoft,
      startSketch,
      openCreateExtrude,
      openCreateRevolve,
      openCreateFillet,
      openCreateChamfer,
      openCreatePattern,
      openCreateSweep,
      openCreateLoft,
      openCreateShell,
      openCreateDraft,
      openCreateHole,
      openCreateMirror,
    ],
  );
}

/**
 * A SHORTCUT PRESSED WHILE THE COMMAND BEFORE IT IS STILL SAVING (benchmark
 * item 13). Enter-to-create keeps the editor open until the write returns,
 * and the accelerators are locked behind an open editor, so O pressed
 * straight after Enter was dropped and the "2.5" typed next went to the view
 * shortcuts. The letter is held and opens its command the moment the editor
 * closes; the value characters typed after it are held too, and typed into
 * the new command's focused field. A failed save keeps the editor open and
 * drops what was held, since the user now has an error to read.
 */
export function useHeldCreateShortcut({
  modeOff,
  editor,
  editorSaving,
  createOpeners,
}: {
  modeOff: boolean;
  editor: OpenEditor | null;
  editorSaving: boolean;
  createOpeners: CreateOpeners;
}): void {
  const heldCreate = useRef<{ key: string; typed: string } | null>(null);
  // WHICH editor is saving. The seat's saving flag outlives the editor it was
  // raised for (it drops after the body refresh), so a command opened in that
  // tail would otherwise have its own typing taken for shortcuts.
  const [savingEditor, setSavingEditor] = useState<OpenEditor | null>(null);
  useEffect(() => {
    setSavingEditor(editorSaving ? (prev) => prev ?? editor : null);
    // `editor` is read only at the edge where saving starts.
  }, [editorSaving]);
  useGlobalKeys(
    "a create shortcut held while a command saves",
    modeOff && editor !== null && editor === savingEditor
      ? (event: KeyboardEvent) => {
          if (event.metaKey || event.ctrlKey || event.altKey) return;
          const held = heldCreate.current;
          if (held === null) {
            const key = event.key.toLowerCase();
            if (!PART_CREATE_SHORTCUTS.some((entry) => entry.key === key)) {
              return;
            }
            heldCreate.current = { key, typed: "" };
          } else if (/^[0-9.,-]$/.test(event.key)) {
            held.typed += event.key;
          } else {
            return;
          }
          // Capture phase, and immediate: the view digits must not see it.
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      : null,
    // While saving, the open form is already written: a key that lands in one
    // of its fields means nothing there, so the held shortcut takes it.
    { capture: true, whileTyping: true },
  );
  useEffect(() => {
    const held = heldCreate.current;
    if (held === null) return;
    if (editor !== null) {
      if (!editorSaving) heldCreate.current = null;
      return;
    }
    heldCreate.current = null;
    const opener = createOpeners[held.key];
    if (opener === undefined || !opener.enabled || !modeOff) return;
    opener.open();
    if (held.typed !== "") typeIntoFocusedField(held.typed);
  }, [editor, editorSaving, createOpeners, modeOff]);
}

/**
 * Create/Modify accelerators (mode off). Every verb the band names with a
 * `new-<id>` button and a letter is here, each gated on the same condition
 * that button uses — the same guard grammar as the Measure M accelerator.
 *
 * The letters are read from `PART_CREATE_SHORTCUTS`, never written here: this
 * table maps a key to its OPENER, the registry decides what the key IS. A
 * letter typed into this file would be a second source for the binding and
 * would drift from the reference that teaches it.
 *
 * These are LOCKED behind an open editor exactly like the pointer band is: an
 * open command owns the picks, and firing another opener would `setEditor(...)`
 * over the top, silently discarding the in-progress selection (the keyboard
 * twin of the fillet→extrude pick-loss the pointer lock closes).
 *
 * Live while `active` (mode off, no command open). Moved from `PartPage.tsx`
 * unchanged.
 */
export function useCreateAccelerators(
  active: boolean,
  createOpeners: CreateOpeners,
): void {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // A proposal note on screen has FIRST claim on the letter it prints
      // (FLOW-B2, W2 direction §3.5). The note binds the same letters on
      // `window` in the CAPTURE phase and calls `preventDefault()`; this
      // listener is a bubble-phase one on the same target, so capture has
      // already run by the time we are here and `defaultPrevented` is the
      // signal that the note consumed the key.
      //
      // Without this line pressing `E` while the extrude offer is showing runs
      // BOTH handlers: the note's accept (extrude seeded with the offered
      // profile) and then this opener's generic `openCreateExtrude`, which
      // `setEditor(...)`s over the top with the DEFAULT profile. The editor is
      // open either way and looks right — the profile is merely the wrong one,
      // which is the silent-wrong-result class rather than a visible break.
      if (event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      // The keys come from `shortcuts/registry` — the SAME table the key card
      // prints (UI-REVIEW F4), so a re-keyed verb cannot leave the reference
      // teaching a letter nothing listens for.
      const key = event.key.toLowerCase();
      // Each row's `enabled` is the condition the band's own button uses for
      // the same verb, so the keyboard and the pointer can never disagree about
      // whether a verb is available.
      const openers = createOpeners;
      const opener = PART_CREATE_SHORTCUTS.some((entry) => entry.key === key)
        ? openers[key]
        : undefined;
      if (opener !== undefined && opener.enabled) {
        event.preventDefault();
        opener.open();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, createOpeners]);
}
