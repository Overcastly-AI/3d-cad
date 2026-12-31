/**
 * The MATERIAL PICKER: find what a body is made of by eye and by name, in one
 * small panel that floats over the tree so the model and its mass stay in view.
 *
 * Material and appearance are separate, as in Fusion. A material sets the mass,
 * and the look of every body without an appearance of its own; an appearance is
 * only a look, on bodies or on faces. Pointing at a swatch tries it on the model
 * (`features/lookPreview`); nothing is stored until it is clicked.
 */
import { cx, SegmentedControl } from "@loft/design";
import { finishLooks, isLookKey, looks as library } from "@loft/design/looks";
import { appearance as palette } from "@loft/design/tokens";
import { type PointerEvent, useEffect, useRef, useState } from "react";

import type { MaterialKey } from "../api/materials";
import type { CustomMaterial } from "../api/ownMaterials";
import {
  type AppearanceChoice,
  type GrainTurn,
  appearanceLabel,
  appearanceOf,
  customChoice,
  lookChoice,
  sameChoice,
} from "../features/appearances";
import { faceAppearanceOf, winningEntries } from "../features/faceAppearances";
import { type LookPreview, useLookPreview } from "../features/lookPreview";
import {
  assignTo,
  fromMember,
  groupItems,
  hasGrain,
  keptOwn,
  listedMaterials,
  LOOK_ITEMS,
  materialItems,
  materialsInUse,
  materialsUnder,
  type PickKind,
  type PickTargets,
} from "../features/materialPick";
import { CONSTRUCTION_ADDON, isAddonOn } from "../features/addons";
import {
  customKey,
  densitySymbol,
  densityUnitFor,
  duplicateOf,
  fieldsOf,
  type KnownMaterial,
  NEW_LOOK,
  ownItems,
} from "../features/ownMaterials";
import { useReadoutUnits } from "../units/documentUnit";
import { useGlobalKeys } from "../lib/modalGate";
import type { Appearances } from "../routes/part/useAppearances";
import type {
  MaterialChange,
  MaterialControls as Controls,
} from "../routes/part/useMaterialControls";
import { useAddons } from "../settings/useAddons";
import { usePartLookStore } from "../viewport/looks/lookStore";
import { materialLook } from "../viewport/looks/lookTypes";
import { drawSwatches } from "../viewport/looks/swatches";
import { AppearanceColors } from "./AppearanceColors";
import { AppearanceFaceTarget, FaceColourNotes } from "./AppearanceFaces";
import { LookGrid } from "./LookGrid";
import { MaterialForm } from "./MaterialForm";
import { type PickerBody, PickerTargets } from "./PickerTargets";
import { RightClickMenu } from "./RightClickMenu";
import { useOwnMaterialEdits } from "./useOwnMaterialEdits";

const TEXT = "font-body text-xs text-gauge";
const LINK =
  "inline-flex min-h-target-dense shrink-0 items-center rounded-sm px-1 font-body text-xs text-mist underline outline-none hover:text-brass focus-visible:text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50";

const same = (a: AppearanceChoice | null, b: AppearanceChoice | null) =>
  a === null || b === null ? a === b : sameChoice(a, b);

/** Dragging the panel by its title, kept inside the viewport. */
function useDrag() {
  const panel = useRef<HTMLElement | null>(null);
  const from = useRef<{ x: number; y: number } | null>(null);
  const [seat, setSeat] = useState<{ left: number; top: number } | null>(null);
  return {
    panel,
    seat,
    handle: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        const at = panel.current;
        if (at === null || (event.target as Element).closest("button")) return;
        from.current = {
          x: event.clientX - at.offsetLeft,
          y: event.clientY - at.offsetTop,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const at = panel.current;
        const frame = at?.offsetParent;
        if (from.current === null || at === null || frame == null) return;
        const inside = (value: number, room: number) =>
          Math.max(0, Math.min(value, room));
        setSeat({
          left: inside(
            event.clientX - from.current.x,
            frame.clientWidth - at.offsetWidth,
          ),
          top: inside(
            event.clientY - from.current.y,
            frame.clientHeight - at.offsetHeight,
          ),
        });
      },
      onPointerUp: () => {
        from.current = null;
      },
      onPointerCancel: () => {
        from.current = null;
      },
    },
  };
}

export interface MaterialPickerProps {
  bodies: readonly PickerBody[];
  appearances: Appearances;
  material: Controls["materialControls"];
}

export function MaterialPicker({
  bodies,
  appearances,
  material,
}: MaterialPickerProps) {
  const { faces, kind, tryOn, hold, close } = appearances;
  const putBack = () => useLookPreview.getState().putBack();
  useEffect(drawSwatches, []);
  useEffect(() => () => void useLookPreview.getState().putBack(), []);
  const { panel, seat, handle } = useDrag();
  const edits = useOwnMaterialEdits();
  const densityUnit = densityUnitFor(useReadoutUnits().unit);
  const [menu, setMenu] = useState<{
    material: KnownMaterial;
    at: { x: number; y: number };
  } | null>(null);

  const onFaces = kind === "appearance" && faces.scope === "faces";
  // A body can go (an undo) while it is a target. One body is the whole part.
  const targets =
    bodies.length < 2
      ? null
      : (appearances.targets?.filter((id) =>
          bodies.some((body) => body.id === id),
        ) ?? null);
  const ids = targets ?? bodies.map((body) => body.id);
  const busy = appearances.busy || material.busy;

  // Escape takes back one step: the look being tried, the picked faces, the
  // panel.
  const back = () => {
    if (putBack()) return;
    if (edits.form !== null) edits.close();
    else if (onFaces && faces.picked.length > 0) faces.clearPicked();
    else close();
  };
  useGlobalKeys("material-picker", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    back();
  });

  const rows = material.rows.filter((row) => ids.includes(row.baseFeatureId));
  const made = new Set(rows.map((row) => row.material));
  const partMaterial = material.assignment.default_material ?? null;
  const materialNow =
    targets === null
      ? partMaterial
      : made.size === 1
        ? ([...made][0] ?? null)
        : null;
  // One the part had when the panel opened, or since, stays listed: a click on
  // another must not take away the way back.
  const { addons } = useAddons();
  const [had, setHad] = useState<ReadonlyMap<MaterialKey, KnownMaterial>>(
    new Map(),
  );
  const now = materialsInUse(material.rows, material.assignment);
  const fresh = material.library.filter(
    (one) =>
      now.includes(one.key) &&
      (!had.has(one.key) ||
        JSON.stringify(had.get(one.key)) !== JSON.stringify(one)),
  );
  if (fresh.length > 0) {
    setHad(new Map([...had, ...fresh.map((one) => [one.key, one] as const)]));
  }
  const listed = [
    ...ownItems(material.mine, had, now),
    ...listedMaterials(
      material.library.filter((one) => one.copy === undefined),
      isAddonOn(addons, CONSTRUCTION_ADDON),
      had,
    ),
  ];
  const chosen = listed.find((one) => one.key === materialNow);
  /** The user's own that *one* is or was copied from. */
  const mineOf = (one: KnownMaterial | undefined) =>
    material.mine.find((own) => customKey(own.id) === one?.key);
  /** A building product asked for by name while they are not listed. */
  const behindAddon = (query: string) =>
    groupItems(materialItems(material.library), query).length === 0
      ? null
      : "A building material. Turn on Construction in Settings, Add-ons, to use it.";
  /** A body as the target list above names it. */
  const nameOf = (row: { baseFeatureId: string } | undefined) =>
    bodies.find((body) => body.id === row?.baseFeatureId)?.label;
  const kept = targets === null ? keptOwn(rows, material.assignment) : [];
  const changeTo =
    (
      key: MaterialKey | null,
      on: PickTargets = targets,
      copy: CustomMaterial | undefined = listed.find((one) => one.key === key)
        ?.copy,
    ): MaterialChange =>
    (now) =>
      assignTo(now, on, key, copy);
  const materialPreview = (change: MaterialChange): LookPreview => {
    const next = change(material.assignment);
    return {
      kind: "material",
      bodies: materialsUnder(material.rows, material.assignment, next),
      copies: next.custom ?? [],
    };
  };
  const assign = (change: MaterialChange) => {
    void hold(materialPreview(change), material.assign(change));
  };

  const lookOfMaterial = (one: KnownMaterial) =>
    materialLook(one.key, one.copy === undefined ? [] : [one.copy]).look;
  const makeNew = () => {
    putBack();
    edits.open({
      editing: null,
      start: {
        name: "",
        density_text: "",
        density_unit: densityUnit,
        look: chosen === undefined ? NEW_LOOK : lookOfMaterial(chosen),
        source_text: "",
      },
    });
  };
  const duplicate = (one: KnownMaterial) => {
    putBack();
    edits.open({
      editing: null,
      start: duplicateOf(
        one,
        lookOfMaterial(one),
        material.mine.map((own) => own.name),
      ),
    });
  };
  const edit = (one: KnownMaterial) => {
    const own = mineOf(one);
    putBack();
    if (own !== undefined) edits.open({ editing: own, start: fieldsOf(own) });
  };
  const menuItems = (one: KnownMaterial) => {
    const own = mineOf(one);
    return [
      {
        key: "apply",
        label: "Use this material",
        disabled: busy || ids.length === 0,
        ...(ids.length === 0 ? { disabledReason: "Pick a body first." } : {}),
        onSelect: () => assign(changeTo(one.key)),
      },
      {
        key: "duplicate",
        label: "Duplicate to edit",
        onSelect: () => duplicate(one),
      },
      ...(own !== undefined
        ? [
            { key: "edit", label: "Edit", onSelect: () => edit(one) },
            {
              key: "delete",
              label: "Delete",
              danger: true,
              onSelect: () => void edits.remove(own),
            },
          ]
        : one.copy !== undefined
          ? [
              {
                key: "keep",
                label: "Save to my materials",
                onSelect: () => void edits.keep(one.copy as CustomMaterial),
              },
            ]
          : []),
    ];
  };

  // What the targets show now: the picked faces' own looks, or the bodies'.
  const winners = winningEntries(faces.entries);
  const shown = onFaces
    ? faces.picked.map((face) => faceAppearanceOf(faces.stored, winners, face))
    : ids.map((id) => appearanceOf(appearances.appearances, id));
  const current = shown[0] ?? null;
  const uniform = shown.length > 0 && shown.every((one) => same(one, current));
  const lookNow =
    !uniform || current === null
      ? null
      : isLookKey(current.look)
        ? current.look
        : current.finish === "custom"
          ? null
          : finishLooks[current.finish];
  const unavailable = shown.length === 0 || (onFaces && !faces.ready);
  const lookPreview = (
    choice: AppearanceChoice | null,
    on: readonly string[] = ids,
  ): LookPreview =>
    onFaces
      ? { kind: "faces", mesh: appearances.mesh, faces: faces.picked, choice }
      : { kind: "bodies", bodyIds: on, choice };
  const dress = (
    choice: AppearanceChoice | null,
    on: readonly string[] = ids,
  ) => {
    if (unavailable || busy) return;
    void hold(
      lookPreview(choice, on),
      onFaces ? faces.apply(choice) : appearances.apply(on, choice),
    );
  };
  const tryLook = (choice: AppearanceChoice) => {
    if (!unavailable) tryOn(lookPreview(choice));
  };
  // A coating or a plastic comes in any color; a color alone replaces a metal.
  const recolored = (color: string): AppearanceChoice | null => {
    const choice = customChoice(color);
    return choice !== null &&
      lookNow !== null &&
      library[lookNow].any_color === true
      ? { ...choice, look: lookNow }
      : choice;
  };

  // The grain is turned on what is drawn, which may be the material's own look.
  const grained = usePartLookStore((state) => state.bodies).filter(
    (body) => ids.includes(body.id) && hasGrain(body.look),
  );
  const turned = grained.length > 0 && grained.every((one) => one.look.turned);
  const turnGrain = () => {
    const bodyIds = grained.map((one) => one.id);
    const choice: GrainTurn = { grain: turned ? "along" : "across" };
    void hold(
      { kind: "bodies", bodyIds, choice },
      appearances.apply(bodyIds, choice),
    );
  };

  const dressed = rows.filter(
    (row) => appearanceOf(appearances.appearances, row.baseFeatureId) !== null,
  );
  const members =
    targets === null &&
    material.rows.some((row) => fromMember(row, material.assignment));
  const error =
    kind === "material"
      ? (material.error ?? edits.error ?? material.mineError)
      : appearances.error;

  return (
    <section
      ref={panel}
      aria-label="Material and appearance"
      aria-busy={busy || undefined}
      data-testid="appearance-panel"
      className={cx(
        "absolute z-panel flex w-inspector max-w-[calc(100%-1.5rem)] flex-col border border-hairline bg-anvil shadow-float",
        seat === null && "left-2 top-2",
      )}
      style={{
        ...(seat ?? {}),
        height: "min(660px, calc(100% - 24px))",
      }}
    >
      <header
        {...handle}
        className="flex min-h-target shrink-0 cursor-move touch-none select-none items-center gap-2 border-b border-hairline pl-3 pr-1"
      >
        <h2 className="grow font-body text-sm text-mist">
          {edits.form !== null
            ? edits.form.editing === null
              ? "New material"
              : "Edit material"
            : kind === "material"
              ? "Material"
              : "Appearance"}
        </h2>
        <button
          type="button"
          onClick={close}
          aria-label="Close appearance"
          data-testid="appearance-close"
          className={cx(LINK, "no-underline")}
        >
          Close
        </button>
      </header>

      {edits.form !== null ? (
        <MaterialForm
          start={edits.form.start}
          editing={edits.form.editing !== null}
          onCancel={back}
          onTryLook={(look) =>
            tryOn({ kind: "bodies", bodyIds: ids, choice: lookChoice(look) })
          }
          onPutBack={putBack}
          onSave={(fields) =>
            edits.save(fields, (made) => {
              putBack();
              if (ids.length > 0) {
                assign(changeTo(customKey(made.id), targets, made));
              }
            })
          }
        />
      ) : (
        <>
          <div className="flex shrink-0 flex-col gap-1.5 border-b border-hairline px-3 py-2">
            <SegmentedControl<PickKind>
              label="What to change"
              hideLabel
              value={kind}
              options={[
                {
                  value: "material",
                  label: "Material",
                  "aria-label": "Material: sets the mass and the look",
                  "data-testid": "picker-kind-material",
                },
                {
                  value: "appearance",
                  label: "Appearance only",
                  "aria-label": "Appearance only: the mass stays as it is",
                  "data-testid": "picker-kind-appearance",
                },
              ]}
              onChange={(value) => {
                putBack();
                appearances.setKind(value);
              }}
            />
            <p className={TEXT} data-testid="picker-effect" role="status">
              {busy
                ? "Applying your choice…"
                : kind === "material"
                  ? `Sets the mass and the look. Densities are in ${densitySymbol(densityUnit)}.`
                  : "Changes only how it looks. The mass stays as it is."}
            </p>
            {kind === "appearance" ? (
              <div
                className="flex items-center gap-1"
                role="group"
                aria-label="What to color"
              >
                {(["bodies", "faces"] as const).map((scope) => (
                  <button
                    key={scope}
                    type="button"
                    aria-pressed={faces.scope === scope}
                    data-testid={`appearance-scope-${scope}`}
                    onClick={() => faces.setScope(scope)}
                    className={cx(
                      "min-h-target-dense rounded-sm border px-2 font-body text-xs outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass",
                      faces.scope === scope
                        ? "border-brass text-mist"
                        : "border-etch text-gauge hover:text-mist",
                    )}
                  >
                    {scope === "bodies" ? "Bodies" : "Faces"}
                  </button>
                ))}
              </div>
            ) : null}
            {onFaces ? (
              <AppearanceFaceTarget faces={faces} />
            ) : (
              <PickerTargets
                bodies={bodies}
                targets={targets}
                finding={appearances.finding}
                onTargets={(next) => {
                  putBack();
                  appearances.setTargets(next);
                }}
              />
            )}
            {kind === "material" ? (
              <div className="flex flex-wrap gap-x-2">
                <button
                  type="button"
                  data-testid="material-new"
                  onClick={makeNew}
                  className={cx(LINK, "-ml-1")}
                >
                  New material
                </button>
                {chosen === undefined ? null : (
                  <button
                    type="button"
                    data-testid="material-duplicate"
                    title={`Start a material of your own from ${chosen.name}`}
                    onClick={() => duplicate(chosen)}
                    className={LINK}
                  >
                    Duplicate to edit
                  </button>
                )}
                {chosen === undefined || mineOf(chosen) === undefined ? null : (
                  <button
                    type="button"
                    data-testid="material-edit"
                    title={`Edit ${chosen.name}`}
                    onClick={() => edit(chosen)}
                    className={LINK}
                  >
                    Edit
                  </button>
                )}
              </div>
            ) : null}
          </div>

          {kind === "material" ? (
            <LookGrid
              key="material"
              kind="material"
              items={materialItems(listed)}
              missing={behindAddon}
              current={materialNow}
              disabled={ids.length === 0}
              busy={busy}
              densityUnit={densityUnit}
              onMenu={(item, at) => {
                const one = listed.find((other) => other.key === item.key);
                putBack();
                if (one !== undefined) setMenu({ material: one, at });
              }}
              onTry={(item) => tryOn(materialPreview(changeTo(item.key)))}
              onPutBack={putBack}
              onEscape={back}
              onPick={(item) => assign(changeTo(item.key))}
              empty={material.libraryError ?? "Reading the materials…"}
            />
          ) : (
            <LookGrid
              key="appearance"
              kind="appearance"
              items={LOOK_ITEMS}
              current={lookNow}
              disabled={unavailable}
              busy={busy}
              onTry={(item) => tryLook(lookChoice(item.key))}
              onPutBack={putBack}
              onEscape={back}
              onPick={(item) => dress(lookChoice(item.key))}
              empty=""
            >
              <FaceColourNotes faces={faces} busy={busy} />
            </LookGrid>
          )}

          {kind === "appearance" ? (
            <AppearanceColors
              initial={
                current?.finish === "custom"
                  ? current.color
                  : palette.customStart
              }
              disabled={unavailable}
              busy={busy}
              choiceFor={recolored}
              isCurrent={(choice) => uniform && same(current, choice)}
              onTry={tryLook}
              onPutBack={putBack}
              onPick={dress}
            />
          ) : null}

          <footer className="flex shrink-0 flex-col gap-1 border-t border-hairline px-3 py-1.5">
            {error !== null ? (
              <p role="alert" className="font-body text-xs text-flag">
                {error}
              </p>
            ) : null}
            {kind === "material" ? (
              <>
                {edits.gone === null ? null : (
                  <div className="flex items-center gap-2">
                    <p
                      role="status"
                      className={cx(TEXT, "min-w-0 break-words")}
                    >
                      {`Deleted ${edits.gone.name}. Parts made of it keep it.`}
                    </p>
                    <button
                      type="button"
                      data-testid="material-undelete"
                      onClick={() => void edits.restore()}
                      className={cx(LINK, "ml-auto")}
                    >
                      Undo
                    </button>
                  </div>
                )}
                {dressed.length > 0 ? (
                  <div className="flex items-center gap-2">
                    <p className={TEXT} data-testid="picker-own-look">
                      {dressed.length === 1
                        ? `${nameOf(dressed[0])} keeps its own appearance.`
                        : `${dressed.length} bodies keep their own appearance.`}
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      data-testid="picker-use-material-look"
                      onClick={() =>
                        dress(
                          null,
                          dressed.map((row) => row.baseFeatureId),
                        )
                      }
                      className={cx(LINK, "ml-auto")}
                    >
                      Use the material’s
                    </button>
                  </div>
                ) : null}
                {kept.length > 0 ? (
                  <div className="flex items-center gap-2">
                    <p className={TEXT} data-testid="picker-kept-material">
                      {kept.length === 1
                        ? `${nameOf(kept[0])} keeps its own material.`
                        : `${kept.length} bodies keep their own material.`}
                    </p>
                    {partMaterial === null ? null : (
                      <button
                        type="button"
                        disabled={busy}
                        data-testid="picker-cover-kept"
                        onClick={() =>
                          // Set on each: a framing member with no material of its
                          // own would go back to its lumber.
                          assign(
                            changeTo(
                              partMaterial,
                              kept.map((row) => row.baseFeatureId),
                            ),
                          )
                        }
                        className={cx(LINK, "ml-auto")}
                      >
                        {kept.length === 1
                          ? "Use it here too"
                          : "Use it on them too"}
                      </button>
                    )}
                  </div>
                ) : null}
                {members ? (
                  <p className={TEXT}>
                    Framing members keep the material they are cut from.
                  </p>
                ) : null}
                <button
                  type="button"
                  data-testid="picker-clear-material"
                  disabled={
                    busy ||
                    (targets === null
                      ? partMaterial === null
                      : rows.every((row) => row.override === null))
                  }
                  onClick={() => assign(changeTo(null))}
                  className={cx(LINK, "self-start")}
                >
                  {targets === null
                    ? "Remove the material"
                    : "Use the part’s material"}
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="appearance-finish-default"
                  aria-pressed={uniform && current === null}
                  disabled={
                    unavailable || busy || (uniform && current === null)
                  }
                  onClick={() => dress(null)}
                  className={LINK}
                >
                  {onFaces ? "Use the body’s look" : "Use the material’s look"}
                </button>
                {onFaces || grained.length === 0 ? null : (
                  <button
                    type="button"
                    data-testid="appearance-turn-grain"
                    aria-pressed={turned}
                    disabled={busy}
                    onClick={turnGrain}
                    className={cx(LINK, turned && "text-brass")}
                  >
                    Turn grain 90°
                  </button>
                )}
                <span className={cx(TEXT, "ml-auto truncate")}>
                  {uniform && current !== null
                    ? appearanceLabel(current)
                    : null}
                </span>
              </div>
            )}
          </footer>
        </>
      )}
      {menu === null ? null : (
        <RightClickMenu
          x={menu.at.x}
          y={menu.at.y}
          heading={{ label: menu.material.name }}
          aria-label={`Actions for ${menu.material.name}`}
          data-testid="material-menu"
          sections={[{ key: "material", items: menuItems(menu.material) }]}
          onClose={() => setMenu(null)}
        />
      )}
    </section>
  );
}
