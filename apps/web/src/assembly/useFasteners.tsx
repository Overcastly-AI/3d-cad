/** Both fastener commands of the assembly workspace: insert, and change in
 * place. The page mounts what this returns. */
import type { ReactNode } from "react";

import type { InstanceResponse } from "../api/assemblies";
import type { SceneInstance } from "../viewport/AssemblyScene";
import type { PreviewedPart } from "../viewport/PlacementPreviewLayer";
import type { AssemblyCommand } from "./assemblyCommands";
import { useFastenerEdit } from "./useFastenerEdit";
import { type FastenerInsertApi, useFastenerInsert } from "./useFastenerInsert";
import type { FastenerToolInput } from "./useStackParts";

export interface FastenersApi {
  commands: readonly AssemblyCommand[];
  writing: boolean;
  band: FastenerInsertApi["band"];
  hud: ReactNode;
  /** The open command's preview, or null when neither is open. */
  previewed: readonly PreviewedPart[] | null;
  /** The scene without what an edit's preview stands in for. */
  withoutReplaced: (
    scene: readonly SceneInstance[],
  ) => readonly SceneInstance[];
  editable: (instance: InstanceResponse) => boolean;
  openEdit: (instance: InstanceResponse) => void;
}

export function useFasteners(input: FastenerToolInput): FastenersApi {
  const insert = useFastenerInsert(input);
  const edit = useFastenerEdit(input);
  const { replaced } = edit;
  return {
    commands: [insert.command, edit.command],
    writing: insert.writing || edit.writing,
    band: insert.band,
    hud: insert.hud ?? edit.hud,
    previewed: insert.command.open
      ? insert.previewed
      : edit.command.open
        ? edit.previewed
        : null,
    withoutReplaced: (scene) =>
      replaced.size === 0
        ? scene
        : scene.filter(
            (row) =>
              !replaced.has(row.id) &&
              !(row.patternCopy === true && replaced.has(row.groupId ?? "")),
          ),
    editable: edit.editable,
    openEdit: edit.openEdit,
  };
}
