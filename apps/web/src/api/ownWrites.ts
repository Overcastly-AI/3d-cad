/**
 * The versions of a document that this window's own confirmed writes made.
 *
 * `lib/saveRule.ts` needs them to tell another window's changes from this one's
 * after a save that got no answer. They are noted in one place, on the client,
 * so no write can forget to. A write that changed nothing answers the version it
 * was sent for, which may be another window's, and is not counted.
 *
 * Kept with the tab over a reload, as an unsaved sketch is.
 */
import type { Middleware } from "openapi-fetch";

const KEY = "loft.ownWrites";
/** Far more than anybody makes while one save stays unanswered. */
const MAX_VERSIONS = 200;
const MAX_DOCUMENTS = 20;

type Made = [doc: string, versions: number[]][];

function read(): Made {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(kept) ? (kept as Made) : [];
  } catch {
    return []; // Unreadable, or no storage: the user is asked once too often.
  }
}

let made: Map<string, number[]> | null = null;
const all = () => (made ??= new Map(read()));

export const ownVersions = (doc: string): ReadonlySet<number> =>
  new Set(all().get(doc));

/** Whether this window made every version after *from*, up to *to*. */
export function onlyOwnSince(doc: string, from: number, to: number): boolean {
  const own = ownVersions(doc);
  for (let version = from + 1; version <= to; version += 1) {
    if (!own.has(version)) return false;
  }
  return true;
}

export function noteOwnVersion(doc: string, version: number): void {
  const versions = all().get(doc) ?? [];
  if (versions.includes(version)) return;
  // The document last written goes last, so the oldest is dropped first.
  all().delete(doc);
  all().set(doc, [...versions, version].slice(-MAX_VERSIONS));
  for (const oldest of [...all().keys()].slice(0, -MAX_DOCUMENTS)) {
    all().delete(oldest);
  }
  try {
    sessionStorage.setItem(KEY, JSON.stringify([...all()]));
  } catch {
    // Full: known until the page is left.
  }
}

/** As after a reload of the page. */
export function forgetInMemory(): void {
  made = null;
}

/** Whose version a write answers. An assembly's write may name one of its parts
 * in the address too, so the assembly is asked for first. */
const DOCUMENT_IDS = ["assembly_id", "part_id", "drawing_id"] as const;

const numberIn = (body: unknown, ...keys: string[]): number | null => {
  if (typeof body !== "object" || body === null) return null;
  const found = keys
    .map((key) => (body as Record<string, unknown>)[key])
    .find((value) => typeof value === "number");
  return typeof found === "number" ? found : null;
};

async function versionSentFor(request: Request): Promise<number | null> {
  const query = new URL(request.url).searchParams;
  const asked =
    query.get("expected_version") ?? query.get("expected_tree_version");
  if (asked !== null) return Number(asked);
  if (!request.headers.get("Content-Type")?.includes("json")) return null;
  try {
    return numberIn(
      JSON.parse(await request.text()),
      "expected_version",
      "expected_tree_version",
    );
  } catch {
    return null;
  }
}

/** Installed before the auth middleware, so it hears the answer to a request
 * that had to be sent again. */
export function createOwnWrites(): Middleware {
  const sent = new Map<string, number>();
  return {
    async onRequest({ request, id }) {
      if (request.method === "GET") return undefined;
      const json = request.headers.get("Content-Type")?.includes("json");
      // Read as bytes and sent as bytes: see `auth/transport.ts` on clones.
      const bytes =
        json === true && request.body !== null
          ? await request.arrayBuffer()
          : null;
      const version = await versionSentFor(
        bytes === null ? request : new Request(request, { body: bytes }),
      );
      if (version !== null) sent.set(id, version);
      return bytes === null ? undefined : new Request(request, { body: bytes });
    },
    async onResponse({ response, id, params }) {
      const version = sent.get(id);
      sent.delete(id);
      if (version === undefined || !response.ok) return;
      const path = (params.path ?? {}) as Record<string, unknown>;
      const doc = DOCUMENT_IDS.map((key) => path[key]).find(
        (value) => typeof value === "string",
      );
      if (typeof doc !== "string") return;
      let reply: unknown;
      try {
        reply = await response.clone().json();
      } catch {
        return;
      }
      const now =
        numberIn(reply, "doc_version", "tree_version") ??
        numberIn((reply as { graph?: unknown } | null)?.graph, "doc_version");
      if (now === version + 1) noteOwnVersion(doc, now);
    },
    onError({ id }) {
      sent.delete(id);
    },
  };
}
