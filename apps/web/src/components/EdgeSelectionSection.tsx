/**
 * The edge-selection half of the Fillet and Chamfer dialogs (FILLET-RULES):
 * "Pick edges" (the default, with Tangent chain on, as in SolidWorks) or
 * "By rule", Fusion 360's rule fillet. A rule names features and faces, not
 * edges, and is resolved again on every rebuild, so ribs added later get
 * their roots rounded with no re-pick.
 *
 * Whatever the mode, the selector the dialog would submit is published to
 * the edge-preview store; the viewport draws the edges it takes and this
 * section says how many, before Apply. A rule that takes nothing says so in
 * words (the feature would carry the same warning).
 *
 * Faces for a rule side are clicked on the model through the shared face-pick
 * store and overlay the Shell dialog uses (planar faces), armed one side at a
 * time.
 */
import {
  Checkbox,
  PickChips,
  SegmentedControl,
  SelectField,
} from "@loft/design";
import { type ReactNode, useEffect, useMemo, useState } from "react";

import type { EdgeSignature, PlanarFaceSignature } from "../api/parts";
import { useEdgePickStore } from "../features/edgePickStore";
import {
  previewCountLine,
  useEdgePreviewStore,
} from "../features/edgePreviewStore";
import { faceSignatureKey } from "../features/face";
import { useFacePickStore } from "../features/facePickStore";
import {
  EDGE_SELECTORS,
  type EdgeConvexity,
  type EdgeRuleForm,
  type EdgeSelectionForm,
  type EdgeSelectorId,
  emptyEdgeRule,
  type RuleCandidate,
  type RuleSideForm,
  selectorFromForm,
  type SelectionMode,
} from "../features/modify";

type Side = "a" | "b";

export interface EdgeSelectionSectionProps {
  /** `fillet` or `chamfer`: the test-id prefix and which builder chains. */
  prefix: "fillet" | "chamfer";
  /** The operation in the user's words: "round", "bevel". */
  verb: string;
  form: EdgeSelectionForm;
  onChange: (patch: Partial<EdgeSelectionForm>) => void;
  /** The edge picks (edge-pick store), for the preview's selector. */
  picked: readonly EdgeSignature[];
  /** The anchor for picked refs, null without a body. */
  bodyFeatureId: string | null;
  /** The features a rule side can name, in tree order. */
  candidates: readonly RuleCandidate[];
  /** The Pick edges body (count, chips, hint) the dialog already renders. */
  pickBody: ReactNode;
}

const CONVEXITY: ReadonlyArray<{ value: EdgeConvexity; label: string }> = [
  { value: "all", label: "All" },
  { value: "concave", label: "Concave" },
  { value: "convex", label: "Convex" },
];

export function EdgeSelectionSection({
  prefix,
  verb,
  form,
  onChange,
  picked,
  bodyFeatureId,
  candidates,
  pickBody,
}: EdgeSelectionSectionProps) {
  const rule = form.rule ?? emptyEdgeRule();
  const featureRule =
    form.edges === "between" || form.edges === "feature_edges";
  const ruleMode = form.mode === "rule";

  // PUBLISH THE PREVIEW: the selector the dialog would submit, or nothing.
  const selector = useMemo(
    () => selectorFromForm(form, picked, bodyFeatureId),
    [form, picked, bodyFeatureId],
  );
  const setRequest = useEdgePreviewStore((s) => s.setRequest);
  useEffect(() => {
    setRequest(
      selector === null
        ? null
        : { edges: selector, chamfer: prefix === "chamfer" },
    );
  }, [selector, prefix, setRequest]);
  useEffect(() => () => setRequest(null), [setRequest]);

  // FACE PICKS FOR A RULE SIDE, through the Shell dialog's face-pick store.
  const [armed, setArmed] = useState<Side | null>(null);
  const live = ruleMode && featureRule ? armed : null;
  const pickedFaces = useFacePickStore((s) => s.picked);
  useEffect(() => {
    if (live === null) return;
    const store = useFacePickStore.getState();
    const faces = (live === "a" ? rule.a : rule.b).faces;
    if (!store.active) store.open(faces);
    else useFacePickStore.setState({ picked: [...faces] });
    // Seed once per arming; the store is the truth while armed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);
  useEffect(() => {
    if (live === null) return;
    const side = live === "a" ? rule.a : rule.b;
    if (sameFaces(side.faces, pickedFaces)) return;
    onChange({
      rule: { ...rule, [live]: { ...side, faces: [...pickedFaces] } },
    });
  }, [live, pickedFaces, rule, onChange]);
  useEffect(() => {
    if (live === null) useFacePickStore.getState().close();
  }, [live]);
  useEffect(() => () => useFacePickStore.getState().close(), []);

  const setPicking = useEdgePickStore((s) => s.setPicking);
  const changeMode = (next: SelectionMode) => {
    onChange({ mode: next });
    setPicking(next === "pick");
  };
  const setRule = (next: EdgeRuleForm) => onChange({ rule: next });
  const setSide = (side: Side, next: RuleSideForm) =>
    setRule({ ...rule, [side]: next });

  return (
    <>
      <SegmentedControl<SelectionMode>
        label="Selection"
        value={form.mode}
        onChange={changeMode}
        options={[
          {
            value: "pick",
            label: "Pick edges",
            "data-testid": `${prefix}-mode-pick`,
          },
          {
            value: "rule",
            label: "By rule",
            "data-testid": `${prefix}-mode-rule`,
          },
        ]}
      />
      {ruleMode ? (
        <div className="flex flex-col gap-2">
          <SelectField
            label="Edges"
            data-testid={`${prefix}-edges`}
            value={form.edges}
            options={EDGE_SELECTORS.map((o) => ({
              value: o.id,
              label: o.label,
            }))}
            onChange={(e) =>
              onChange({ edges: e.target.value as EdgeSelectorId })
            }
          />
          {featureRule ? (
            <>
              <RuleSide
                prefix={prefix}
                side="a"
                title={form.edges === "between" ? "Between" : "Of"}
                value={rule.a}
                candidates={candidates}
                armed={live === "a"}
                onArm={(on) => setArmed(on ? "a" : null)}
                onChange={(next) => setSide("a", next)}
              />
              {form.edges === "between" ? (
                <RuleSide
                  prefix={prefix}
                  side="b"
                  title="And"
                  value={rule.b}
                  candidates={candidates}
                  armed={live === "b"}
                  onArm={(on) => setArmed(on ? "b" : null)}
                  onChange={(next) => setSide("b", next)}
                />
              ) : null}
              <SegmentedControl<EdgeConvexity>
                label="Corners"
                value={rule.convexity}
                onChange={(convexity) => setRule({ ...rule, convexity })}
                options={CONVEXITY.map((o) => ({
                  ...o,
                  "data-testid": `${prefix}-rule-convexity-${o.value}`,
                }))}
              />
            </>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {pickBody}
          <Checkbox
            label="Tangent chain"
            description="Take the edges each pick runs into without a kink."
            data-testid={`${prefix}-tangent-chain`}
            checked={form.tangentChain ?? true}
            onChange={(tangentChain) => onChange({ tangentChain })}
          />
        </div>
      )}
      <PreviewLine prefix={prefix} verb={verb} />
    </>
  );
}

function sameFaces(
  a: readonly PlanarFaceSignature[],
  b: readonly PlanarFaceSignature[],
): boolean {
  return (
    a.length === b.length &&
    a.every((face, i) => {
      const other = b[i];
      return (
        other !== undefined &&
        faceSignatureKey(face) === faceSignatureKey(other)
      );
    })
  );
}

function RuleSide({
  prefix,
  side,
  title,
  value,
  candidates,
  armed,
  onArm,
  onChange,
}: {
  prefix: string;
  side: Side;
  title: string;
  value: RuleSideForm;
  candidates: readonly RuleCandidate[];
  armed: boolean;
  onArm: (on: boolean) => void;
  onChange: (next: RuleSideForm) => void;
}) {
  const testId = `${prefix}-rule-${side}`;
  const chips = value.faces.map((face, i) => ({
    key: faceSignatureKey(face),
    label: `Face ${i + 1}`,
  }));
  return (
    <fieldset
      data-testid={testId}
      className="flex min-w-0 flex-col gap-1 border-t border-hairline pt-1.5"
    >
      <legend className="font-display text-2xs uppercase tracking-[0.14em] text-gauge">
        {title}
      </legend>
      {candidates.length === 0 ? (
        <p className="font-body text-xs text-gauge">
          No feature before this one makes faces.
        </p>
      ) : (
        <ul
          aria-label={`${title}: features`}
          className="flex max-h-[8rem] min-w-0 flex-col overflow-y-auto"
        >
          {candidates.map((candidate) => (
            <li key={candidate.id}>
              <Checkbox
                label={candidate.name}
                data-testid={`${testId}-feature-${candidate.name}`}
                checked={value.features.includes(candidate.id)}
                onChange={(on) =>
                  onChange({
                    ...value,
                    features: candidates
                      .map((c) => c.id)
                      .filter((id) =>
                        id === candidate.id ? on : value.features.includes(id),
                      ),
                  })
                }
              />
            </li>
          ))}
        </ul>
      )}
      <PickChips
        label={`${title}: faces`}
        chips={chips}
        data-testid={`${testId}-faces`}
        onRemove={(key) => {
          const faces = value.faces.filter((f) => faceSignatureKey(f) !== key);
          if (armed) useFacePickStore.setState({ picked: faces });
          onChange({ ...value, faces });
        }}
      />
      <Checkbox
        label="Pick faces on the model"
        description="A face stands for its whole plane, so a floor split by ribs is one floor."
        data-testid={`${testId}-pick-faces`}
        checked={armed}
        onChange={onArm}
      />
    </fieldset>
  );
}

function PreviewLine({ prefix, verb }: { prefix: string; verb: string }) {
  const result = useEdgePreviewStore((s) => s.result);
  const error = useEdgePreviewStore((s) => s.error);
  const request = useEdgePreviewStore((s) => s.request);
  if (request === null) return null;
  const problem = error ?? result?.error ?? result?.warning?.message ?? null;
  if (problem !== null) {
    return (
      <p
        role="status"
        data-testid={`${prefix}-preview-warning`}
        className="font-body text-xs text-flag"
      >
        {problem}
      </p>
    );
  }
  return (
    <p
      aria-live="polite"
      data-testid={`${prefix}-preview-count`}
      className="font-data text-xs text-mist"
    >
      {result === null
        ? "Finding edges…"
        : `Will ${verb} ${previewCountLine(result)}`}
    </p>
  );
}
