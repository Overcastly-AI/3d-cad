/** How a new part or assembly shows its values: the user's own choice, stamped
 * on it when it is made. After that the document has its own. */
import type { components } from "@loft/ts-client/gateway";

import { DEFAULT_PREFERENCES, type Preferences } from "./preferences";

export type NewDocumentSettings = Omit<
  components["schemas"]["PartCreate"],
  "name" | "folder_id"
>;

export function newDocumentSettings(prefs: Preferences): NewDocumentSettings {
  return {
    length_unit: prefs.new_document_unit,
    size_display: prefs.new_document_size_display,
    decimal_places: prefs.new_document_decimal_places,
    fraction_denominator: prefs.new_document_fraction_denominator,
    significant_digits: prefs.new_document_significant_digits,
  };
}

export const NEW_DOCUMENT_DEFAULTS = newDocumentSettings(DEFAULT_PREFERENCES);
