/**
 * The format each kind of document was last exported as, in this browser. The
 * Output drawer opens on a button that repeats it, so exporting the same way
 * again is Ctrl+E and Enter.
 */
import { create } from "zustand";

export const LAST_EXPORT_KEY = "loft.last-export.v1";

/** Models (parts and assemblies) and sheets have different formats. */
export type ExportFamily = "model" | "sheet";
type LastExports = Partial<Record<ExportFamily, string>>;

export function readLastExports(): LastExports {
  try {
    const raw: unknown = JSON.parse(
      globalThis.localStorage.getItem(LAST_EXPORT_KEY) ?? "{}",
    );
    if (typeof raw !== "object" || raw === null) return {};
    const { model, sheet } = raw as Record<string, unknown>;
    return {
      ...(typeof model === "string" ? { model } : {}),
      ...(typeof sheet === "string" ? { sheet } : {}),
    };
  } catch {
    return {};
  }
}

export const useLastExport = create<{
  last: LastExports;
  note: (family: ExportFamily, format: string) => void;
}>((set, get) => ({
  last: readLastExports(),
  note: (family, format) => {
    const last = { ...get().last, [family]: format };
    set({ last });
    try {
      globalThis.localStorage.setItem(LAST_EXPORT_KEY, JSON.stringify(last));
    } catch {
      // Full or private storage: it still holds until the page is reloaded.
    }
  },
}));
