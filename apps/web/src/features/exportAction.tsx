/**
 * Export of a part or an assembly: the formats, and the download with what it
 * says when it fails. Mounted by the header's Output button
 * (`components/OutputDrawer.tsx`).
 */
import { GlbIcon, StepIcon, StlIcon, ThreeMfIcon } from "@loft/design";
import type { ReactNode } from "react";
import { useCallback, useRef, useState } from "react";
import { create } from "zustand";

import {
  downloadBlob,
  ExportRefusedError,
  type ExportedFile,
  type ExportFormat,
} from "../api/exportPart";
import { useLastExport } from "./lastExport";

export interface ExportFormatEntry {
  readonly format: ExportFormat;
  /** A format is what an engineer recognizes it by. */
  readonly label: string;
  /** What the file is for. */
  readonly description: string;
  readonly icon: ReactNode;
}

/**
 * The formats a solid can be written as, in the menu's order. STEP is first
 * because it is the only lossless one and the answer to "send this to a
 * machine shop"; then the three meshes. STL is ahead of 3MF because people
 * reach for it by name; the descriptions say why 3MF is the better print file.
 */
export const EXPORT_FORMATS: readonly ExportFormatEntry[] = [
  {
    format: "step",
    label: "STEP",
    description: "Other CAD and machine shops",
    icon: <StepIcon size={16} />,
  },
  {
    format: "stl",
    label: "STL",
    description: "3D printing, shape only",
    icon: <StlIcon size={16} />,
  },
  {
    format: "3mf",
    label: "3MF",
    description: "3D printing, keeps the units",
    icon: <ThreeMfIcon size={16} />,
  },
  {
    format: "glb",
    label: "GLB",
    description: "Viewing and sharing",
    icon: <GlbIcon size={16} />,
  },
];

/**
 * An export asked for from somewhere other than its menu (the `/` search). The
 * Output button takes it, so it runs through the same confirm and reports its
 * failure in the same place as a click would.
 */
export const useExportRequestStore = create<{
  format: ExportFormat | null;
  ask: (format: ExportFormat | null) => void;
}>((set) => ({ format: null, ask: (format) => set({ format }) }));

export interface ExportAction {
  /** The format currently being written, or null. */
  readonly busy: ExportFormat | null;
  /** What the last failure SAYS, or null when the last attempt did not fail. */
  readonly failure: string | null;
  /** Take the failure off the screen. */
  readonly dismiss: () => void;
  /** Fetch the file and hand it to the browser as a named download. */
  readonly run: (format: ExportFormat) => Promise<void>;
  /**
   * A format click: runs at once, or — when the caller asked for a confirm —
   * arms that format and waits for `confirm()`.
   */
  readonly request: (format: ExportFormat) => void;
  /** The format waiting on an explicit "Export anyway", or null. */
  readonly armed: ExportFormat | null;
  /** Write the armed format. */
  readonly confirm: () => void;
  /** Drop the armed format without writing anything. */
  readonly cancel: () => void;
}

/**
 * THE COPY FOR A FAILED EXPORT, keyed on the server's refusal code.
 *
 * A refusal that names a cure gets the cure. The two mesh refusals are the
 * ones a user can act on: the body is fine and another format writes it.
 * Anything else, including a transport failure with no envelope at all, keeps
 * the generic line. It is the only honest thing to say when the reason is
 * unknown.
 *
 * `export_mesh_too_dense` (MESH-TOO-DENSE-COPY-1): a 3MF of a many-turn twist.
 * lib3mf re-meshes a copy of the body at full cost, so the geometry service
 * refuses it rather than spend minutes. STL, STEP and GLB of the same body
 * work. `export_mesh_not_manifold` is the same kind of refusal, from a body
 * whose surface touches itself along a line; 3MF requires a manifold mesh.
 */
export function exportFailureCopy(
  format: ExportFormat,
  code: string | null,
): string {
  const name = format.toUpperCase();
  switch (code) {
    case "export_mesh_too_dense":
      return (
        `This twisted body is too dense to write as ${name} in reasonable ` +
        "time. Export STL or STEP instead, or reduce the twist."
      );
    case "export_mesh_not_manifold":
      return (
        "This body's surface touches itself along a line, so it cannot be " +
        `written as the manifold mesh ${name} requires. Export STEP or STL ` +
        "instead, or give the contact some width with a small fillet or " +
        "clearance."
      );
    default:
      return (
        `Export failed — the ${name} file could not be written. Check ` +
        "that the gateway is running, then try again."
      );
  }
}

/**
 * The write itself: one request in flight at a time, and a failure that is
 * remembered until the next attempt (a download that silently does nothing is
 * indistinguishable from a broken button).
 */
export function useExportAction(
  exporter: (format: ExportFormat) => Promise<ExportedFile>,
  /**
   * Ask once before writing (an assembly whose mates did not all solve — the
   * file would hold parts where nobody put them). Turning it off disarms.
   */
  confirmFirst = false,
): ExportAction {
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const [armedFormat, setArmed] = useState<ExportFormat | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  // Not `busy`, which a second press can come before.
  const running = useRef(false);
  const run = useCallback(
    async (format: ExportFormat) => {
      if (running.current) return;
      running.current = true;
      setBusy(format);
      setFailure(null);
      try {
        const { blob, filename } = await exporter(format);
        downloadBlob(blob, filename);
        useLastExport.getState().note("model", format);
      } catch (error) {
        const code = error instanceof ExportRefusedError ? error.code : null;
        setFailure(exportFailureCopy(format, code));
      } finally {
        running.current = false;
        setBusy(null);
      }
    },
    [exporter],
  );

  // Derived, not synced: a confirm armed while the assembly was partial means
  // nothing once it solves cleanly, and must not linger to be clicked later.
  const armed = confirmFirst ? armedFormat : null;
  const request = useCallback(
    (format: ExportFormat) => {
      if (confirmFirst) {
        setFailure(null);
        setArmed(format);
      } else void run(format);
    },
    [confirmFirst, run],
  );
  const confirm = useCallback(() => {
    if (armed === null) return;
    setArmed(null);
    void run(armed);
  }, [armed, run]);
  const cancel = useCallback(() => setArmed(null), []);
  const dismiss = useCallback(() => setFailure(null), []);

  return {
    busy,
    failure,
    dismiss,
    run,
    request,
    armed,
    confirm,
    cancel,
  };
}
