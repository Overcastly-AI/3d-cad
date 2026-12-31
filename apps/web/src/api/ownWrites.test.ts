// @vitest-environment jsdom
/** This window's own versions are noted from the wire, whatever wrote them. */
import createClient from "openapi-fetch";
import { beforeEach, expect, it } from "vitest";
import type { paths } from "@loft/ts-client/gateway";

import { createAuthMiddleware } from "../auth/transport";
import {
  createOwnWrites,
  forgetInMemory,
  noteOwnVersion,
  ownVersions,
} from "./ownWrites";

let answers: [status: number, body: unknown][];
let bodies: string[];
let client: ReturnType<typeof createClient<paths>>;

beforeEach(() => {
  sessionStorage.clear();
  forgetInMemory();
  answers = [];
  bodies = [];
  const fetch = async (request: Request) => {
    bodies.push(await request.text());
    const [status, body] = answers.shift() ?? [500, {}];
    if (status === 0) throw new TypeError("Failed to fetch");
    return Response.json(body, { status });
  };
  client = createClient<paths>({ baseUrl: "http://loft.test", fetch });
  client.use(createOwnWrites());
  let token = "old";
  client.use(
    createAuthMiddleware(
      {
        getToken: () => token,
        getUserId: () => "u",
        refresh: async () => {
          token = "new";
          return { kind: "refreshed", token } as never;
        },
        expire: () => undefined,
      },
      fetch,
    ),
  );
});

const rename = (part_id: string) =>
  client.PATCH("/api/v1/parts/{part_id}", {
    params: { path: { part_id } },
    body: { expected_tree_version: 7, name: "A" },
  });
const own = (doc: string) => [...ownVersions(doc)];

it("notes the version a confirmed write made, and sends the body whole", async () => {
  answers = [[200, { tree_version: 8 }]];
  await rename("p");
  expect(own("p")).toEqual([8]);
  expect(own("q")).toEqual([]);
  expect(JSON.parse(bodies[0] ?? "")).toEqual({
    expected_tree_version: 7,
    name: "A",
  });
});

it("reads a removal's version from its address, and a fastener's from its graph", async () => {
  answers = [
    [200, { doc_version: 4 }],
    [200, { graph: { doc_version: 5 } }],
  ];
  await client.DELETE("/api/v1/assemblies/{assembly_id}/mates/{mate_id}", {
    params: {
      path: { assembly_id: "a", mate_id: "m" },
      query: { expected_version: 3 },
    },
  });
  await client.PATCH("/api/v1/assemblies/{assembly_id}/fasteners", {
    params: { path: { assembly_id: "a" } },
    body: { expected_version: 4 } as never,
  });
  expect(own("a")).toEqual([4, 5]);
});

it("notes a part moved out of or into an assembly on the assembly", async () => {
  answers = [[200, { doc_version: 4 }]];
  await client.POST(
    "/api/v1/assemblies/{assembly_id}/parts/{part_id}/copy-here",
    {
      params: { path: { assembly_id: "a", part_id: "p" } },
      body: { expected_version: 3 },
    },
  );
  expect(own("a")).toEqual([4]);
  expect(own("p")).toEqual([]);
});

it("notes nothing for a refusal, a lost reply or a write that changed nothing", async () => {
  answers = [
    [409, { tree_version: 8 }],
    [0, null],
    // Version 7 may be another window's.
    [200, { tree_version: 7 }],
  ];
  await rename("p");
  await rename("p").catch(() => undefined);
  await rename("p");
  expect(own("p")).toEqual([]);
});

it("notes a write sent again after the session was renewed", async () => {
  answers = [
    [401, { error: { code: "invalid_token", message: "" } }],
    [200, { tree_version: 8 }],
  ];
  await rename("p");
  expect(bodies).toHaveLength(2);
  expect(own("p")).toEqual([8]);
});

it("keeps them over a reload, for the documents written last", () => {
  for (let doc = 0; doc < 25; doc += 1) noteOwnVersion(`d${doc}`, 3);
  forgetInMemory();
  expect(own("d24")).toEqual([3]);
  expect(own("d0")).toEqual([]);
});
