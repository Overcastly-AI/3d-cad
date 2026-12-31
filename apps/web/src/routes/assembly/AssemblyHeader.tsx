/** The assembly's header: name and document menu, unit, Export. */
import { type LengthUnit, renameAssembly } from "../../api/assemblies";
import type { AssemblyResponse } from "../../api/assemblies";
import { useState } from "react";

import type { ExportedFile, ExportFormat } from "../../api/exportPart";
import type { useOpenDrawing } from "../../assembly/useOpenDrawing";
import { Breadcrumb } from "../../components/Breadcrumb";
import { DocumentMenu } from "../../components/header/DocumentMenu";
import {
  DocumentSettingsDialog,
  DocumentUnitButton,
} from "../../components/header/DocumentSettingsDialog";
import { ModelExportMenu } from "../../components/header/ExportMenu";
import { RenderButton } from "../../components/header/RenderButton";
import { TopBar } from "../../components/TopBar";
import type { AssemblyExportGate } from "../../features/assemblyExport";
import type { DocumentSettingControls } from "../../lib/useDocumentSettings";

export function AssemblyHeader({
  assembly,
  docVersion,
  refreshGraph,
  mode,
  lengthUnit,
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
  lengthUnit: LengthUnit;
  settings: DocumentSettingControls;
  exporter: (format: ExportFormat) => Promise<ExportedFile>;
  exportBlockedReason: string | undefined;
  exportGate: AssemblyExportGate;
  drawing: ReturnType<typeof useOpenDrawing>;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const name = assembly?.name ?? "Assembly";
  return (
    <TopBar
      actions={
        <>
          <RenderButton />
          <ModelExportMenu
            testIdPrefix="assembly-export"
            exporter={exporter}
            blockedReason={exportBlockedReason}
            partial={exportGate.partial}
            statusLabel={exportGate.statusLabel}
            notice={
              exportGate.notice === null
                ? null
                : { text: exportGate.notice, tone: "flag" }
            }
            confirmReason={exportGate.confirmReason}
            confirmLabel={exportGate.confirmLabel}
            state={exportGate.state}
          />
        </>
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
          onSettings={() => setSettingsOpen(true)}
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
