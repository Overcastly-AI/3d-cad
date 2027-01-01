/**
 * Assemblies data layer — instances + mates CRUD and the shared-mesh
 * evaluation, all proxied through the gateway. Every type comes from the
 * generated `@loft/ts-client` (pydantic → OpenAPI → TS; CLAUDE.md DRY rule);
 * this module never hand-writes an API shape, and each function surfaces the
 * server envelope's own message on failure.
 */
import type { DocumentSettings } from "../lib/useDocumentSettings";
import {
  NEW_DOCUMENT_DEFAULTS,
  type NewDocumentSettings,
} from "../settings/newDocument";
import type { components, GatewayClient } from "@loft/ts-client/gateway";

import {
  gatewayClient,
  MESH_ANGULAR_DEFLECTION_RAD,
  MESH_LINEAR_DEFLECTION_MM,
} from "./client";
import { asRefusal, envelopeCode, envelopeMessage } from "./envelope";
import {
  type ExportedFile,
  ExportRefusedError,
  parseContentDispositionFilename,
} from "./exportPart";
// The dependency-409 reader lives with the parts API and is shared by all three
// registers (CLAUDE.md DRY): one narrowing of the documented `details` payload,
// not three.
import { DocumentHasDependentsError, parseDependents } from "./parts";

export type AssemblyResponse = components["schemas"]["AssemblyResponse"];
/** A row of the list: the assembly and how many components it holds. */
export type AssemblyListItem = components["schemas"]["AssemblyListItem"];
/** Document display unit — the single source is the generated contract. */
export type LengthUnit = AssemblyResponse["length_unit"];
export type AssemblyGraphResponse =
  components["schemas"]["AssemblyGraphResponse"];
export type InstanceResponse = components["schemas"]["InstanceResponse"];
export type InstanceCreate = components["schemas"]["InstanceCreate"];
export type InstanceBatch = components["schemas"]["InstanceBatch"];
export type InstanceUpdate = components["schemas"]["InstanceUpdate"];
export type InstanceCopy = components["schemas"]["InstanceCopy"];
/** Where a new component starts: on a face, and held there. */
export type ComponentStart = components["schemas"]["ComponentStart"];
export type ComponentMutationResponse =
  components["schemas"]["ComponentMutationResponse"];
export type InstanceMutationResponse =
  components["schemas"]["InstanceMutationResponse"];
export type MateResponse = components["schemas"]["MateResponse"];
export type MateCreate = components["schemas"]["MateCreate"];
export type MateMutationResponse =
  components["schemas"]["MateMutationResponse"];
export type MateUpdate = components["schemas"]["MateUpdate"];
export type JointMate = components["schemas"]["JointMate"];
export type JointState = components["schemas"]["JointState"];
export type Mate = MateResponse["mate"];
export type CoincidentMate = components["schemas"]["CoincidentMate"];
export type ConcentricMate = components["schemas"]["ConcentricMate"];
export type LockMate = components["schemas"]["LockMate"];
export type MateFaceRef = components["schemas"]["MateFaceRef"];
export type MateAxisRef = components["schemas"]["MateAxisRef"];
export type Placement = components["schemas"]["Placement"];
/** What the web SENDS (evaluate, export, interference). */
export type EvaluateAssemblyRequest =
  components["schemas"]["EvaluateAssemblyRequest-Input"];
/** One instance of it; `sub_assembly` nests a rigid sub-assembly's request. */
export type EvaluatedInstance =
  components["schemas"]["EvaluatedInstance-Input"];
/** A sub-assembly's request as documents serves it (same shape, read side). */
export type SubAssemblyRequest =
  components["schemas"]["EvaluateAssemblyRequest-Output"];
export type EvaluateAssemblyResult =
  components["schemas"]["EvaluateAssemblyResult"];
export type InstancePlacementResult =
  components["schemas"]["InstancePlacementResult"];
export type AssemblySolveDiagnosis =
  components["schemas"]["AssemblySolveDiagnosis"];
export type MateEvaluationError = components["schemas"]["MateEvaluationError"];
export type SubAssemblyFault = components["schemas"]["SubAssemblyFault"];
export type AssemblyStatus = EvaluateAssemblyResult["status"];
export type ExportAssemblyRequest =
  components["schemas"]["ExportAssemblyRequest"];
export type AssemblyExportFormat = ExportAssemblyRequest["format"];
export type InterferenceResult = components["schemas"]["InterferenceResult"];
export type ClashPair = components["schemas"]["ClashPair"];

/**
 * The chosen name already belongs to another of the caller's assemblies
 * (documents enforces a per-owner unique index → gateway 409). Typed so the
 * register can pin it to the name field, mirroring `PartNameTakenError`.
 */
export class AssemblyNameTakenError extends Error {
  constructor(
    readonly assemblyName: string,
    message: string,
  ) {
    super(message);
    this.name = "AssemblyNameTakenError";
  }
}

/**
 * The write raced another edit: the sent `expected_version` no longer matches
 * the assembly (422 `stale_assembly_version`). Typed so undo/redo can resync
 * quietly (the design doc's "soft reload", docs/design/undo-redo.md) instead
 * of surfacing a scary error — the assembly twin of `StaleTreeVersionError`,
 * a narrowing the OpenAPI schema can't express.
 */
export class StaleAssemblyVersionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StaleAssemblyVersionError";
  }
}

/** The caller's assemblies, oldest first (register order). */
export async function fetchAssemblies(
  client: GatewayClient = gatewayClient,
): Promise<AssemblyListItem[]> {
  const { data, error } = await client.GET("/api/v1/assemblies");
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "Your assemblies could not be loaded."),
    );
  }
  return data.assemblies;
}

/** Create an assembly owned by the caller (201). A duplicate name → 409. */
export async function createAssembly(
  name: string,
  /** How it shows its values; the document owns them from then on. */
  settings: NewDocumentSettings = NEW_DOCUMENT_DEFAULTS,
  /**
   * File it into this folder on creation (#WS2), or null for unfiled. ONE call
   * on purpose: a create-then-move pair could fail between the two and leave a
   * document somewhere the user did not put it.
   */
  folderId: string | null = null,
  client: GatewayClient = gatewayClient,
): Promise<AssemblyResponse> {
  const { data, error } = await client.POST("/api/v1/assemblies", {
    body: { name, ...settings, folder_id: folderId },
  });
  if (error !== undefined) {
    if (
      envelopeCode(error) === "assembly_name_taken" ||
      envelopeCode(error) === "name_taken"
    ) {
      throw new AssemblyNameTakenError(
        name,
        envelopeMessage(error, `An assembly named "${name}" already exists.`),
      );
    }
    throw new Error(
      envelopeMessage(error, "The assembly could not be created."),
    );
  }
  return data;
}

/**
 * Change how the assembly shows its values: units and decimals. DISPLAY only,
 * so nothing is solved again; it bumps `doc_version` under the OCC guard.
 */
export async function updateAssemblySettings(
  assemblyId: string,
  change: Partial<DocumentSettings>,
  expectedVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<AssemblyResponse> {
  const { data, error } = await client.PATCH(
    "/api/v1/assemblies/{assembly_id}",
    {
      params: { path: { assembly_id: assemblyId } },
      body: { ...change, expected_version: expectedVersion },
    },
  );
  if (error !== undefined) {
    const why = envelopeMessage(error, "The settings could not be changed.");
    throw asRefusal(error, new Error(why));
  }
  return data;
}

/**
 * Rename one of the caller's assemblies under the OCC guard (`expected_version`).
 * Renaming cannot orphan anything — instances and views reference by ID — and
 * it IS a history event server-side, so undo restores the old name.
 */
export async function renameAssembly(
  assemblyId: string,
  name: string,
  expectedVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<AssemblyResponse> {
  const { data, error } = await client.PATCH(
    "/api/v1/assemblies/{assembly_id}",
    {
      params: { path: { assembly_id: assemblyId } },
      body: { name, expected_version: expectedVersion },
    },
  );
  if (error !== undefined) {
    const code = envelopeCode(error);
    if (code === "assembly_name_taken" || code === "name_taken") {
      throw new AssemblyNameTakenError(
        name,
        envelopeMessage(error, `An assembly named "${name}" already exists.`),
      );
    }
    if (code === "stale_assembly_version") {
      throw new StaleAssemblyVersionError(
        envelopeMessage(
          error,
          "This assembly changed somewhere else. Reopen the register and try again.",
        ),
      );
    }
    throw new Error(
      envelopeMessage(error, "The assembly could not be renamed."),
    );
  }
  return data;
}

/**
 * Copy an assembly's instances and mates — NOT the parts they name (201).
 * Both assemblies reference the same parts afterwards, because an instance IS
 * a reference. The server names the copy and returns it.
 */
export async function duplicateAssembly(
  assemblyId: string,
  client: GatewayClient = gatewayClient,
): Promise<AssemblyResponse> {
  const { data, error } = await client.POST(
    "/api/v1/assemblies/{assembly_id}/duplicate",
    { params: { path: { assembly_id: assemblyId } } },
  );
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The assembly could not be duplicated."),
    );
  }
  return data;
}

/**
 * Delete one of the caller's assemblies (204; 404 for unknown/foreign ids).
 * An assembly still instanced as a SUB-assembly elsewhere is refused with the
 * referring documents named (`DocumentHasDependentsError`).
 */
export async function deleteAssembly(
  assemblyId: string,
  client: GatewayClient = gatewayClient,
): Promise<void> {
  const { error } = await client.DELETE("/api/v1/assemblies/{assembly_id}", {
    params: { path: { assembly_id: assemblyId } },
  });
  if (error !== undefined) {
    const dependents = parseDependents(error);
    if (dependents !== null) {
      throw new DocumentHasDependentsError(
        dependents,
        envelopeMessage(error, "The assembly could not be deleted."),
      );
    }
    throw new Error(
      envelopeMessage(error, "The assembly could not be deleted."),
    );
  }
}

/**
 * File an assembly into a folder, or un-file it with `folderId: null` (#WS2).
 * See `movePart` for why the response is rendered rather than assumed and why
 * this carries no concurrency guard.
 */
export async function moveAssembly(
  assemblyId: string,
  folderId: string | null,
  client: GatewayClient = gatewayClient,
): Promise<AssemblyResponse> {
  const { data, error } = await client.POST(
    "/api/v1/assemblies/{assembly_id}/move",
    {
      params: { path: { assembly_id: assemblyId } },
      body: { folder_id: folderId },
    },
  );
  if (error !== undefined) {
    throw new Error(envelopeMessage(error, "The assembly could not be moved."));
  }
  return data;
}

/** The assembly's full instance + mate graph and its concurrency token. */
export async function fetchAssemblyGraph(
  assemblyId: string,
  client: GatewayClient = gatewayClient,
): Promise<AssemblyGraphResponse> {
  const { data, error } = await client.GET("/api/v1/assemblies/{assembly_id}", {
    params: { path: { assembly_id: assemblyId } },
  });
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The assembly could not be loaded."),
    );
  }
  return data;
}

/**
 * An assembly's evaluation-ready request, nested to any depth (ASM-A3): what a
 * parent embeds as `sub_assembly` for each instance of this assembly, so its
 * evaluate / export / interference requests carry the whole tree.
 */
export async function fetchAssemblyEvaluationRequest(
  assemblyId: string,
  client: GatewayClient = gatewayClient,
): Promise<SubAssemblyRequest> {
  const { data, error } = await client.GET(
    "/api/v1/assemblies/{assembly_id}/evaluation-request",
    { params: { path: { assembly_id: assemblyId } } },
  );
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The sub-assembly could not be loaded."),
    );
  }
  return data;
}

/** Make a part that belongs to the assembly and place it at the origin (201).
 * The server names it, "Part 1" and on. */
export async function createComponent(
  assemblyId: string,
  expectedVersion: number,
  /** The face it starts on and is held to; none, and it is at the origin. */
  on?: ComponentStart,
  client: GatewayClient = gatewayClient,
): Promise<ComponentMutationResponse> {
  const { data, error } = await client.POST(
    "/api/v1/assemblies/{assembly_id}/components",
    {
      params: { path: { assembly_id: assemblyId } },
      body: {
        expected_version: expectedVersion,
        ...(on === undefined ? {} : { on }),
      },
    },
  );
  if (error !== undefined)
    throw graphWriteError(error, "The component could not be made.");
  return data;
}

/** A part that was not saved out, with the server's code for why. */
export class PartSaveOutError extends Error {
  constructor(
    message: string,
    readonly code: string | null,
  ) {
    super(message);
    this.name = "PartSaveOutError";
  }
}

/** Make one of the assembly's own parts a file of its own, which it links to. */
export async function savePartOut(
  assemblyId: string,
  partId: string,
  expectedVersion: number,
  name: string,
  folderId: string | null,
  client: GatewayClient = gatewayClient,
): Promise<AssemblyGraphResponse> {
  const { data, error } = await client.POST(
    "/api/v1/assemblies/{assembly_id}/parts/{part_id}/save-out",
    {
      params: { path: { assembly_id: assemblyId, part_id: partId } },
      body: { expected_version: expectedVersion, name, folder_id: folderId },
    },
  );
  if (error !== undefined)
    throw asRefusal(
      error,
      new PartSaveOutError(
        envelopeMessage(error, "The part could not be saved."),
        envelopeCode(error),
      ),
    );
  return data;
}

/** Give the assembly its own copy of a part it links to. */
export async function copyPartHere(
  assemblyId: string,
  partId: string,
  expectedVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<AssemblyGraphResponse> {
  const { data, error } = await client.POST(
    "/api/v1/assemblies/{assembly_id}/parts/{part_id}/copy-here",
    {
      params: { path: { assembly_id: assemblyId, part_id: partId } },
      body: { expected_version: expectedVersion },
    },
  );
  if (error !== undefined)
    throw graphWriteError(error, "The part could not be copied here.");
  return data;
}

/** Add a part or sub-assembly instance (201; 422 on a stale version or cycle). */
export async function createInstance(
  assemblyId: string,
  body: InstanceCreate,
  client: GatewayClient = gatewayClient,
): Promise<InstanceMutationResponse> {
  const { data, error } = await client.POST(
    "/api/v1/assemblies/{assembly_id}/instances",
    { params: { path: { assembly_id: assemblyId } }, body },
  );
  if (error !== undefined) {
    throw graphWriteError(
      error,
      "The part could not be added to the assembly.",
    );
  }
  return data;
}

/** Re-place / rename / (un)ground an instance (200; 422 on a stale version). */
export async function updateInstance(
  assemblyId: string,
  instanceId: string,
  body: InstanceUpdate,
  client: GatewayClient = gatewayClient,
): Promise<InstanceMutationResponse> {
  const { data, error } = await client.PATCH(
    "/api/v1/assemblies/{assembly_id}/instances/{instance_id}",
    {
      params: { path: { assembly_id: assemblyId, instance_id: instanceId } },
      body,
    },
  );
  if (error !== undefined) {
    throw graphWriteError(error, "The component could not be changed.");
  }
  return data;
}

/**
 * Copy one instance within its assembly (Fusion's Copy/Paste of an
 * occurrence; 201). The copy references the same part, keeps the source's
 * orientation, is never grounded, and is named with the next free "<n>".
 * `offset` is mm in the assembly's axes; the server defaults it to +20 X.
 * One undo step. A stale version throws the typed `StaleAssemblyVersionError`
 * so the caller can resync before the user retries.
 */
export async function copyInstance(
  assemblyId: string,
  instanceId: string,
  body: InstanceCopy,
  client: GatewayClient = gatewayClient,
): Promise<InstanceMutationResponse> {
  const { data, error } = await client.POST(
    "/api/v1/assemblies/{assembly_id}/instances/{instance_id}/copy",
    {
      params: { path: { assembly_id: assemblyId, instance_id: instanceId } },
      body,
    },
  );
  if (error !== undefined) {
    throw graphWriteError(error, "The component could not be copied.");
  }
  return data;
}

/** Remove an instance; returns the renumbered graph + new version. */
export async function deleteInstance(
  assemblyId: string,
  instanceId: string,
  expectedVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<AssemblyGraphResponse> {
  const { data, error } = await client.DELETE(
    "/api/v1/assemblies/{assembly_id}/instances/{instance_id}",
    {
      params: {
        path: { assembly_id: assemblyId, instance_id: instanceId },
        query: { expected_version: expectedVersion },
      },
    },
  );
  if (error !== undefined) {
    throw graphWriteError(error, "The component could not be removed.");
  }
  return data;
}

/** Ground, unground or remove several instances: one write, one undo step. */
export async function batchInstances(
  assemblyId: string,
  body: InstanceBatch,
  client: GatewayClient = gatewayClient,
): Promise<AssemblyGraphResponse> {
  const { data, error } = await client.POST(
    "/api/v1/assemblies/{assembly_id}/instances/batch",
    { params: { path: { assembly_id: assemblyId } }, body },
  );
  if (error !== undefined) {
    throw graphWriteError(error, "The components could not be changed.");
  }
  return data;
}

/** Add a mate to an assembly (201; 422 on a stale version). */
export async function createMate(
  assemblyId: string,
  body: MateCreate,
  client: GatewayClient = gatewayClient,
): Promise<MateMutationResponse> {
  const { data, error } = await client.POST(
    "/api/v1/assemblies/{assembly_id}/mates",
    { params: { path: { assembly_id: assemblyId } }, body },
  );
  if (error !== undefined) {
    throw graphWriteError(error, "The mate could not be added.");
  }
  return data;
}

/**
 * Edit a joint in place (value, limits, offsets, B's flip / quarter turns):
 * one undo step. A value outside its limits is a 422
 * `joint_value_out_of_limits` whose message names the limit ("Revolute 1:
 * 200° exceeds max 180°"); it surfaces verbatim.
 */
export async function updateMate(
  assemblyId: string,
  mateId: string,
  body: MateUpdate,
  client: GatewayClient = gatewayClient,
): Promise<MateMutationResponse> {
  const { data, error } = await client.PATCH(
    "/api/v1/assemblies/{assembly_id}/mates/{mate_id}",
    { params: { path: { assembly_id: assemblyId, mate_id: mateId } }, body },
  );
  if (error !== undefined) {
    throw graphWriteError(error, "The joint could not be updated.");
  }
  return data;
}

/** Remove a mate; returns the graph + new version. */
export async function deleteMate(
  assemblyId: string,
  mateId: string,
  expectedVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<AssemblyGraphResponse> {
  const { data, error } = await client.DELETE(
    "/api/v1/assemblies/{assembly_id}/mates/{mate_id}",
    {
      params: {
        path: { assembly_id: assemblyId, mate_id: mateId },
        query: { expected_version: expectedVersion },
      },
    },
  );
  if (error !== undefined) {
    throw graphWriteError(error, "The joint could not be removed.");
  }
  return data;
}

/**
 * Undo one assembly-graph history step (docs/design/undo-redo.md §UR3):
 * restore the previous snapshot, instance/mate ids verbatim. Undo IS a
 * document edit — it takes the client's `expected_version` and returns the
 * restored graph + the new token; at the ring's floor it's a clean 200 no-op
 * echoing the current graph (version unchanged). A stale version throws the
 * typed `StaleAssemblyVersionError` so the caller can soft-reload quietly.
 */
export async function undoAssembly(
  assemblyId: string,
  expectedVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<AssemblyGraphResponse> {
  const { data, error } = await client.POST(
    "/api/v1/assemblies/{assembly_id}/undo",
    {
      params: { path: { assembly_id: assemblyId } },
      body: { expected_version: expectedVersion },
    },
  );
  if (error !== undefined) {
    throw graphWriteError(error, "The last edit could not be undone.");
  }
  return data;
}

/** Redo one assembly-graph history step — `undoAssembly`'s mirror. */
export async function redoAssembly(
  assemblyId: string,
  expectedVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<AssemblyGraphResponse> {
  const { data, error } = await client.POST(
    "/api/v1/assemblies/{assembly_id}/redo",
    {
      params: { path: { assembly_id: assemblyId } },
      body: { expected_version: expectedVersion },
    },
  );
  if (error !== undefined) {
    throw graphWriteError(error, "The edit could not be redone.");
  }
  return data;
}

/** Shared graph-write failure mapping: stale → typed, everything else verbatim. */
export function graphWriteError(error: unknown, fallback: string): Error {
  const message = envelopeMessage(error, fallback);
  return envelopeCode(error) === "stale_assembly_version"
    ? new StaleAssemblyVersionError(message)
    : asRefusal(error, new Error(message));
}

/**
 * Evaluate the assembly: geometry evaluates each unique part once (one
 * content-addressed mesh shared by every instance of it), solves the mate
 * graph, and returns per-instance `{shared mesh id, solved placement}` plus the
 * combined roll-up. A bad part / mate / solve is a 200 with typed per-entry
 * errors or a non-`well_constrained` status (never a 5xx); the envelope stays
 * reserved for transport/validation failures of this call itself.
 */
export async function evaluateAssembly(
  request: EvaluateAssemblyRequest,
  client: GatewayClient = gatewayClient,
  writeBack = false,
): Promise<EvaluateAssemblyResult> {
  const { data, error } = await client.POST(
    "/api/v1/geometry/assembly/evaluate",
    {
      body: request,
      ...(writeBack ? { params: { query: { write_back: true } } } : {}),
    },
  );
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The assembly could not be evaluated."),
    );
  }
  return data;
}

/**
 * {@link evaluateAssembly} of the assembly AS STORED (the workspace's own
 * evaluation, Edit in Place): the in-context values it resolves are kept as
 * each part's last values (ASM-A3-IN-CONTEXT). Never for a preview of a draft
 * joint or move; the gateway also refuses to store from a request that is not
 * the stored assembly.
 */
export function evaluateCommittedAssembly(
  request: EvaluateAssemblyRequest,
): Promise<EvaluateAssemblyResult> {
  return evaluateAssembly(request, gatewayClient, true);
}

/**
 * Export the whole assembly as ONE multi-instance CAD file via the gateway.
 * Geometry runs the identical evaluate solve, then composes every instance at
 * its solved world placement into one STEP (AP214 product structure) or STL
 * (baked compound). The `request` is the evaluate request plus a `format`; the
 * file bytes stream back with a `Content-Disposition` filename (server is
 * authoritative). `client` is injectable for tests.
 *
 * `name` is the assembly's document name and rides the EXPORT request only
 * (audit N4): it becomes the STEP's root `PRODUCT` and the download filename —
 * `motor-mount-assembly.step` instead of a uuid — and nothing else. It is
 * deliberately absent from {@link evaluateAssembly}'s request, because a name
 * must never be an input to the solve; `null` keeps the id fallback.
 */
export async function exportAssembly(
  request: EvaluateAssemblyRequest,
  format: AssemblyExportFormat,
  name: string | null = null,
  client: GatewayClient = gatewayClient,
): Promise<ExportedFile> {
  const { data, error, response } = await client.POST(
    "/api/v1/geometry/assembly/export",
    {
      body: {
        ...request,
        format,
        name,
        angular_deflection: MESH_ANGULAR_DEFLECTION_RAD,
        linear_deflection: MESH_LINEAR_DEFLECTION_MM,
      },
      parseAs: "blob",
    },
  );
  if (error !== undefined) {
    throw new ExportRefusedError(
      envelopeMessage(
        error,
        `The geometry service rejected the ${format.toUpperCase()} export`,
      ),
      envelopeCode(error),
    );
  }
  if (data === undefined) {
    throw new Error(`${format.toUpperCase()} export returned no file`);
  }
  // parseAs:"blob" makes the runtime payload a Blob (openapi-fetch pass-through);
  // the OpenAPI schema types binary content as string.
  const blob = data as unknown as Blob;
  const filename = parseContentDispositionFilename(
    response.headers.get("Content-Disposition"),
    `assembly.${format}`,
  );
  return { blob, filename };
}

/**
 * Interference (clash) check: geometry runs the SAME solve as
 * {@link evaluateAssembly}, then reports every unordered instance pair whose
 * solved-world bodies overlap with non-trivial volume (a merely-touching pair
 * is NO clash). A clash-free assembly is `clashes: []`; a bad part/mate/solve
 * is a 200 with a typed status + (possibly empty) clash list, never a 4xx/5xx
 * from the check itself — the envelope stays reserved for transport failures.
 */
export async function checkInterference(
  request: EvaluateAssemblyRequest,
  client: GatewayClient = gatewayClient,
): Promise<InterferenceResult> {
  const { data, error } = await client.POST(
    "/api/v1/geometry/assembly/interference",
    { body: request },
  );
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The interference check could not be run."),
    );
  }
  return data;
}
