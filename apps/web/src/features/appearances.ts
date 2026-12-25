/**
 * Body appearances (APPEARANCE, benchmark 2026-12 item 11) — the pure half.
 *
 * An appearance is a named finish and an sRGB colour stored on the part per
 * body, keyed by the body's creating feature id as a rename is, so it follows
 * the body through every rebuild. A body with none is drawn in the default
 * machined grey; that is the ABSENCE of an entry, never a stored grey, so a
 * part saved before appearances existed loads exactly as it did.
 *
 * The palette is a design decision and lives in `@loft/design` tokens; the
 * stored colour is what the body reads as, and `appearanceTint` works out the
 * matcap multiply that lands there.
 */
import { isLookKey, type LookKey, looks } from "@loft/design/looks";
import { appearance, viewport } from "@loft/design/tokens";

import type { AppearanceFinish, BodyAppearance } from "../api/parts";

/** A named finish (everything but "custom"). */
export type NamedFinish = Exclude<AppearanceFinish, "custom">;

/** The named finishes, in the order the dialog lists them. */
export const NAMED_FINISHES = Object.keys(
  appearance.finishes,
) as readonly NamedFinish[];

/** What a body's appearance is set to: a finish and a colour, or the default. */
export interface AppearanceChoice {
  finish: AppearanceFinish;
  color: string;
  /** Its look in the library; none is drawn by the finish. */
  look?: string | undefined;
  /** The grain runs across the body (bodies only). */
  turned?: boolean | undefined;
}

/** Turning a body's grain. It changes nothing else about the body's look, so a
 * body with only a material still has only its material. */
export interface GrainTurn {
  grain: "across" | "along";
}

/** What tells two choices apart. */
export function sameChoice(a: AppearanceChoice, b: AppearanceChoice): boolean {
  return (
    a.finish === b.finish &&
    a.color.toLowerCase() === b.color.toLowerCase() &&
    (a.look ?? null) === (b.look ?? null) &&
    (a.turned ?? false) === (b.turned ?? false)
  );
}

/** A stored entry as a choice. */
export function choiceOf(entry: {
  finish: AppearanceFinish;
  color: string;
  look?: string | null | undefined;
  turned?: boolean | null | undefined;
}): AppearanceChoice {
  return {
    finish: entry.finish,
    color: entry.color.toLowerCase(),
    ...(entry.look == null ? {} : { look: entry.look }),
    ...(entry.turned === true ? { turned: true } : {}),
  };
}

/** The choice a look of the library stands for. A Loft without it draws the
 * color alone, which is what "custom" says. */
export function lookChoice(look: LookKey, color?: string): AppearanceChoice {
  return { finish: "custom", color: color ?? looks[look].color, look };
}

/** The choice a named finish stands for (its token colour). */
export function finishChoice(finish: NamedFinish): AppearanceChoice {
  return { finish, color: appearance.finishes[finish].color.toLowerCase() };
}

/** A custom colour choice, normalised to the stored `#rrggbb` spelling. */
export function customChoice(color: string): AppearanceChoice | null {
  const value = color.trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(value)
    ? { finish: "custom", color: value }
    : null;
}

/** How the dialog names a stored appearance ("Aluminium", "Custom #c2552e"). */
export function appearanceLabel(look: AppearanceChoice | null): string {
  if (look === null) return "Default";
  if (isLookKey(look.look)) return looks[look.look].label;
  if (look.finish === "custom") return `Custom ${look.color}`;
  return appearance.finishes[look.finish].label;
}

/**
 * The part's appearances with *bodyIds* set to *choice* (null clears them back
 * to their material's look, a turn keeps the look they have). Wholesale, as the PATCH is: the result is the full
 * intended list, in a stable order, so a request states the whole state.
 */
export function withAppearance(
  current: readonly BodyAppearance[],
  bodyIds: readonly string[],
  choice: AppearanceChoice | GrainTurn | null,
): BodyAppearance[] {
  if (choice !== null && "grain" in choice) {
    return withGrain(current, bodyIds, choice.grain === "across");
  }
  const targets = new Set(bodyIds);
  const kept = current.filter((entry) => !targets.has(entry.base_feature_id));
  if (choice === null) return kept;
  return [
    ...kept,
    ...bodyIds.map((id) => ({
      base_feature_id: id,
      ...choice,
    })),
  ].sort((a, b) => a.base_feature_id.localeCompare(b.base_feature_id));
}

function withGrain(
  current: readonly BodyAppearance[],
  bodyIds: readonly string[],
  across: boolean,
): BodyAppearance[] {
  const targets = new Set(bodyIds);
  const dressed = new Map(
    current
      .filter((entry) => entry.material_look !== true)
      .map((entry) => [entry.base_feature_id, entry]),
  );
  const turned = bodyIds.flatMap((id): BodyAppearance[] => {
    const own = dressed.get(id);
    if (own !== undefined) {
      const next = { ...own };
      if (across) next.turned = true;
      else delete next.turned;
      return [next];
    }
    return across
      ? [
          {
            base_feature_id: id,
            finish: "custom",
            color: viewport.matcap.body.toLowerCase(),
            turned: true,
            material_look: true,
          },
        ]
      : [];
  });
  return [
    ...current.filter((entry) => !targets.has(entry.base_feature_id)),
    ...turned,
  ].sort((a, b) => a.base_feature_id.localeCompare(b.base_feature_id));
}

/** Whether two appearance lists say the same thing (order aside). */
export function sameAppearances(
  a: readonly BodyAppearance[],
  b: readonly BodyAppearance[],
): boolean {
  if (a.length !== b.length) return false;
  return a.every((entry) =>
    b.some(
      (other) =>
        other.base_feature_id === entry.base_feature_id &&
        (other.material_look ?? false) === (entry.material_look ?? false) &&
        sameChoice(choiceOf(other), choiceOf(entry)),
    ),
  );
}

/** One body's appearance, or null when it has its material's look. */
export function appearanceOf(
  appearances: readonly BodyAppearance[] | undefined,
  bodyId: string,
): AppearanceChoice | null {
  const entry = appearances?.find((a) => a.base_feature_id === bodyId);
  return entry === undefined || entry.material_look === true
    ? null
    : choiceOf(entry);
}

function channels(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The matcap MULTIPLY that makes a body read as *color*.
 *
 * Every model surface is the studio matcap times a tint; the matcap's body
 * tone is `viewport.matcap.body`, so a tint of `color / body` per channel lands
 * the lit body on the colour the user chose, and the key light and the shade
 * still ride on top (the colour is a material, not a flat fill). Clamped to 1:
 * a colour lighter than the matcap body (a bright aluminium) is as light as
 * the matcap can draw it, which is the untinted identity.
 */
export function appearanceTint(color: string): string {
  const body = channels(viewport.matcap.body);
  const want = channels(color);
  return toHex(
    want.map((c, i) =>
      Math.min(255, Math.round((c * 255) / (body[i] || 1))),
    ) as [number, number, number],
  );
}

/**
 * Each body's tint, keyed by the part-view body key (`body:<id>`), for the
 * bodies that have an appearance. Empty when none do, so an uncoloured part
 * draws exactly as before.
 */
export function bodyTints(
  appearances: readonly BodyAppearance[] | undefined,
): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const entry of appearances ?? []) {
    if (entry.material_look === true) continue;
    out.set(`body:${entry.base_feature_id}`, appearanceTint(entry.color));
  }
  return out;
}
