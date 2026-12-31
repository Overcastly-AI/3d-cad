import { useEffect } from "react";

import { usePreferencesStore } from "../settings/preferences";
import { useViewCommandStore } from "./viewCommands";

/** A document opens in the projection chosen in Settings; the view bar and the
 * named views change it from there. */
export function useOpeningProjection(documentId: string): void {
  const projection = usePreferencesStore((state) => state.projection);
  useEffect(() => {
    useViewCommandStore.setState({ projection });
  }, [documentId, projection]);
}
