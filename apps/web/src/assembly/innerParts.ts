/**
 * What is inside the assembly's sub-assemblies, for the tree, the 3D view and
 * the right panel: the components of the sub-assembly's own document, at any
 * depth. They are read one level at a time, as a row is opened, from what the
 * assembly sends to be solved, so the tree lists exactly what is drawn.
 *
 * A component here is named by its PATH, the instance ids from the top-level
 * sub-assembly down to it, which is there before anything is solved. What the
 * view draws for it is named by occurrence id, which only the solve gives.
 */
import type {
  EvaluateAssemblyResult,
  EvaluatedInstance,
  InstancePlacementResult,
} from "../api/assemblies";
import { innerKey, innerPath } from "../features/assemblyBrowserStore";
import { partNameOf } from "./partFailures";
import { instanceAt } from "./subAssemblies";

export interface InnerPart {
  key: string;
  path: readonly string[];
  /** Its own name in its document: "Rim <1>". */
  name: string;
  kind: "part" | "sub-assembly" | "fastener";
  /** The document it is a component of: a part, or another assembly. */
  documentId: string;
  /** The top-level component it moves with. */
  componentId: string;
  /** The assembly it belongs to, which is where it is changed. */
  owner: {
    documentId: string;
    /** "Wheel" */
    name: string;
    /** "Bike <1> / Wheel <2>" */
    fullName: string;
  };
}

export interface InnerParts {
  /** The components directly inside the one at *path*. */
  of: (path: readonly string[]) => readonly InnerPart[];
  /** The one a row's key names, or null once it is gone. */
  at: (key: string | null) => InnerPart | null;
  /** The part drawn as *occurrenceId*; null for a copy a pattern made, which
   * has no row. */
  drawnAs: (occurrenceId: string) => InnerPart | null;
  /** The occurrence ids drawn for the one at *path*, itself or what it holds. */
  drawn: (path: readonly string[]) => readonly string[];
  /** What was solved for it. */
  rows: (path: readonly string[]) => readonly InstancePlacementResult[];
  /** The smallest one that is exactly these occurrences. */
  holding: (
    componentId: string,
    occurrenceIds: readonly string[],
  ) => InnerPart | null;
  /** Whether the one at *path* is this part, or holds it at any depth. */
  uses: (path: readonly string[], partDocumentId: string) => boolean;
}

type Request = { instances: readonly EvaluatedInstance[] };

const documentOf = (instance: EvaluatedInstance) =>
  instance.sub_assembly?.assembly_id ?? instance.part_key.split("@")[0] ?? "";

const isUnder = (path: readonly string[], row: readonly string[]) =>
  path.length <= row.length && path.every((id, at) => row[at] === id);

export function innerParts(
  request: Request | null,
  evaluation: EvaluateAssemblyResult | undefined,
): InnerParts {
  const instances = request?.instances ?? [];
  const byComponent = new Map<string, InstancePlacementResult[]>();
  const pathOf = new Map<string, readonly string[]>();
  for (const row of evaluation?.instances ?? []) {
    const [componentId] = row.path ?? [];
    // This assembly's own copies are drawn with what they repeat.
    if (componentId === undefined || row.pattern || row.mirror) continue;
    const list = byComponent.get(componentId) ?? [];
    list.push(row);
    byComponent.set(componentId, list);
    pathOf.set(row.instance_id, row.path ?? []);
  }

  const partAt = (path: readonly string[]): InnerPart | null => {
    const instance = instanceAt(instances, path);
    const above = path
      .slice(0, -1)
      .map((_, depth) => instanceAt(instances, path.slice(0, depth + 1)));
    const owner = above[above.length - 1];
    if (instance === null || owner == null) return null;
    return {
      key: innerKey(path),
      path,
      name: instance.name ?? "Part",
      kind: instance.sub_assembly
        ? "sub-assembly"
        : instance.fastener == null
          ? "part"
          : "fastener",
      documentId: documentOf(instance),
      componentId: path[0] as string,
      owner: {
        documentId: documentOf(owner),
        name: partNameOf(owner.name ?? "Sub-assembly"),
        fullName: above.map((one) => one?.name ?? "Sub-assembly").join(" / "),
      },
    };
  };
  const of: InnerParts["of"] = (path) =>
    (instanceAt(instances, path)?.sub_assembly?.instances ?? []).flatMap(
      ({ instance_id }) => partAt([...path, instance_id]) ?? [],
    );
  const rows: InnerParts["rows"] = (path) =>
    (byComponent.get(path[0] ?? "") ?? []).filter((row) =>
      isUnder(path, row.path ?? []),
    );
  const drawn: InnerParts["drawn"] = (path) =>
    rows(path).map((row) => row.instance_id);

  return {
    of,
    rows,
    drawn,
    at: (key) => {
      const path = innerPath(key);
      return path === null ? null : partAt(path);
    },
    drawnAs: (id) => {
      const path = pathOf.get(id);
      return path === undefined ? null : partAt(path);
    },
    holding: (componentId, ids) => {
      const wanted = new Set(ids);
      const holds = (path: readonly string[]) => {
        const under = new Set(drawn(path));
        return ids.every((id) => under.has(id));
      };
      let found: InnerPart | null = null;
      for (let path: readonly string[] = [componentId]; ids.length > 0;) {
        const next = of(path).find((part) => holds(part.path));
        if (next === undefined) break;
        found = next;
        path = next.path;
      }
      return found !== null && drawn(found.path).length === wanted.size
        ? found
        : null;
    },
    uses: (path, documentId) => {
      const search = (instance: EvaluatedInstance | null): boolean =>
        instance !== null &&
        (instance.sub_assembly
          ? instance.sub_assembly.instances.some(search)
          : documentOf(instance) === documentId);
      return search(instanceAt(instances, path));
    },
  };
}

export const NO_INNER_PARTS = innerParts(null, undefined);
