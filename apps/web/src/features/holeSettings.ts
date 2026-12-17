/**
 * THE LAST HOLE, PER DOCUMENT SESSION (benchmark 2026-12, enclosure 7).
 *
 * The Hole dialog reopened at Ø6 / Through all every time, so four Ø2.5 x 8
 * pilot holes meant retyping the same three values four times. SolidWorks'
 * Hole Wizard and Fusion's Hole dialog reopen on the last hole you made, so a
 * saved hole's size, depth, type and thread are kept here by part, in memory:
 * a reload starts from the defaults again, which is what "session" means.
 */
import { create } from "zustand";

import type { HoleParams } from "../api/parts";
import { holeSettingsOf, type HoleSettings } from "./hole";

interface HoleSettingsState {
  byPart: Readonly<Record<string, HoleSettings>>;
  remember: (partId: string, params: HoleParams) => void;
}

export const useHoleSettingsStore = create<HoleSettingsState>((set) => ({
  byPart: {},
  remember: (partId, params) =>
    set((state) => ({
      byPart: { ...state.byPart, [partId]: holeSettingsOf(params) },
    })),
}));

/** The settings the next new hole in `partId` opens with, or null. */
export function rememberedHoleSettings(partId: string): HoleSettings | null {
  return useHoleSettingsStore.getState().byPart[partId] ?? null;
}
