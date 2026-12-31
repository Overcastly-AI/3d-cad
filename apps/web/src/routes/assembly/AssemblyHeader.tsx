/** The assembly's header: name and document menu, Output. */
import { renameAssembly } from "../../api/assemblies";
import type { AssemblyResponse } from "../../api/assemblies";

import type { ExportedFile, ExportFormat } from "../../api/exportPart";
import type { useOpenDrawing } from "../../assembly/useOpenDrawing";
import { Breadcrumb } from "../../components/Breadcrumb";
import { DocumentMenu } from "../../components/header/DocumentMenu";
import { DocumentSettings } from "../../components/header/DocumentSettingsDialog";
import { ModelOutput } from "../../components/OutputDrawer";
import { TopBar } from "../../components/TopBar";
import { openDocumentSettings } from "../../features/documentSettings";
import type { AssemblyExportGate } from "../../features/assemblyExport";
import type { DocumentSettingControls } from "../../lib/useDocumentSettings";

export function AssemblyHeader({
  assembly,
  docVersion,
  refreshGraph,
  mode,
  settings,
  exporter,
  exportBlockedReason,
  exportGate,
  drawing,
}: {
  /** The assembly, once it has loaded. */
  assembly: AssemblyResponse | undefined;
  docVersion: number;
  refreshGraph: () => Promise<unknown>;
  mode: string | null;
  settings: DocumentSettingControls;
  exporter: (format: ExportFormat) => Promise<ExportedFile>;
  exportBlockedReason: string | undefined;
  exportGate: AssemblyExportGate;
  drawing: ReturnType<typeof useOpenDrawing>;
}) {
  const name = assembly?.name ?? "Assembly";
  return (
    <TopBar
      actions={
        <ModelOutput
          testIdPrefix="assembly-export"
          render
          exporter={exporter}
          blockedReason={exportBlockedReason}
          partial={exportGate.partial}
          statusLabel={exportGate.statusLabel}
          notice={
            exportGate.notice === null
              ? null
              : {
                  text: exportGate.notice,
                  // Ready, with something named: nothing is wrong.
                  tone: exportGate.state === "ready" ? "quiet" : "flag",
                }
          }
          confirmReason={exportGate.confirmReason}
          confirmLabel={exportGate.confirmLabel}
          state={exportGate.state}
        />
      }
    >
      <Breadcrumb register="assemblies" mode={mode}>
        <DocumentMenu
          name={name}
          testId="assembly-name"
          onRename={async (next) => {
            if (assembly === undefined) return;
            await renameAssembly(assembly.id, next, docVersion);
            await refreshGraph();
          }}
          renameBlocked={
            assembly === undefined ? "Loading the assembly…" : null
          }
          onSettings={openDocumentSettings}
          sections={[
            {
              key: "next",
              items: [
                {
                  key: "drawing",
                  label: "Make a drawing",
                  disabled: assembly === undefined || drawing.drawingBusy,
                  onSelect: drawing.openDrawing,
                  "data-testid": "document-drawing",
                },
              ],
            },
          ]}
        />
      </Breadcrumb>
      <DocumentSettings documentName={name} settings={settings} />
    </TopBar>
  );
}
