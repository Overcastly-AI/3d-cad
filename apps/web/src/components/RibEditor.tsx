/**
 * The Rib editor (RIB-WEB): Fusion 360's Rib and Web and SolidWorks' Rib, in
 * the same title-block seat as every feature editor. The sketch's open lines
 * become thin walls that grow until they meet the body.
 *
 * What it would build is drawn live by the kernel (`ribPreviewStore`), and a
 * rib the kernel refuses is refused here, in its words, before it is written.
 * Keyboard-first: Enter commits, Escape cancels.
 */
import {
  Checkbox,
  Panel,
  PanelActionCell,
  SegmentedControl,
  type SegmentOption,
  SelectField,
} from "@loft/design";
import { type KeyboardEvent, useCallback, useEffect, useState } from "react";

import type { RibParams } from "../api/partTypes";
import { useCommandBridge } from "../features/commandActions";
import { friendlyFeatureError } from "../features/featureErrors";
import {
  buildRibParams,
  ribDraft,
  ribDraftError,
  type RibDirection,
  type RibExtent,
  type RibForm,
  type RibSide,
  type RibSketchOption,
  type RibThicknessAt,
  ribSubmitBlocker,
} from "../features/rib";
import { useRibPreviewStore } from "../features/ribPreviewStore";
import { useDocumentLengthUnit } from "../units/documentUnit";
import { EditorCard } from "./EditorCard";
import { ValueField } from "./ValueField";

export interface RibEditorProps {
  mode: "create" | "edit";
  /** The sketches before the rib, in tree order. */
  sketches: readonly RibSketchOption[];
  initial: RibForm;
  onSubmit: (params: RibParams) => void;
  onCancel: () => void;
  saving: boolean;
  error: string | null;
}

const DIRECTIONS: ReadonlyArray<SegmentOption<RibDirection>> = [
  {
    value: "parallel",
    label: "Rib",
    "data-testid": "rib-direction-parallel",
    "aria-label": "Direction: Rib, in the sketch plane",
  },
  {
    value: "normal",
    label: "Web",
    "data-testid": "rib-direction-normal",
    "aria-label": "Direction: Web, normal to the sketch",
  },
];

const SIDES: ReadonlyArray<SegmentOption<RibSide>> = [
  {
    value: "symmetric",
    label: "Both",
    "data-testid": "rib-side-symmetric",
    "aria-label": "Thickness: half each side of the line",
  },
  {
    value: "one_side",
    label: "One side",
    "data-testid": "rib-side-one",
    "aria-label": "Thickness: one side of the line",
  },
  {
    value: "other_side",
    label: "Other",
    "data-testid": "rib-side-other",
    "aria-label": "Thickness: the other side of the line",
  },
];

const EXTENTS: ReadonlyArray<SegmentOption<RibExtent>> = [
  {
    value: "to_next",
    label: "To next",
    "data-testid": "rib-extent-next",
    "aria-label": "Extent: To next",
  },
  {
    value: "distance",
    label: "Depth",
    "data-testid": "rib-extent-depth",
    "aria-label": "Extent: Depth",
  },
];

const THICKNESS_AT: ReadonlyArray<SegmentOption<RibThicknessAt>> = [
  {
    value: "top",
    label: "Top",
    "data-testid": "rib-thickness-at-top",
    "aria-label": "Thickness measured at the top, on the sketch line",
  },
  {
    value: "base",
    label: "Base",
    "data-testid": "rib-thickness-at-base",
    "aria-label": "Thickness measured at the base, where the rib lands",
  },
];

export function RibEditor({
  mode,
  sketches,
  initial,
  onSubmit,
  onCancel,
  saving,
  error,
}: RibEditorProps) {
  const unit = useDocumentLengthUnit();
  const [form, setForm] = useState<RibForm>(initial);
  useEffect(() => setForm(initial), [initial]);
  const patch = (change: Partial<RibForm>) =>
    setForm((f) => ({ ...f, ...change }));

  // Publish what Create would write; clear it when the editor goes.
  const setRequest = useRibPreviewStore((s) => s.setRequest);
  useEffect(
    () => setRequest(buildRibParams(form, unit)),
    [form, unit, setRequest],
  );
  useEffect(() => () => setRequest(null), [setRequest]);
  const result = useRibPreviewStore((s) => s.result);
  const settled = useRibPreviewStore((s) => s.settled);
  const failure = useRibPreviewStore((s) => s.failure);
  const refused = settled && result?.error ? result.error : null;
  const refusal =
    refused === null
      ? null
      : friendlyFeatureError(refused.code, refused.message, "rib");

  const blocker = saving
    ? null
    : (ribSubmitBlocker(form, unit) ??
      (refusal === null ? null : "This rib cannot be built yet."));
  const canSubmit = blocker === null && !saving;
  // Create waits for the kernel's word on THESE params: a fast Enter is held
  // until the preview answers, then creates the rib or shows the refusal. A
  // preview that cannot be fetched does not block: the rebuild decides then.
  // An edit in the meantime, or leaving the part, lets the held Enter go.
  const asked = useRibPreviewStore((s) => s.request);
  const [held, setHeld] = useState<RibParams | null>(null);
  const submit = useCallback(() => {
    const params = buildRibParams(form, unit);
    if (params === null || !canSubmit) return;
    setRequest(params);
    const preview = useRibPreviewStore.getState();
    if (preview.settled) onSubmit(params);
    else setHeld(preview.request);
  }, [form, onSubmit, unit, canSubmit, setRequest]);
  useEffect(() => {
    if (held === null || (held === asked && !settled)) return;
    setHeld(null);
    if (held === asked) submit();
  }, [held, asked, settled, submit]);
  const checking = held !== null && !saving;
  useCommandBridge(submit, canSubmit);

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault();
        submit();
      }
    },
    [submit],
  );

  const web = form.direction === "normal";
  const shown = error ?? refusal;
  return (
    <EditorCard
      onKeyDown={onKeyDown}
      footer={
        <>
          {shown !== null ? (
            <p
              role="alert"
              data-testid="rib-error"
              className="border border-b-0 border-flag bg-anvil px-3 py-2 font-body text-xs text-flag"
            >
              {shown}
            </p>
          ) : null}
          <div className="grid grid-cols-2 divide-x divide-hairline border border-t-0 border-hairline bg-anvil">
            <PanelActionCell
              label="Cancel"
              caption="Esc"
              data-testid="rib-cancel"
              disabled={saving}
              onClick={onCancel}
            />
            <PanelActionCell
              label={
                saving
                  ? "Saving…"
                  : checking
                    ? "Checking…"
                    : mode === "create"
                      ? "Create"
                      : "Save"
              }
              caption="Enter"
              data-testid="rib-submit"
              aria-busy={saving || checking}
              disabled={!canSubmit}
              disabledReason={blocker ?? undefined}
              onClick={submit}
            />
          </div>
        </>
      }
    >
      <Panel aria-label="Rib" data-testid="rib-editor">
        <div>
          <h2 className="px-3 pb-1 pt-3 font-display text-2xs uppercase tracking-[0.18em] text-gauge">
            {`${mode === "create" ? "New" : "Edit"} ${web ? "web" : "rib"}`}
          </h2>
          <div className="flex flex-col gap-2 px-3 pb-3 pt-1">
            <SelectField
              label="Sketch"
              data-testid="rib-sketch"
              value={form.sketchId}
              options={[
                ...(form.sketchId === ""
                  ? [{ value: "", label: "Pick a sketch" }]
                  : []),
                ...sketches.map((s) => ({ value: s.id, label: s.name })),
              ]}
              onChange={(e) => patch({ sketchId: e.target.value })}
            />
            <SegmentedControl
              label="Direction"
              value={form.direction}
              options={DIRECTIONS}
              onChange={(direction) => patch({ direction })}
            />
            <p
              className="-mt-1 font-body text-xs text-gauge"
              data-testid="rib-direction-note"
            >
              {web
                ? "Every line grows away from the sketch plane."
                : "The line grows within the sketch's own plane."}
            </p>
            <ValueField
              label="Thickness"
              unit={unit}
              kind="length"
              pointer="/thickness_mm"
              autoFocus
              data-testid="rib-thickness"
              value={form.thicknessInput}
              onValueChange={(thicknessInput) => patch({ thicknessInput })}
              onFocus={(e) => e.currentTarget.select()}
            />
            <SegmentedControl
              label="Side"
              value={form.side}
              options={SIDES}
              onChange={(side) => patch({ side })}
            />
            <SegmentedControl
              label="Extent"
              value={form.extent}
              options={EXTENTS}
              onChange={(extent) => patch({ extent })}
            />
            {form.extent === "distance" ? (
              <ValueField
                label="Depth"
                unit={unit}
                kind="length"
                pointer="/distance_mm"
                data-testid="rib-depth"
                value={form.depthInput}
                onValueChange={(depthInput) => patch({ depthInput })}
                onFocus={(e) => e.currentTarget.select()}
              />
            ) : null}
            <ValueField
              label="Draft angle"
              unit="°"
              kind="angle"
              pointer="/draft_angle_deg"
              data-testid="rib-draft"
              value={form.draftInput}
              error={ribDraftError(form)}
              onValueChange={(draftInput) => patch({ draftInput })}
              onFocus={(e) => e.currentTarget.select()}
            />
            {(ribDraft(form) ?? 0) > 0 ? (
              <>
                <SegmentedControl
                  label="Thickness at"
                  value={form.thicknessAt}
                  options={THICKNESS_AT}
                  onChange={(thicknessAt) => patch({ thicknessAt })}
                />
                <p
                  className="-mt-1 font-body text-xs text-gauge"
                  data-testid="rib-draft-note"
                >
                  {form.thicknessAt === "top"
                    ? "Both sides widen from the line toward the base."
                    : "Both sides narrow from the base up to the line."}
                </p>
              </>
            ) : null}
            <Checkbox
              label="Flip direction"
              data-testid="rib-flip"
              checked={form.flip}
              onChange={(flip) => patch({ flip })}
              description="Grow the other way from the line."
            />
            {failure !== null ? (
              <p
                role="status"
                className="font-body text-xs text-gauge"
                data-testid="rib-preview-failure"
              >
                No preview: {failure}
              </p>
            ) : null}
          </div>
        </div>
      </Panel>
    </EditorCard>
  );
}
