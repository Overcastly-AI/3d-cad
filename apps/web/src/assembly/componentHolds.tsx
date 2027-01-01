/**
 * Components HELD ON A FACE of another one (docs/design/one-file, slice 3):
 * what is said of them, and the notice for a face that is gone. The component
 * then stays at its last place on it, which is never said quietly.
 */
import type { components } from "@loft/ts-client/gateway";

import type {
  EvaluateAssemblyResult,
  InstanceResponse,
} from "../api/assemblies";
import { HudSeat } from "../components/HudLane";

export type HoldStatus = components["schemas"]["HoldStatus"];
type HoldReason = NonNullable<HoldStatus["reason"]>;

const STAYS = "It stays where it last was.";

/** Why a held component no longer follows, in plain words. */
export const HOLD_REASON_TEXT: Readonly<Record<HoldReason, string>> = {
  host_missing: `The component it was held on is gone. ${STAYS}`,
  host_replaced: `The component it was held on now shows another part. ${STAYS}`,
  host_failed: `The part it is held on has no body. ${STAYS}`,
  face_gone: `The face it was held on is gone. ${STAYS}`,
  face_tilted: `The face it was held on now looks another way. ${STAYS}`,
  face_split: `The face it was held on is now in pieces at different heights. ${STAYS}`,
  cycle:
    "The components are held on each other in a loop, so none of them follow.",
};

export const holdOf = (
  evaluation: EvaluateAssemblyResult | undefined,
  id: string,
): HoldStatus | undefined =>
  evaluation?.holds?.find((status) => status.instance_id === id);

/** What a held component is held on: "Bracket", or null for a free one. */
export function heldOn(
  instance: Pick<InstanceResponse, "hold">,
  nameOf: (occurrenceId: string) => string,
): string | null {
  return instance.hold == null ? null : nameOf(instance.hold.face.instance_id);
}

/** Every held component whose face was not found, named. */
export function HoldIssues({
  evaluation,
  nameOf,
}: {
  evaluation: EvaluateAssemblyResult | undefined;
  nameOf: (occurrenceId: string) => string;
}) {
  const lost = (evaluation?.holds ?? []).filter(
    (status) => status.state === "error",
  );
  if (lost.length === 0) return null;
  return (
    <HudSeat
      at="design"
      role="alert"
      data-testid="assembly-holds-lost"
      className="flex max-w-[36rem] flex-col gap-1"
    >
      {lost.map((status) => (
        <p
          key={status.instance_id}
          data-testid={`hold-lost-${status.instance_id}`}
          data-reason={status.reason ?? ""}
          className="rounded-sm border border-flag/60 bg-anvil/95 px-3 py-2 font-body text-xs text-flag"
        >
          <span className="font-medium">{nameOf(status.instance_id)}:</span>{" "}
          {status.reason ? HOLD_REASON_TEXT[status.reason] : status.message}
        </p>
      ))}
    </HudSeat>
  );
}
