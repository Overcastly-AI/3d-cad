/**
 * What is inside the assembly's sub-assemblies, for the tree, the 3D view and
 * the right panel: the components of the sub-assembly's own document, at any
 * depth, and the copies its own patterns and mirrors make. They are read one
 * level at a time, as a row is opened, from what the assembly sends to be
 * solved, so the tree lists exactly what is drawn. A level is listed as the
 * assembly's own is: identical parts share a row (a setting), fasteners share
 * another.
 *
 * A component here is named by its PATH, the ids from the top-level
 * sub-assembly down to it, which is there before anything is solved. What the
 * view draws for it is named by occurrence id, which only the solve gives.
 */
import type {
  EvaluateAssemblyResult,
  EvaluatedInstance,
  InstancePlacementResult,
} from "../api/assemblies";
import type { MaterialAssignment } from "../api/materials";
import type { PatternResponse } from "../api/patterns";
import { customKey } from "../features/ownMaterials";
import {
  innerKey,
  innerPath,
  innerSetKey,
} from "../features/assemblyBrowserStore";
import { uuid5 } from "../lib/uuid5";
import { componentGroups } from "./assemblyTree";
import { partNameOf } from "./partFailures";
import { patternTitle } from "./patterns";

interface Inner {
  key: string;
  /** What a card or a sentence calls it: "Rim <1>". */
  name: string;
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

export interface InnerPart extends Inner {
  is: "part";
  path: readonly string[];
  /** On its row: "Rim" where there is one, "Rim <2>" among several. */
  label: string;
  kind: "part" | "sub-assembly" | "fastener";
  /** The document it is a component of: a part, or another assembly. */
  documentId: string;
  /** A pattern or a mirror of its assembly made it. */
  copy: boolean;
}

/** A row that stands for several components of one level. */
export interface InnerSet extends Inner {
  is: "set";
  kind: "copies" | "fasteners" | "pattern" | "mirror";
  /** The rows under it. */
  rows: readonly InnerRow[];
  /** All it stands for. */
  parts: readonly InnerPart[];
}

export type InnerRow = InnerPart | InnerSet;

export interface InnerParts {
  /** The rows for what is directly inside the one at *path*. */
  rows: (path: readonly string[]) => readonly InnerRow[];
  /** What a row's key names, or null once it is gone. */
  at: (key: string | null) => InnerRow | null;
  /** The part drawn as *occurrenceId*, or null for one of this assembly's. */
  drawnAs: (occurrenceId: string) => InnerPart | null;
  /** The occurrence ids drawn for a row; for a top-level component, by id. */
  drawn: (row: InnerRow | string) => readonly string[];
  /** What was solved for it. */
  solved: (row: InnerRow) => readonly InstancePlacementResult[];
  /** The rows *row* is under, by key, the outermost first. */
  holders: (row: InnerRow) => readonly string[];
  /** The smallest one that is exactly these occurrences. */
  holding: (
    componentId: string,
    occurrenceIds: readonly string[],
  ) => InnerRow | null;
  /** Whether it is this part, or holds it at any depth. */
  uses: (row: InnerRow, partDocumentId: string) => boolean;
}

/** An instance of one level, or a copy of one. */
interface Member {
  id: string;
  name: string;
  instance: EvaluatedInstance;
  copy: boolean;
}
interface Level {
  members: readonly Member[];
  copied: readonly {
    kind: "pattern" | "mirror";
    id: string;
    name: string;
    members: readonly Member[];
  }[];
}
type Assembly = NonNullable<EvaluatedInstance["sub_assembly"]>;
const EMPTY: Level = { members: [], copied: [] };

const documentOf = (instance: EvaluatedInstance) =>
  instance.sub_assembly?.assembly_id ?? instance.part_key.split("@")[0] ?? "";

const isUnder = (path: readonly string[], row: readonly string[]) =>
  path.length <= row.length && path.every((id, at) => row[at] === id);

/** "Aluminum 6061", or what each of its bodies is made of. */
export function madeOf(
  assignment: MaterialAssignment | null | undefined,
  nameOf: (key: string) => string,
): string | undefined {
  const keys = new Set([
    ...(assignment?.default_material ? [assignment.default_material] : []),
    ...(assignment?.bodies ?? []).map((body) => body.material),
  ]);
  return keys.size === 0
    ? undefined
    : [...keys]
        .map(
          (key) =>
            assignment?.custom?.find((copy) => customKey(copy.id) === key)
              ?.name ?? nameOf(key),
        )
        .join(" and ");
}

export function innerParts(
  request: { instances: readonly EvaluatedInstance[] } | null,
  evaluation: EvaluateAssemblyResult | undefined,
  materialName: (key: string) => string = (key) => key,
  /** Off: every component has its own row, as in the assembly's own list. */
  identical = true,
): InnerParts {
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
  const under = (path: readonly string[]) =>
    (byComponent.get(path[0] ?? "") ?? []).filter((row) =>
      isUnder(path, row.path ?? []),
    );

  // --- WHAT IS AT A LEVEL --------------------------------------------------

  const levels = new Map<string, Level>();
  const level = (path: readonly string[]): Level => {
    const at = path.join("/");
    const known = levels.get(at);
    if (known !== undefined) return known;
    const found = readLevel(path);
    levels.set(at, found);
    return found;
  };
  const readLevel = (path: readonly string[]): Level => {
    const own: Partial<Assembly> | null | undefined =
      path.length === 0
        ? request && { instances: [...request.instances] }
        : memberAt(path)?.instance.sub_assembly;
    if (own?.instances === undefined) return EMPTY;
    const members = own.instances.map((instance) => ({
      id: instance.instance_id,
      name: instance.name ?? "Part",
      instance,
      copy: false,
    }));
    const { patterns = [], mirrors = [] } = own;
    if (patterns.length + mirrors.length === 0) return { members, copied: [] };
    // How many a pattern made is for the solve to say.
    const placed = new Set(under(path).map((row) => row.path?.[path.length]));
    const seedsOf = (ids: readonly string[]) =>
      members.filter(({ id }) => ids.includes(id));
    const titles = patterns.map(({ pattern_id, pattern }) => ({
      id: pattern_id,
      pattern,
    })) as PatternResponse[];
    return {
      members,
      copied: [
        ...patterns.map(({ pattern_id, pattern }, order) => ({
          kind: "pattern" as const,
          id: pattern_id,
          name: patternTitle(titles, titles[order] as PatternResponse),
          members: seedsOf(pattern.seed_instance_ids).flatMap((seed) => {
            const copies: Member[] = [];
            for (let index = 1; ; index += 1) {
              const id = uuid5(pattern_id, `${seed.id}/${index}`);
              if (!placed.has(id)) return copies;
              copies.push({
                ...seed,
                id,
                name: `${seed.name}, copy ${index}`,
                copy: true,
              });
            }
          }),
        })),
        ...mirrors.map(({ mirror_id, mirror }, order) => ({
          kind: "mirror" as const,
          id: mirror_id,
          name: `Mirror ${order + 1}`,
          members: seedsOf(mirror.seed_instance_ids).flatMap((seed) => {
            const id = uuid5(mirror_id, `${seed.id}/mirror`);
            const opposite = mirror.opposite_hand_instance_ids?.includes(
              seed.id,
            );
            return placed.has(id)
              ? [
                  {
                    ...seed,
                    id,
                    name: `${seed.name}, ${opposite === true ? "opposite-hand" : "mirror"} copy`,
                    copy: true,
                  },
                ]
              : [];
          }),
        })),
      ].filter((one) => one.members.length > 0),
    };
  };
  const memberAt = (path: readonly string[]): Member | null => {
    const id = path[path.length - 1];
    if (id === undefined) return null;
    const { members, copied } = level(path.slice(0, -1));
    return (
      [...members, ...copied.flatMap((one) => one.members)].find(
        (member) => member.id === id,
      ) ?? null
    );
  };

  // --- THE ROWS FOR IT -----------------------------------------------------

  const ownerAt = (path: readonly string[]): InnerPart["owner"] | null => {
    const owner = memberAt(path);
    return owner === null
      ? null
      : {
          documentId: documentOf(owner.instance),
          name: partNameOf(owner.instance.name ?? "Sub-assembly"),
          fullName: path
            .map((_, at) => memberAt(path.slice(0, at + 1))?.name ?? "")
            .join(" / "),
        };
  };
  const lists = new Map<string, readonly InnerRow[]>();
  const rows: InnerParts["rows"] = (path) => {
    const at = path.join("/");
    const known = lists.get(at);
    if (known !== undefined) return known;
    const found = readRows(path);
    lists.set(at, found);
    return found;
  };
  const readRows = (path: readonly string[]): readonly InnerRow[] => {
    const owner = ownerAt(path);
    const componentId = path[0];
    if (owner === null || componentId === undefined) return [];
    const { members, copied } = level(path);
    const partOf = (member: Member, alone: boolean): InnerPart => ({
      is: "part",
      key: innerKey([...path, member.id]),
      path: [...path, member.id],
      name: member.name,
      label: alone ? partNameOf(member.name) : member.name,
      kind: member.instance.sub_assembly
        ? "sub-assembly"
        : member.instance.fastener == null
          ? "part"
          : "fastener",
      documentId: documentOf(member.instance),
      componentId,
      owner,
      copy: member.copy,
    });
    const setOf = (
      kind: InnerSet["kind"],
      id: string,
      name: string,
      under: readonly InnerRow[],
    ): InnerSet => ({
      is: "set",
      key: innerSetKey(path, id),
      name,
      componentId,
      owner,
      kind,
      rows: under,
      parts: under.flatMap((row) => (row.is === "part" ? [row] : row.parts)),
    });
    const { parts, fasteners } = componentGroups(
      members.map((member) => ({
        ...member,
        ref_document_id: documentOf(member.instance),
        ref_document_kind: member.instance.sub_assembly
          ? ("assembly" as const)
          : ("part" as const),
      })),
      ({ instance }) => instance.fastener != null,
      undefined,
      ({ instance }) => madeOf(instance.materials, materialName),
      identical,
    );
    const groupRow = ({
      key,
      name,
      instances,
      numbered,
    }: (typeof parts)[number]) =>
      instances.length === 1
        ? {
            ...partOf(instances[0] as Member, true),
            label: numbered ? (instances[0] as Member).name : name,
          }
        : setOf(
            "copies",
            key,
            name,
            instances.map((member) => partOf(member, false)),
          );
    return [
      ...parts.map(groupRow),
      ...(fasteners.length === 0
        ? []
        : [
            setOf(
              "fasteners",
              "fasteners",
              "Fasteners",
              fasteners.map(groupRow),
            ),
          ]),
      ...copied.map(({ kind, id, name, members }) =>
        setOf(
          kind,
          id,
          name,
          members.map((member) => partOf(member, false)),
        ),
      ),
    ];
  };

  // --- FINDING ONE ---------------------------------------------------------

  /** The rows from the top of its level down to the one with *key*. */
  const chainTo = (
    list: readonly InnerRow[],
    key: string,
  ): readonly InnerRow[] => {
    for (const row of list) {
      if (row.key === key) return [row];
      const below = row.is === "set" ? chainTo(row.rows, key) : [];
      if (below.length > 0) return [row, ...below];
    }
    return [];
  };
  const levelOf = (key: string): readonly string[] | null => {
    const path = innerPath(key);
    return path === null
      ? null
      : key === innerKey(path)
        ? path.slice(0, -1)
        : path;
  };
  const at: InnerParts["at"] = (key) => {
    const path = key === null ? null : levelOf(key);
    return key === null || path === null
      ? null
      : (chainTo(rows(path), key).at(-1) ?? null);
  };
  const solved: InnerParts["solved"] = (row) =>
    row.is === "part" ? under(row.path) : row.parts.flatMap(solved);
  const drawn: InnerParts["drawn"] = (row) =>
    (typeof row === "string" ? under([row]) : solved(row)).map(
      ({ instance_id }) => instance_id,
    );

  return {
    rows,
    at,
    solved,
    drawn,
    drawnAs: (id) => {
      const path = pathOf.get(id);
      const row = path === undefined ? null : at(innerKey(path));
      return row?.is === "part" ? row : null;
    },
    holders: (row) => {
      const path = levelOf(row.key) ?? [];
      const keys: string[] = [];
      for (let depth = 2; depth <= path.length; depth += 1) {
        const key = innerKey(path.slice(0, depth));
        keys.push(
          ...chainTo(rows(path.slice(0, depth - 1)), key).map((r) => r.key),
        );
      }
      keys.push(
        ...chainTo(rows(path), row.key)
          .slice(0, -1)
          .map((r) => r.key),
      );
      return keys;
    },
    holding: (componentId, ids) => {
      if (ids.length === 0) return null;
      const search = (list: readonly InnerRow[]): InnerRow | null => {
        const holder = list.find((row) => {
          const own = new Set(drawn(row));
          return ids.every((id) => own.has(id));
        });
        if (holder === undefined) return null;
        const smaller = search(
          holder.is === "set" ? holder.rows : rows(holder.path),
        );
        return (
          smaller ??
          (drawn(holder).length === new Set(ids).size ? holder : null)
        );
      };
      return search(rows([componentId]));
    },
    uses: (row, documentId) => {
      const search = (instance: EvaluatedInstance): boolean =>
        instance.sub_assembly
          ? instance.sub_assembly.instances.some(search)
          : documentOf(instance) === documentId;
      return (row.is === "part" ? [row] : row.parts).some(({ path }) => {
        const member = memberAt(path);
        return member !== null && search(member.instance);
      });
    },
  };
}

export const NO_INNER_PARTS = innerParts(null, undefined);
