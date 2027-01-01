/**
 * The in-context links of the part being edited in place that no longer follow,
 * by sketch and entity: the bridge from the workspace, which reads the assembly,
 * to the marks in the open sketch.
 */
import { create } from "zustand";

import { IN_CONTEXT_REASON_TEXT, type InContextStatus } from "./inContext";

type LinkErrors = ReadonlyMap<string, string>;
const NONE: LinkErrors = new Map();

const keyOf = (featureId: string, entityId: string) =>
  `${featureId}/${entityId}`;

export const useLinkErrorStore = create<{ errors: LinkErrors }>(() => ({
  errors: NONE,
}));

export function publishLinkErrors(statuses: readonly InContextStatus[]): void {
  const errors = new Map(
    statuses.flatMap((status) =>
      status.state !== "error" || status.reason == null
        ? []
        : [
            [
              keyOf(status.feature_id, status.entity_id),
              IN_CONTEXT_REASON_TEXT[status.reason],
            ] as const,
          ],
    ),
  );
  useLinkErrorStore.setState({ errors: errors.size === 0 ? NONE : errors });
}

/** Why an entity of the open sketch no longer follows its component. */
export const linkErrorOf = (
  errors: LinkErrors,
  featureId: string | null,
  entityId: string,
): string | undefined =>
  featureId === null ? undefined : errors.get(keyOf(featureId, entityId));
