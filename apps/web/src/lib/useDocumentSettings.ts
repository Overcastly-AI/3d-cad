/**
 * What is saved with a document about how its values are shown: its units and
 * how it writes sizes, for everyone who opens it. Display only (docs/design/units.md
 * §U2): no stored value changes, so nothing is rebuilt. Each choice is saved
 * as it is made and is one undo step.
 */
import type { SizeDisplaySettings } from "@loft/design";
import { useCallback, useEffect, useRef } from "react";

import type { PartResponse } from "../api/parts";
import { type LastChoice, saveSetting } from "./saveSetting";
import { useLatestSave } from "./useLatestSave";

export type DocumentSettings = Pick<
  PartResponse,
  | "length_unit"
  | "mass_unit"
  | "decimal_places"
  | "size_display"
  | "fraction_denominator"
  | "significant_digits"
>;

export const DEFAULT_DOCUMENT_SETTINGS: DocumentSettings = {
  length_unit: "mm",
  mass_unit: "auto",
  decimal_places: "auto",
  size_display: "decimals",
  fraction_denominator: 16,
  significant_digits: 4,
};

export interface SettingsAt {
  version: number;
  settings: DocumentSettings;
}

/** One setting and its save (`useLatestSave`). */
export interface Setting<T> {
  /** The value chosen, before it is stored. */
  value: T;
  busy: boolean;
  /** Why the last choice was not saved. */
  error: string | null;
  choose: (value: T) => void;
}

export interface DocumentSettingControls {
  length: Setting<DocumentSettings["length_unit"]>;
  mass: Setting<DocumentSettings["mass_unit"]>;
  sizes: { [K in keyof SizeDisplaySettings]: Setting<DocumentSettings[K]> };
}

interface Source {
  id: string;
  /** As last fetched. Read when a choice is saved, since the next of two quick
   * ones is saved before what the first refetched is rendered. */
  cached: () => SettingsAt;
  fetch: () => Promise<SettingsAt>;
  send: (
    change: Partial<DocumentSettings>,
    version: number,
  ) => Promise<unknown>;
  refresh: () => Promise<unknown>;
}

function useSetting<K extends keyof DocumentSettings>(
  key: K,
  what: string,
  stored: DocumentSettings[K],
  source: Source,
): Setting<DocumentSettings[K]> {
  const last = useRef<LastChoice<DocumentSettings[K]>["current"]>(null);
  const { id, cached, fetch, send, refresh } = source;
  useEffect(() => {
    last.current = null;
  }, [id]);
  const save = useCallback(
    async (next: DocumentSettings[K]) => {
      const at = ({ version, settings }: SettingsAt) => ({
        version,
        value: settings[key],
      });
      try {
        await saveSetting<DocumentSettings[K]>({
          doc: id,
          what,
          last,
          shown: at(cached()),
          next,
          fetch: async () => at(await fetch()),
          send: (value, version) => send({ [key]: value }, version),
        });
      } finally {
        // Refused, the user is asked to look at it as it is now.
        await refresh();
      }
    },
    [key, what, id, cached, fetch, send, refresh],
  );
  return useLatestSave({ id, stored, save, what });
}

export function useDocumentSettings(
  stored: DocumentSettings,
  source: Source,
): DocumentSettingControls {
  return {
    length: useSetting("length_unit", "The unit", stored.length_unit, source),
    mass: useSetting("mass_unit", "The mass unit", stored.mass_unit, source),
    sizes: {
      size_display: useSetting(
        "size_display",
        "The way sizes are shown",
        stored.size_display,
        source,
      ),
      decimal_places: useSetting(
        "decimal_places",
        "The number of decimals",
        stored.decimal_places,
        source,
      ),
      fraction_denominator: useSetting(
        "fraction_denominator",
        "The fraction",
        stored.fraction_denominator,
        source,
      ),
      significant_digits: useSetting(
        "significant_digits",
        "The number of digits",
        stored.significant_digits,
        source,
      ),
    },
  };
}
