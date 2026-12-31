/**
 * What the part, and each of its bodies, is made of, and the way to change it:
 * every row opens the material picker on the thing it names
 * (docs/design/materials.md §6). A panel that will not claim a mass owes the
 * user the way to get one.
 *
 * Densities are never typed here: the library comes from
 * `GET /api/v1/materials`.
 */
import { cx, PanelSection } from "@loft/design";

import type { MaterialAssignment } from "../api/materials";
import type { DensityUnit, UserMaterial } from "../api/ownMaterials";
import {
  type BodyMaterialRow,
  isUnassigned,
  type MassState,
  materialName,
  noOverrideLabel,
  soleMaterial,
  unassignedNotice,
} from "../features/materials";
import {
  densityIn,
  densitySymbol,
  densityUnitFor,
  type KnownMaterial,
  typedDensity,
} from "../features/ownMaterials";
import { useReadoutUnits } from "../units/documentUnit";
import { materialLook } from "../viewport/looks/lookTypes";
import { CARD_NOTE, MaterialButton } from "./inspector/pieces";
import { LookSwatch } from "./LookSwatch";
import { MaterialUpdates } from "./MaterialUpdates";

export interface MaterialControls {
  /** The served library, in display order; empty while it loads or fails. */
  library: readonly KnownMaterial[];
  /** Why the library is unavailable, in the server's own words. */
  libraryError: string | null;
  /** The part's assignment; a stored NULL reads as empty. */
  assignment: MaterialAssignment;
  /** One row per body, with the material the server resolved for it. */
  rows: readonly BodyMaterialRow[];
  /** Why the last change was not saved. */
  error: string | null;
  /** The user's own materials, as they are now. */
  mine: readonly UserMaterial[];
  busy: boolean;
  /** Store a change; one step to undo. */
  assign: (
    change: (now: MaterialAssignment) => MaterialAssignment,
  ) => Promise<boolean>;
  /** Open the picker on one body, or on the whole part. */
  onOpenPicker: (bodyId: string | null) => void;
}

const NO_MATERIAL = "No material";

/** "2,700 kg/m³", or null when the library does not say. One of the user's own
 * reads as it was typed. */
export function densityOf(
  library: readonly KnownMaterial[],
  key: string | null,
  unit: DensityUnit,
): string | null {
  const material = library.find((one) => one.key === key);
  if (material === undefined) return null;
  return material.copy === undefined
    ? `${densityIn(material.density_kg_m3, unit)} ${densitySymbol(unit)}`
    : typedDensity(material.copy);
}

/** The whole part's material, and why there is no mass when there is none. */
export function PartMaterial({
  library,
  libraryError,
  assignment,
  rows,
  error,
  state,
  mine,
  busy,
  assign,
  onOpenPicker,
}: MaterialControls & { state: MassState }) {
  const { unit } = useReadoutUnits();
  const several = rows.length > 1;
  const sole = soleMaterial(assignment, rows);
  const kinds = [
    ...new Set(rows.flatMap(({ material }) => (material ? [material] : []))),
  ];
  const mixed = sole === null && kinds.length > 1;
  const stored = assignment.default_material ?? null;
  // Several bodies, none of them known yet: the part's own is all there is.
  const shown = sole ?? kinds[0] ?? stored;
  const notice = unassignedNotice(rows);
  const source = library.find((one) => one.key === sole)?.copy?.source_text;
  return (
    <>
      <MaterialButton
        label="Material"
        look={materialLook(shown, assignment.custom).look}
        name={
          mixed
            ? `${kinds.length} materials`
            : (materialName(library, shown) ?? NO_MATERIAL)
        }
        note={
          mixed
            ? kinds.map((key) => materialName(library, key)).join(", ")
            : densityOf(library, sole, densityUnitFor(unit))
        }
        noteTestId={mixed ? "material-names" : "material-density"}
        value={several ? stored : shown}
        onClick={() => onOpenPicker(null)}
        data-testid="material-pick"
      />
      {source ? (
        <p
          className={cx(CARD_NOTE, "break-words")}
          data-testid="material-source"
        >
          Source: {source}
        </p>
      ) : null}
      <MaterialUpdates
        assignment={assignment}
        mine={mine}
        busy={busy}
        assign={assign}
      />
      {/* Absence, said out loud and never as `0 g`. When some bodies have a
          material, the one that does not is named. */}
      {state.kind === "partial" && notice !== null ? (
        <p className={CARD_NOTE} data-testid="material-unassigned">
          {notice}
        </p>
      ) : state.kind === "unassigned" && isUnassigned(assignment) ? (
        <p className={CARD_NOTE} data-testid="material-hint">
          Choose a material to get a mass.
        </p>
      ) : null}
      {libraryError !== null ? (
        <p
          role="alert"
          className={cx(CARD_NOTE, "text-flag")}
          data-testid="material-library-error"
        >
          {libraryError}
        </p>
      ) : null}
      {error !== null ? (
        <p
          role="alert"
          className={cx(CARD_NOTE, "text-flag")}
          data-testid="material-error"
        >
          {error}
        </p>
      ) : null}
    </>
  );
}

/** Each body of a part that has several: its name, its material, its mass. */
export function BodyMaterials({
  library,
  assignment,
  rows,
  formatBodyMass,
  onOpenPicker,
}: Pick<
  MaterialControls,
  "library" | "assignment" | "rows" | "onOpenPicker"
> & { formatBodyMass: (grams: number) => string }) {
  if (rows.length < 2) return null;
  return (
    <PanelSection eyebrow="Bodies" data-testid="material-bodies">
      {rows.map((row) => {
        const name = materialName(library, row.material) ?? NO_MATERIAL;
        const member =
          noOverrideLabel(row, assignment.default_material ?? null) ===
          "From member";
        return (
          <button
            key={row.baseFeatureId}
            type="button"
            aria-label={`Material of ${row.name}: ${name}. Change`}
            aria-haspopup="dialog"
            data-testid={`material-body-pick-${row.ordinal}`}
            data-value={row.override ?? ""}
            onClick={() => onOpenPicker(row.baseFeatureId)}
            className="flex w-full items-center gap-2 px-3 py-1 text-left outline-none transition-colors duration-fast hover:bg-carbide focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass"
          >
            <LookSwatch
              look={materialLook(row.material, assignment.custom).look}
              size="row"
            />
            <span className="min-w-0 grow">
              <span className="block break-words font-body text-xs text-mist">
                {row.name}
              </span>
              <span className="block break-words font-body text-xs text-gauge">
                {member ? `${name} · From member` : name}
              </span>
            </span>
            <span
              className="shrink-0 font-data text-xs tabular-nums text-mist"
              data-testid={`material-body-mass-${row.ordinal}`}
            >
              {row.massG !== null ? formatBodyMass(row.massG) : "—"}
            </span>
          </button>
        );
      })}
    </PanelSection>
  );
}
