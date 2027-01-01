/**
 * The shared feature save path and every editor's submit.
 * Split out of `PartPage.tsx` (SPLIT-PARTPAGE); behaviour unchanged.
 */

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";

import {
  type BooleanParams,
  booleanFeatureCreate,
  type ChamferParams,
  chamferFeatureCreate,
  chamferFeatureUpdate,
  createFeature,
  type DatumParams,
  datumFeatureCreate,
  datumFeatureUpdate,
  type DraftParams,
  draftFeatureCreate,
  draftFeatureUpdate,
  type ExtrudeParams,
  extrudeFeatureCreate,
  extrudeFeatureUpdate,
  type FeatureCreate,
  type FeatureUpdate,
  type FeatureResponse,
  type FilletParams,
  filletFeatureCreate,
  filletFeatureUpdate,
  type HoleParams,
  holeFeatureCreate,
  holeFeatureUpdate,
  type LoftParams,
  loftFeatureCreate,
  loftFeatureUpdate,
  type MirrorParams,
  mirrorFeatureCreate,
  mirrorFeatureUpdate,
  type PatternParams,
  patternFeatureCreate,
  patternFeatureUpdate,
  type RevolveParams,
  revolveFeatureCreate,
  revolveFeatureUpdate,
  type ShellParams,
  shellFeatureCreate,
  shellFeatureUpdate,
  type SheetMetalBaseFlangeParams,
  baseFlangeFeatureCreate,
  baseFlangeFeatureUpdate,
  type SheetMetalEdgeFlangeParams,
  edgeFlangeFeatureCreate,
  edgeFlangeFeatureUpdate,
  type SheetMetalHemParams,
  hemFeatureCreate,
  hemFeatureUpdate,
  type SheetMetalCornerReliefParams,
  cornerReliefFeatureCreate,
  cornerReliefFeatureUpdate,
  type SweepParams,
  sweepFeatureCreate,
  sweepFeatureUpdate,
  type LengthUnit,
  updateFeature,
} from "../../api/parts";
import { FeatureWriteError } from "../../api/envelope";
import type { PipeParams } from "../../api/parts";
import { pipeFeatureCreate, pipeFeatureUpdate } from "../../features/pipe";
import {
  ribFeatureCreate,
  ribFeatureUpdate,
  ribName,
} from "../../features/rib";
import type { RibParams } from "../../api/partTypes";
import type { Sketch3DParams } from "../../api/parts";
import {
  sketch3DFeatureCreate,
  sketch3DFeatureUpdate,
} from "../../features/sketch3d";
import {
  expressionsForParams,
  formulaFieldMounted,
  formulasReadIn,
  inputErrorSentence,
  openedFormulas,
  sessionFormulas,
  setSessionFieldError,
  useFormulaSessionStore,
} from "../../features/fieldFormulas";
import { useBlendPreviewStore } from "../../features/blendPreviewStore";
import { usePreselectStore } from "../../features/preselect";
import { useHoleSettingsStore } from "../../features/holeSettings";
import { pluginErrorSentence } from "../../features/customFeature";
import { useHeldUnit } from "../../units/documentUnit";
import type { EditorFormulas } from "./useEditorFormulas";
import type { OpenEditor } from "./openEditor";
import { withSaved } from "./rebuild";
import type { PartDocument } from "./usePartDocument";
import type { PartBody } from "./usePartBody";
import type { FeatureCatalog } from "./useFeatureCatalog";
import type { EditorSeat } from "./useEditorSeat";
import type { TreeWrites } from "./useTreeWrites";
import {
  acknowledge,
  basisOf,
  ChangedElsewhereError,
} from "../../lib/saveOver";
import { FeatureChangedError, writeOverFeature } from "./writeFromFresh";

/**
 * The envelope with the editor's formulas whose fields it carries (none:
 * `expressions` omitted, which stores none, so a formula replaced by a number
 * is gone).
 */
function withFormulas<T extends FeatureCreate | FeatureUpdate>(
  body: T,
  formulas: Readonly<Record<string, string>>,
): T {
  const feature = body.feature;
  if (feature === undefined || feature === null) return body;
  const expressions = expressionsForParams(feature.params, formulas);
  const next = { ...feature };
  delete next.expressions;
  if (expressions !== undefined) next.expressions = expressions;
  return { ...body, feature: next };
}

type FeatureSubmitParams = Pick<PartDocument, "partId" | "lengthUnit"> &
  Pick<EditorFormulas, "formulaSession"> &
  Pick<PartBody, "editor"> &
  Pick<FeatureCatalog, "features"> &
  Pick<
    EditorSeat,
    "setSelectedFeatureId" | "setSavingEditor" | "setEditorError" | "setEditor"
  > &
  Pick<
    TreeWrites,
    | "refreshTreeAndBody"
    | "beginTreeWrite"
    | "endTreeWrite"
    | "noteWrittenTreeVersion"
  > & {
    /** A save failed after its editor was closed: say it outside the editors. */
    onClosedFailure: (message: string) => void;
  };

function failureSentence(error: unknown, fallback: string): string {
  if (error instanceof FeatureWriteError)
    return pluginErrorSentence(error.code, error.message);
  return error instanceof Error ? error.message : fallback;
}

/** *name*, counted on past the names in *taken*. */
function freeName(name: string, taken: ReadonlySet<string>): string {
  const [, stem = name, count = "1"] = /^(.*?)(\d+)$/.exec(name) ?? [];
  let next = name;
  for (let n = Number(count) + 1; taken.has(next); n += 1) next = `${stem}${n}`;
  return next;
}

export function useFeatureSubmit({
  partId,
  lengthUnit,
  formulaSession,
  editor,
  features,
  setSelectedFeatureId,
  setSavingEditor,
  setEditorError,
  setEditor,
  refreshTreeAndBody,
  beginTreeWrite,
  endTreeWrite,
  noteWrittenTreeVersion,
  onClosedFailure,
}: FeatureSubmitParams) {
  // The shared save path for either body-affecting feature: read the freshest
  // tree_version, retry once on a stale-version race, then invalidate the tree
  // + evaluate + mesh so the body updates through the #2 render path.
  const queryClient = useQueryClient();
  // The unit the open editor reads in (`FeatureEditorSeat` holds the same).
  const readIn = useHeldUnit(lengthUnit, editor);
  // The stored feature the open editor was seeded from: a save replaces all of
  // it, so it must still be that one (or one the user was told about).
  const base = useRef(basisOf<FeatureResponse>(null));
  const editing = editor?.mode === "edit" ? (editor.featureId ?? null) : null;
  useEffect(() => {
    if ((base.current.opened?.id ?? null) === editing) return;
    base.current = basisOf(features.find((feature) => feature.id === editing));
  }, [editing, features]);
  // A new feature is of one opening of its editor: OK pressed again after a lost
  // reply goes on with the one that was sent.
  const created = useRef(basisOf<FeatureResponse>(null));
  const creating = editor?.mode === "create" ? editor.kind : null;
  useEffect(() => {
    created.current = basisOf<FeatureResponse>(null);
  }, [creating]);
  // Two commits in one breath (a double Enter, OK and Enter together) must not
  // create the feature twice: an opening of an editor is saved once.
  const taken = useRef(new WeakSet<OpenEditor>());
  // One write at a time: the next waits for the reply, not for the rebuild.
  const lastWrite = useRef<Promise<void>>(Promise.resolve());
  // Created, but not in the tree this window has read yet.
  const unlisted = useRef(new Set<string>());
  // A reply is for the editor that was saved, which may be closed by then and
  // another one open.
  const openNow = useRef(editor);
  openNow.current = editor;
  const runFeatureSave = useCallback(
    (
      createEnvelope: (version: number) => FeatureCreate,
      updateEnvelope: (version: number) => FeatureUpdate,
      isCreate: boolean,
      featureId: string | undefined,
      fallbackMessage: string,
      /** Runs once the server has accepted the write, before the refresh. */
      onSaved?: () => void,
    ) => {
      const saved = editor;
      if (saved === null || taken.current.has(saved)) return;
      taken.current.add(saved);
      const isOpen = () => openNow.current === saved;
      const done = () =>
        setSavingEditor((saving) => (saving === saved ? null : saving));
      setSavingEditor(saved);
      setEditorError(null);
      // The editor's formulas ride on the envelope (PART-PARAMETERS step 8).
      const session = formulaSession;
      const { key = "", seed = {} } = session ?? {};
      const edits = useFormulaSessionStore.getState();
      const formulas = sessionFormulas(edits, key, seed);
      const opened = openedFormulas(edits, key, seed);
      const basis = isCreate ? created.current : base.current;
      const stored = () => basis.opened?.feature.expressions ?? {};
      const formulasIn = (unit: LengthUnit) =>
        formulasReadIn(formulas, { opened, stored: stored(), readIn, unit });
      const bodyIn = (unit: LengthUnit) =>
        withFormulas(
          isCreate ? createEnvelope(0) : updateEnvelope(0),
          formulasIn(unit),
        ).feature as FeatureResponse["feature"];
      // The part's unit matters to a formula the feature does not have as it is.
      const before = stored();
      const anyNew = Object.entries(formulas).some(
        ([pointer, text]) => before[pointer] !== text,
      );
      // The body on screen is superseded from HERE, not from when the reply
      // lands — see the tree-write block above.
      beginTreeWrite();
      const turn = lastWrite.current;
      let answered = () => {};
      lastWrite.current = new Promise((resolve) => (answered = resolve));
      let name =
        features.find((one) => one.id === featureId)?.name ??
        createEnvelope(0).name;
      let listed: string | null = null;
      void (async () => {
        try {
          await turn;
          if (isCreate) name = freeName(name, unlisted.current);
          const attempt = async (
            version: number,
            _: unknown,
            unit: LengthUnit,
          ) =>
            isCreate && basis.opened === null
              ? createFeature(
                  partId,
                  withFormulas(
                    { ...createEnvelope(version), name },
                    formulasIn(unit),
                  ),
                )
              : updateFeature(
                  partId,
                  basis.opened?.id ?? (featureId as string),
                  withFormulas(updateEnvelope(version), formulasIn(unit)),
                );
          const response = await writeOverFeature(
            partId,
            queryClient,
            basis,
            anyNew ? bodyIn : bodyIn(readIn),
            attempt,
          );
          // The reply carries the version the write PRODUCED: the staleness
          // denominator, in hand a full refetch before either cache has it.
          noteWrittenTreeVersion(
            response.tree_version,
            withSaved(queryClient, partId, response.feature),
          );
          onSaved?.();
          if (isCreate) {
            listed = response.feature.name;
            unlisted.current.add(listed);
          }
          if (isOpen()) {
            setSelectedFeatureId(response.feature.id);
            // The command saved: its picks are a real selection now (preselect
            // rule 3), so the close below must not drop them.
            usePreselectStore.getState().settle();
            // A shaded fillet/chamfer preview of what was just saved stays up
            // until the rebuilt body is drawn.
            useBlendPreviewStore.getState().land(partId);
            setEditor(null);
          }
          done();
          answered();
          await refreshTreeAndBody();
        } catch (error) {
          // It can be OK'd again.
          taken.current.delete(saved);
          done();
          answered();
          if (!isOpen()) {
            onClosedFailure(
              `Saving ${name} failed. ${
                error instanceof FeatureChangedError
                  ? "It was changed after you opened it, so nothing was saved."
                  : failureSentence(error, fallbackMessage)
              }`,
            );
            if (error instanceof ChangedElsewhereError)
              await refreshTreeAndBody();
            return;
          }
          if (error instanceof ChangedElsewhereError) {
            // The next OK is from a user who knows.
            acknowledge(basis, error.now as FeatureResponse | null);
            setEditorError(error.message);
            await refreshTreeAndBody();
            return;
          }
          // A formula the server refused goes on the field it names.
          const pointer =
            error instanceof FeatureWriteError ? error.pointer : null;
          if (
            session !== null &&
            pointer !== null &&
            formulaFieldMounted(pointer)
          ) {
            const sentence = inputErrorSentence((error as Error).message);
            setSessionFieldError(
              session,
              pointer,
              sentence.charAt(0).toUpperCase() + sentence.slice(1),
            );
          } else {
            setEditorError(failureSentence(error, fallbackMessage));
          }
        } finally {
          if (listed !== null) unlisted.current.delete(listed);
          endTreeWrite();
        }
      })();
    },
    [
      editor,
      features,
      formulaSession,
      readIn,
      partId,
      queryClient,
      refreshTreeAndBody,
      beginTreeWrite,
      endTreeWrite,
      noteWrittenTreeVersion,
      onClosedFailure,
    ],
  );

  const submitExtrude = useCallback(
    (params: ExtrudeParams) => {
      const current = editor;
      if (current === null || current.kind !== "extrude") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "extrude").length + 1;
      runFeatureSave(
        (version) =>
          extrudeFeatureCreate(`Extrude${nextIndex}`, params, version),
        (version) => extrudeFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The extrude could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitRevolve = useCallback(
    (params: RevolveParams) => {
      const current = editor;
      if (current === null || current.kind !== "revolve") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "revolve").length + 1;
      runFeatureSave(
        (version) =>
          revolveFeatureCreate(`Revolve${nextIndex}`, params, version),
        (version) => revolveFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The revolve could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitSweep = useCallback(
    (params: SweepParams) => {
      const current = editor;
      if (current === null || current.kind !== "sweep") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "sweep").length + 1;
      runFeatureSave(
        (version) => sweepFeatureCreate(`Sweep${nextIndex}`, params, version),
        (version) => sweepFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The sweep could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitPipe = useCallback(
    (params: PipeParams) => {
      const current = editor;
      if (current === null || current.kind !== "pipe") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "pipe").length + 1;
      runFeatureSave(
        (version) => pipeFeatureCreate(`Pipe${nextIndex}`, params, version),
        (version) => pipeFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The pipe could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitRib = useCallback(
    (params: RibParams) => {
      if (editor === null || editor.kind !== "rib") return;
      runFeatureSave(
        (version) =>
          ribFeatureCreate(ribName(params, features), params, version),
        (version) => ribFeatureUpdate(params, version),
        editor.mode === "create",
        editor.featureId,
        "The rib could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitSketch3D = useCallback(
    (params: Sketch3DParams) => {
      const current = editor;
      if (current === null || current.kind !== "sketch3d") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "sketch_3d").length + 1;
      runFeatureSave(
        (version) =>
          sketch3DFeatureCreate(`3DSketch${nextIndex}`, params, version),
        (version) => sketch3DFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The 3D sketch could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitLoft = useCallback(
    (params: LoftParams) => {
      const current = editor;
      if (current === null || current.kind !== "loft") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "loft").length + 1;
      runFeatureSave(
        (version) => loftFeatureCreate(`Loft${nextIndex}`, params, version),
        (version) => loftFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The loft could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitPattern = useCallback(
    (params: PatternParams) => {
      const current = editor;
      if (current === null || current.kind !== "pattern") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "pattern").length + 1;
      runFeatureSave(
        (version) =>
          patternFeatureCreate(`Pattern${nextIndex}`, params, version),
        (version) => patternFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The pattern could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitMirror = useCallback(
    (params: MirrorParams) => {
      const current = editor;
      if (current === null || current.kind !== "mirror") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "mirror").length + 1;
      runFeatureSave(
        (version) => mirrorFeatureCreate(`Mirror${nextIndex}`, params, version),
        (version) => mirrorFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The mirror could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitFillet = useCallback(
    (params: FilletParams) => {
      const current = editor;
      if (current === null || current.kind !== "fillet") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "fillet").length + 1;
      runFeatureSave(
        (version) => filletFeatureCreate(`Fillet${nextIndex}`, params, version),
        (version) => filletFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The fillet could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitChamfer = useCallback(
    (params: ChamferParams) => {
      const current = editor;
      if (current === null || current.kind !== "chamfer") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "chamfer").length + 1;
      runFeatureSave(
        (version) =>
          chamferFeatureCreate(`Chamfer${nextIndex}`, params, version),
        (version) => chamferFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The chamfer could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitShell = useCallback(
    (params: ShellParams) => {
      const current = editor;
      if (current === null || current.kind !== "shell") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "shell").length + 1;
      runFeatureSave(
        (version) => shellFeatureCreate(`Shell${nextIndex}`, params, version),
        (version) => shellFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The shell could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitDraft = useCallback(
    (params: DraftParams) => {
      const current = editor;
      if (current === null || current.kind !== "draft") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "draft").length + 1;
      runFeatureSave(
        (version) => draftFeatureCreate(`Draft${nextIndex}`, params, version),
        (version) => draftFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The draft could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitHole = useCallback(
    (params: HoleParams) => {
      const current = editor;
      if (current === null || current.kind !== "hole") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "hole").length + 1;
      runFeatureSave(
        (version) => holeFeatureCreate(`Hole${nextIndex}`, params, version),
        (version) => holeFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The hole could not be saved.",
        // The next new hole in this part opens on this one's size, depth and
        // type (enclosure 7), once the server has taken it.
        () => useHoleSettingsStore.getState().remember(partId, params),
      );
    },
    [editor, features, runFeatureSave, partId],
  );

  const submitDatum = useCallback(
    (params: DatumParams) => {
      const current = editor;
      if (current === null || current.kind !== "datum") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "datum").length + 1;
      runFeatureSave(
        (version) => datumFeatureCreate(`Plane${nextIndex}`, params, version),
        (version) => datumFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The datum plane could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitBaseFlange = useCallback(
    (params: SheetMetalBaseFlangeParams) => {
      const current = editor;
      if (current === null || current.kind !== "baseFlange") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "sheet_metal_base_flange")
          .length + 1;
      runFeatureSave(
        (version) =>
          baseFlangeFeatureCreate(`Base flange${nextIndex}`, params, version),
        (version) => baseFlangeFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The base flange could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitEdgeFlange = useCallback(
    (params: SheetMetalEdgeFlangeParams) => {
      const current = editor;
      if (current === null || current.kind !== "edgeFlange") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "sheet_metal_edge_flange")
          .length + 1;
      runFeatureSave(
        (version) =>
          edgeFlangeFeatureCreate(`Edge flange${nextIndex}`, params, version),
        (version) => edgeFlangeFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The edge flange could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitHem = useCallback(
    (params: SheetMetalHemParams) => {
      const current = editor;
      if (current === null || current.kind !== "hem") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "sheet_metal_hem").length + 1;
      runFeatureSave(
        (version) => hemFeatureCreate(`Hem${nextIndex}`, params, version),
        (version) => hemFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The hem could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitCornerRelief = useCallback(
    (params: SheetMetalCornerReliefParams) => {
      const current = editor;
      if (current === null || current.kind !== "cornerRelief") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "sheet_metal_corner_relief")
          .length + 1;
      runFeatureSave(
        (version) =>
          cornerReliefFeatureCreate(
            `Corner relief${nextIndex}`,
            params,
            version,
          ),
        (version) => cornerReliefFeatureUpdate(params, version),
        current.mode === "create",
        current.featureId,
        "The corner relief could not be saved.",
      );
    },
    [editor, features, runFeatureSave],
  );

  const submitCombine = useCallback(
    (params: BooleanParams) => {
      const current = editor;
      if (current === null || current.kind !== "combine") return;
      const nextIndex =
        features.filter((f) => f.feature.type === "boolean").length + 1;
      runFeatureSave(
        (version) =>
          booleanFeatureCreate(`Combine${nextIndex}`, params, version),
        // A boolean is create-only in MB-1 (its operands are fixed at authoring);
        // the update arm is never taken but keeps runFeatureSave's shape.
        (version) => ({
          expected_tree_version: version,
          feature: { type: "boolean", version: 1, params },
        }),
        true,
        undefined,
        "The bodies could not be combined.",
      );
    },
    [editor, features, runFeatureSave],
  );
  return {
    submitExtrude,
    submitRevolve,
    submitSweep,
    submitPipe,
    submitRib,
    submitSketch3D,
    submitLoft,
    submitPattern,
    submitMirror,
    submitFillet,
    submitChamfer,
    submitShell,
    submitDraft,
    submitHole,
    submitDatum,
    submitBaseFlange,
    submitEdgeFlange,
    submitHem,
    submitCornerRelief,
    submitCombine,
    runFeatureSave,
  };
}

export type FeatureSubmit = ReturnType<typeof useFeatureSubmit>;
