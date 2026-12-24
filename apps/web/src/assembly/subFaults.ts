/**
 * SUB-ASSEMBLIES WHOSE OWN MATES DID NOT HOLD (ASM-SUB-MATE-ERRORS).
 *
 * A rigid sub-assembly is solved in its own frame, so the parent's status and
 * `mate_errors` cover the parent's mates only: a wheel with a dropped joint
 * inside it left the bike "Well constrained" over misplaced parts. The solve
 * lists each such sub-assembly by its instance path; this names them for the
 * component row and the Solve panel. Pure: faults + the request in, notes out.
 */
import type { EvaluatedInstance, SubAssemblyFault } from "../api/assemblies";
import {
  assemblyFaultSummary,
  assemblySolveFaults,
} from "../features/assemblyExport";
import { instanceAt } from "./subAssemblies";

export interface SubFaultNote {
  /** The instance path, joined: one note per faulty occurrence. */
  readonly key: string;
  /** The TOP-LEVEL component that is, or holds, the faulty sub-assembly. */
  readonly componentId: string;
  /** "Wheel <1>", or "Wheel <1> / Hub <1>" for one nested deeper. */
  readonly name: string;
  /** "1 joint unresolved, 1 pattern failed". */
  readonly summary: string;
  /** The assembly to open to fix it, or null when the request is gone. */
  readonly assemblyId: string | null;
}

export function subFaultNotes(
  faults: readonly SubAssemblyFault[],
  request: { instances: readonly EvaluatedInstance[] } | null,
): SubFaultNote[] {
  return faults.map((fault) => {
    const chain = fault.path.map((_, depth) =>
      request === null
        ? null
        : instanceAt(request.instances, fault.path.slice(0, depth + 1)),
    );
    const sub = chain[chain.length - 1]?.sub_assembly ?? null;
    const mates = assemblyFaultSummary(
      assemblySolveFaults(
        {
          status: fault.status,
          conflictingMates: fault.conflicting_mates ?? [],
          mateErrors: fault.mate_errors ?? [],
        },
        (sub?.mates ?? []).map((m) => ({ id: m.mate_id, mate: m.mate })),
      ),
    );
    const patterns = fault.pattern_errors?.length ?? 0;
    return {
      key: fault.path.join("/"),
      componentId: fault.path[0] as string,
      name: chain.map((i) => i?.name ?? "Sub-assembly").join(" / "),
      summary: [
        mates,
        patterns > 0
          ? `${patterns} pattern${patterns === 1 ? "" : "s"} failed`
          : null,
      ]
        .filter((part) => part !== null)
        .join(", "),
      assemblyId: sub?.assembly_id ?? null,
    };
  });
}
