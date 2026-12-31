/**
 * The part's header: its name with the document menu, its unit, and Output.
 * Everything the right panel's export block held is here: the four formats
 * under Output, Versions and the .loft copy under the name.
 */
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useState } from "react";

import { downloadBlob, exportPartLoft } from "../../api/exportPart";
import {
  duplicatePart,
  renamePart,
  StaleTreeVersionError,
} from "../../api/parts";
import type { useOpenDrawing } from "../../assembly/useOpenDrawing";
import { Breadcrumb } from "../../components/Breadcrumb";
import { DocumentMenu } from "../../components/header/DocumentMenu";
import {
  DocumentSettingsDialog,
  DocumentUnitButton,
} from "../../components/header/DocumentSettingsDialog";
import { PartOutput } from "../../components/header/PartOutput";
import { TopBar } from "../../components/TopBar";
import { useOutputHold } from "../../features/output";
import type { PartExportBinding } from "../../features/partExport";
import { CHORD_SAVE_VERSION } from "../../shortcuts/registry";
import type { PartDocument } from "./usePartDocument";
import type { PartVersions } from "./usePartVersions";
import type { TreeWrites } from "./useTreeWrites";

export function PartHeader({
  partDocument: { partId, part, mode, lengthUnit, queryClient },
  workspaceMode,
  activeCommand,
  partExport,
  versions,
  drawing,
  treeWrites: { freshTreeVersion, settings },
  onRollToEnd,
}: {
  partDocument: Pick<
    PartDocument,
    "partId" | "part" | "mode" | "lengthUnit" | "queryClient"
  >;
  workspaceMode: string | null;
  /** The open command's name, or null. */
  activeCommand: string | null;
  partExport: PartExportBinding;
  versions: Pick<PartVersions, "openPanel" | "openSave">;
  drawing: ReturnType<typeof useOpenDrawing>;
  treeWrites: Pick<TreeWrites, "freshTreeVersion" | "settings">;
  /** Take the travel stop to the end; undefined when it is there. */
  onRollToEnd: (() => void) | undefined;
}) {
  const navigate = useNavigate();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = part.data?.name ?? "Part";
  // A sketch or a command that is still open is in no file yet.
  const lock =
    mode !== "off"
      ? "Finish the sketch first"
      : activeCommand !== null
        ? `Finish ${activeCommand} first`
        : null;
  useOutputHold(
    lock ?? (workspaceMode === "Measure" ? "Finish Measure first" : null),
  );
  const held = lock === null ? {} : { disabled: true, disabledReason: lock };

  const rename = useCallback(
    async (next: string) => {
      try {
        await renamePart(partId, next, await freshTreeVersion());
      } catch (failure) {
        if (!(failure instanceof StaleTreeVersionError)) throw failure;
        await queryClient.invalidateQueries({ queryKey: ["features", partId] });
        throw new Error("The part changed in another window. Try again.");
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["part", partId] }),
        queryClient.invalidateQueries({ queryKey: ["features", partId] }),
        queryClient.invalidateQueries({ queryKey: ["parts"] }),
      ]);
    },
    [partId, freshTreeVersion, queryClient],
  );
  const attempt = async (action: () => Promise<void>, failed: string) => {
    setError(null);
    try {
      await action();
    } catch {
      setError(failed);
    }
  };
  const saveLoft = () =>
    attempt(async () => {
      const { blob, filename } = await exportPartLoft(partId);
      downloadBlob(blob, filename);
    }, "The .loft copy could not be written. Try again.");
  const duplicate = () =>
    attempt(async () => {
      const copy = await duplicatePart(partId);
      await queryClient.invalidateQueries({ queryKey: ["parts"] });
      await navigate({ to: "/parts/$partId", params: { partId: copy.id } });
    }, "The part could not be duplicated. Try again.");

  return (
    <TopBar
      actions={
        <PartOutput
          partExport={partExport}
          lock={lock}
          onRollToEnd={onRollToEnd}
        />
      }
    >
      <Breadcrumb register="parts" mode={workspaceMode}>
        <DocumentMenu
          name={name}
          testId="part-name"
          onRename={rename}
          renameBlocked={part.data === undefined ? "Loading the part…" : null}
          onSettings={() => setSettingsOpen(true)}
          error={error}
          onDismissError={() => setError(null)}
          sections={[
            {
              key: "file",
              items: [
                {
                  key: "save-version",
                  label: "Save a version",
                  shortcut: CHORD_SAVE_VERSION,
                  ...held,
                  onSelect: versions.openSave,
                  "data-testid": "part-save-version",
                },
                {
                  key: "versions",
                  label: "Versions",
                  ...held,
                  onSelect: versions.openPanel,
                  "data-testid": "part-versions",
                },
                {
                  key: "loft",
                  label: "Save a .loft copy",
                  description: "The editable model, for any Loft",
                  ...held,
                  onSelect: () => void saveLoft(),
                  "data-testid": "part-export-loft",
                },
              ],
            },
            {
              key: "next",
              items: [
                {
                  key: "drawing",
                  label: "Make a drawing",
                  ...held,
                  ...(drawing.drawingBusy ? { disabled: true } : {}),
                  onSelect: drawing.openDrawing,
                  "data-testid": "document-drawing",
                },
                {
                  key: "duplicate",
                  label: "Duplicate",
                  ...held,
                  onSelect: () => void duplicate(),
                  "data-testid": "document-duplicate",
                },
              ],
            },
          ]}
        />
      </Breadcrumb>
      <DocumentUnitButton
        unit={lengthUnit}
        onOpen={() => setSettingsOpen(true)}
      />
      {settingsOpen ? (
        <DocumentSettingsDialog
          documentName={name}
          settings={settings}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}
    </TopBar>
  );
}
