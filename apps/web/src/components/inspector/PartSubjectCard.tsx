/**
 * The selected body, feature or face, at the top of the part's right panel:
 * what it is, what it is made of, where it came from, and what is done with
 * it most. The rest of what can be done is in its right-click menu.
 */
import {
  readoutUnit,
  areaUnitLabel,
  Button,
  formatMass,
  PanelRow,
  RenameIcon,
  SegmentedControl,
  VerbGlyph,
} from "@loft/design";

import type { FeatureResponse, OverlayFace } from "../../api/parts";
import type { PluginManifest } from "../../api/plugins";
import { appearanceLabel } from "../../features/appearances";
import { bodyPickLabel } from "../../features/bodies";
import {
  faceAppearanceOf,
  winningEntries,
} from "../../features/faceAppearances";
import {
  type BodyMaterialRow,
  materialName,
  noOverrideLabel,
  soleMaterial,
} from "../../features/materials";
import { type PartBuild, waitingReason } from "../../features/partBuild";
import { usePartBrowserStore } from "../../features/partBrowserStore";
import { featureLinks, type PartSubject } from "../../features/partSubject";
import { exactLengths, formatArea, formatLength } from "../../lib/format";
import { isCustomRow } from "../../features/customFeature";
import {
  BODY_AFFECTING_FEATURE_TYPES,
  isPickableFace,
} from "../../features/face";
import type { MadeFaces } from "../../routes/part/usePickOverlays";
import type { Appearances } from "../../routes/part/useAppearances";
import type { DensityUnit } from "../../api/ownMaterials";
import { densityUnitFor } from "../../features/ownMaterials";
import { useReadoutUnits } from "../../units/documentUnit";
import type { VisibilityMode } from "../../viewport/instanceVisibility";
import { materialLook, storedLook } from "../../viewport/looks/lookTypes";
import { bodyKey, bodyMode, usePartViewStore } from "../../viewport/partView";
import { densityOf, type MaterialControls } from "../MaterialSection";
import { kindOf, MESH_NOT_SPLIT } from "../partBrowser/rows";
import {
  CARD_ACTIONS,
  CARD_NOTE,
  LinkRow,
  MaterialButton,
  PanelHead,
} from "./pieces";
import { SHOW_AS } from "./showAs";

/** More of these than this, and they are listed in the browser instead. */
const LINKS_SHOWN = 4;

export interface PartSubjectCardProps {
  subject: Exclude<PartSubject, { is: "part" }>;
  /** The feature that made the selected face. */
  madeBy: FeatureResponse | undefined;
  /** Whether the selected feature made any face that is left. */
  madeFaces: MadeFaces;
  features: readonly FeatureResponse[];
  plugins: readonly PluginManifest[] | undefined;
  build: PartBuild;
  material: MaterialControls;
  faces: Pick<Appearances["faces"], "stored" | "entries">;
  /** The part's only body is selected: its numbers follow this card. */
  isWhole: boolean;
  onSelect: (feature: FeatureResponse) => void;
  onEdit: (feature: FeatureResponse) => void;
  onClear: () => void;
  onFaceLook: (faces: readonly number[]) => void;
  onSketch: (face: OverlayFace) => void;
  onHole: () => void;
}

export function PartSubjectCard(props: PartSubjectCardProps) {
  const { subject } = props;
  if (subject.is === "body") return <BodyCard {...props} subject={subject} />;
  if (subject.is === "faces") return <FaceCard {...props} subject={subject} />;
  return <FeatureCard {...props} subject={subject} />;
}

type CardOf<K extends PartSubject["is"]> = Omit<
  PartSubjectCardProps,
  "subject"
> & { subject: Extract<PartSubject, { is: K }> };

function MadeBy({
  feature,
  onSelect,
}: {
  feature: FeatureResponse | undefined;
  onSelect: (feature: FeatureResponse) => void;
}) {
  if (feature === undefined) return null;
  return (
    <LinkRow
      label="Made by"
      links={[
        {
          key: feature.id,
          text: feature.name,
          onClick: () => onSelect(feature),
          "data-testid": "made-by",
        },
      ]}
    />
  );
}

function BodyCard({
  subject: { body, madeBy },
  material,
  isWhole,
  onSelect,
  onClear,
}: CardOf<"body">) {
  const { unit, massUnit, places } = useReadoutUnits();
  const key = bodyKey(body.baseFeatureId);
  const mode = usePartViewStore((state) =>
    bodyMode(state.view, key, state.sketchOpen),
  );
  const split = usePartViewStore((state) => state.partitioned);
  const row = material.rows.find(
    (one) => one.baseFeatureId === body.baseFeatureId,
  );
  return (
    <div data-testid="selected-body" className="pb-2">
      <PanelHead kind="Body" name={bodyPickLabel(body)} onClear={onClear} />
      {isWhole || row === undefined ? null : (
        <>
          <MaterialButton
            label="Material"
            look={materialLook(row.material, material.assignment.custom).look}
            name={materialName(material.library, row.material) ?? "No material"}
            note={bodyMaterialNote(row, material, densityUnitFor(unit))}
            value={row.material}
            onClick={() => material.onOpenPicker(body.baseFeatureId)}
            data-testid="selected-material"
          />
          <PanelRow label="Mass" data-testid="selected-mass">
            {row.massG === null
              ? "—"
              : formatMass(row.massG, unit, {
                  massUnit,
                  decimalPlaces: places,
                })}
          </PanelRow>
        </>
      )}
      <MadeBy feature={madeBy} onSelect={onSelect} />
      <SegmentedControl<VisibilityMode>
        label="Show as"
        value={mode}
        options={SHOW_AS}
        disabled={!split}
        onChange={(next) => usePartViewStore.getState().setMode(key, next)}
        className="px-3 pt-1"
      />
      {split ? null : <p className={CARD_NOTE}>{MESH_NOT_SPLIT}</p>}
    </div>
  );
}

/** Its density, and whether the material is the part's or its member's. */
function bodyMaterialNote(
  row: BodyMaterialRow,
  { library, assignment }: MaterialControls,
  unit: DensityUnit,
): string | null {
  const density = densityOf(library, row.material, unit);
  if (row.override !== null) return density;
  const from = noOverrideLabel(row, assignment.default_material ?? null);
  return (
    [density, from === "Default" ? "Same as the part" : null]
      .concat(from === "From member" ? "From member" : null)
      .filter(Boolean)
      .join(" · ") || null
  );
}

/** Why selecting a feature lights nothing on the model. */
const NO_FACES: Partial<Record<MadeFaces, string>> = {
  none: "No face it made is left on the part.",
  untold: "This part has too many faces to show which ones it made.",
};

function FeatureCard({
  subject: { feature },
  features,
  madeFaces,
  plugins,
  build,
  onSelect,
  onEdit,
  onClear,
}: CardOf<"feature">) {
  const { uses, usedBy } = featureLinks(feature, features);
  const waiting = build.waiting.find((one) => one.id === feature.id);
  const state = build.failures.some((one) => one.id === feature.id)
    ? "Failed"
    : waiting !== undefined
      ? waitingReason(waiting)
      : build.rolledBack.some((one) => one.id === feature.id)
        ? "Rolled back"
        : feature.feature.suppressed === true
          ? "Suppressed"
          : null;
  const note =
    BODY_AFFECTING_FEATURE_TYPES.has(feature.feature.type) ||
    isCustomRow(feature)
      ? NO_FACES[madeFaces]
      : undefined;
  const link = (one: FeatureResponse, testId: string) => ({
    key: one.id,
    text: one.name,
    onClick: () => onSelect(one),
    "data-testid": testId,
  });
  return (
    <div data-testid="selected-feature">
      <PanelHead
        kind={kindOf(feature, plugins)}
        name={feature.name}
        onClear={onClear}
      />
      {state === null ? null : (
        <p
          className={state === "Failed" ? `${CARD_NOTE} text-flag` : CARD_NOTE}
          data-testid="selected-state"
        >
          {state}
        </p>
      )}
      {note === undefined || state !== null ? null : (
        <p className={CARD_NOTE} data-testid="selected-no-faces">
          {note}
        </p>
      )}
      <PanelRow label="Step" data-testid="selected-step">
        {`${features.indexOf(feature) + 1} of ${features.length}`}
      </PanelRow>
      <LinkRow label="Uses" links={uses.map((one) => link(one, "uses"))} />
      <LinkRow
        label="Used by"
        links={
          usedBy.length <= LINKS_SHOWN
            ? usedBy.map((one) => link(one, "used-by"))
            : [
                {
                  key: "all",
                  text: `${usedBy.length} features`,
                  onClick: () =>
                    usePartBrowserStore.getState().showUsersOf(feature.id),
                  "data-testid": "used-by-all",
                },
              ]
        }
      />
      <div className={CARD_ACTIONS}>
        <Button
          onClick={() => onEdit(feature)}
          title="Edit (Enter)"
          data-testid="selected-edit"
        >
          <RenameIcon size={14} />
          Edit
        </Button>
      </div>
    </div>
  );
}

function faceKind(face: OverlayFace): string {
  if (face.planar) return "Flat face";
  return face.cylinder ? "Cylindrical face" : "Curved face";
}

function FaceCard({
  subject: { faces },
  madeBy,
  material,
  faces: looks,
  onSelect,
  onClear,
  onFaceLook,
  onSketch,
  onHole,
}: CardOf<"faces">) {
  const { unit, places } = useReadoutUnits();
  const one = faces.length === 1 ? faces[0] : undefined;
  const flat = faces.filter(isPickableFace);
  const area = flat.reduce((sum, face) => sum + face.signature.area_mm2, 0);
  const radius = one?.cylinder?.radius_mm;
  // A blend is asked for by its radius, a hole or a shaft by its diameter.
  const rounded = madeBy?.feature.type === "fillet";
  const winners = winningEntries(looks.entries);
  const own = faces.map((face) =>
    faceAppearanceOf(looks.stored, winners, face.index),
  );
  const labels = new Set(
    own.map((look) => (look === null ? null : appearanceLabel(look))),
  );
  const [label] = labels.size === 1 ? labels : ["Several looks"];
  const made = soleMaterial(material.assignment, material.rows);
  return (
    <div data-testid="selected-face">
      <PanelHead
        kind={one ? "Face" : "Faces"}
        name={one ? faceKind(one) : `${faces.length} flat faces`}
        onClear={onClear}
      />
      <MaterialButton
        label={one ? "Appearance of this face" : "Appearance of these faces"}
        look={
          own[0]
            ? storedLook(own[0]).look
            : materialLook(made, material.assignment.custom).look
        }
        name={label ?? "Same as the body"}
        note={label === null ? materialName(material.library, made) : null}
        onClick={() => onFaceLook(faces.map((face) => face.index))}
        data-testid="selected-look"
      />
      {radius === undefined ? null : (
        <PanelRow
          label={rounded ? "Radius" : "Diameter"}
          unit={readoutUnit(unit, places)}
          title={exactLengths([rounded ? radius : 2 * radius], unit, places)}
          data-testid="selected-size"
        >
          {formatLength(rounded ? radius : 2 * radius, unit, places)}
        </PanelRow>
      )}
      {/* Geometry gives the area of flat faces only. */}
      {flat.length < faces.length ? null : (
        <PanelRow
          label={one ? "Area" : "Total area"}
          unit={areaUnitLabel(unit)}
          data-testid="selected-area"
        >
          {formatArea(area, unit, places)}
        </PanelRow>
      )}
      <MadeBy feature={madeBy} onSelect={onSelect} />
      {one === undefined || flat.length === 0 ? null : (
        <div className={CARD_ACTIONS}>
          <Button onClick={() => onSketch(one)} data-testid="selected-sketch">
            <VerbGlyph verb="sketch" size={14} />
            Sketch here
          </Button>
          <Button onClick={onHole} data-testid="selected-hole">
            <VerbGlyph verb="hole" size={14} />
            Hole
          </Button>
        </div>
      )}
    </div>
  );
}
