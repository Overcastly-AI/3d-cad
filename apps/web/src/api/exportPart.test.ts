import { createGatewayClient } from "@loft/ts-client/gateway";
import { describe, expect, it } from "vitest";

import {
  exportBox,
  exportPartFlatPatternDxf,
  exportPartTree,
  ExportRefusedError,
  markFilenamePartial,
  parseContentDispositionFilename,
} from "./exportPart";

describe("markFilenamePartial", () => {
  it("marks the stem, keeping the extension so the file still opens", () => {
    expect(markFilenamePartial("part-4f2c.step")).toBe(
      "part-4f2c-partial.step",
    );
    expect(markFilenamePartial("bracket.stl")).toBe("bracket-partial.stl");
    // The server already marks a part with failed features.
    expect(markFilenamePartial("bracket-partial.stl")).toBe(
      "bracket-partial.stl",
    );
  });

  it("handles a dotted stem and an extensionless name", () => {
    expect(markFilenamePartial("rev.a.bracket.step")).toBe(
      "rev.a.bracket-partial.step",
    );
    expect(markFilenamePartial("bracket")).toBe("bracket-partial");
    // A dotfile has no stem to mark — never produce "-partial.hidden".
    expect(markFilenamePartial(".hidden")).toBe(".hidden-partial");
  });
});

describe("parseContentDispositionFilename", () => {
  it("parses the quoted form the gateway sends", () => {
    expect(
      parseContentDispositionFilename(
        'attachment; filename="box.step"',
        "fallback.step",
      ),
    ).toBe("box.step");
  });

  it("parses a bare (unquoted) filename", () => {
    expect(
      parseContentDispositionFilename(
        "attachment; filename=box.stl; size=684",
        "fallback.stl",
      ),
    ).toBe("box.stl");
  });

  it("is case-insensitive and tolerates spacing", () => {
    expect(
      parseContentDispositionFilename(
        'ATTACHMENT; FILENAME = "box.step"',
        "fallback.step",
      ),
    ).toBe("box.step");
  });

  it("falls back when the header is missing or has no filename", () => {
    expect(parseContentDispositionFilename(null, "box.step")).toBe("box.step");
    expect(parseContentDispositionFilename("inline", "box.step")).toBe(
      "box.step",
    );
    expect(
      parseContentDispositionFilename('attachment; filename=""', "box.step"),
    ).toBe("box.step");
  });

  it("does not misread the RFC 5987 filename* form as a filename", () => {
    expect(
      parseContentDispositionFilename(
        "attachment; filename*=UTF-8''weird%20name.step",
        "box.step",
      ),
    ).toBe("box.step");
  });

  it("strips path segments a hostile header might smuggle in", () => {
    expect(
      parseContentDispositionFilename(
        'attachment; filename="../../etc/passwd"',
        "box.step",
      ),
    ).toBe("passwd");
    expect(
      parseContentDispositionFilename(
        'attachment; filename="C:\\parts\\box.stl"',
        "box.stl",
      ),
    ).toBe("box.stl");
  });
});

const PARAMS = { x: 10, y: 20, z: 30 };

/** Typed client whose transport is a canned response — no network. */
function clientReturning(response: Response) {
  return createGatewayClient({
    baseUrl: "http://gateway.test",
    fetch: () => Promise.resolve(response),
  });
}

describe("exportBox", () => {
  it("returns the file blob and the Content-Disposition filename", async () => {
    const client = clientReturning(
      new Response("ISO-10303-21;\nHEADER;", {
        status: 200,
        headers: {
          "Content-Type": "model/step",
          "Content-Disposition": 'attachment; filename="box.step"',
        },
      }),
    );
    const file = await exportBox("step", PARAMS, client);
    expect(file.filename).toBe("box.step");
    expect(await file.blob.text()).toBe("ISO-10303-21;\nHEADER;");
  });

  it("falls back to box.<format> when the header is absent", async () => {
    const client = clientReturning(
      new Response(new Uint8Array([0, 1, 2]), {
        status: 200,
        headers: { "Content-Type": "model/stl" },
      }),
    );
    const file = await exportBox("stl", PARAMS, client);
    expect(file.filename).toBe("box.stl");
    expect(file.blob.size).toBe(3);
  });

  it("throws a labelled error when the gateway rejects the export", async () => {
    const client = clientReturning(
      new Response(
        JSON.stringify({ error: { code: "upstream_unavailable" } }),
        {
          status: 502,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );
    await expect(exportBox("step", PARAMS, client)).rejects.toThrow(
      /rejected the STEP export/,
    );
  });
});

const PART_ID = "11111111-1111-1111-1111-111111111111";

describe("exportPartTree", () => {
  it("streams the tree body and reads the server filename", async () => {
    const client = clientReturning(
      new Response("ISO-10303-21;\nHEADER;", {
        status: 200,
        headers: {
          "Content-Type": "model/step",
          "Content-Disposition": 'attachment; filename="Extrude plate.step"',
        },
      }),
    );
    const file = await exportPartTree(PART_ID, "step", client);
    expect(file.filename).toBe("Extrude plate.step");
    expect(await file.blob.text()).toBe("ISO-10303-21;\nHEADER;");
  });

  it("falls back to part.<format> when the header is absent", async () => {
    const client = clientReturning(
      new Response(new Uint8Array([0, 1, 2, 3]), {
        status: 200,
        headers: { "Content-Type": "model/stl" },
      }),
    );
    const file = await exportPartTree(PART_ID, "stl", client);
    expect(file.filename).toBe("part.stl");
    expect(file.blob.size).toBe(4);
  });

  it("throws a labelled error when the gateway rejects the export", async () => {
    const client = clientReturning(
      new Response(JSON.stringify({ error: { code: "tree_export_failed" } }), {
        status: 422,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(exportPartTree(PART_ID, "stl", client)).rejects.toThrow(
      /rejected the STL export/,
    );
  });

  it("keeps the refusal's code, so the band can name the cure (MESH-TOO-DENSE-COPY-1)", async () => {
    const client = clientReturning(
      new Response(
        JSON.stringify({
          error: {
            code: "export_mesh_too_dense",
            message: "This twisted body is too dense to export as 3MF.",
          },
        }),
        { status: 422, headers: { "Content-Type": "application/json" } },
      ),
    );
    const error = await exportPartTree(PART_ID, "3mf", client).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ExportRefusedError);
    expect((error as ExportRefusedError).code).toBe("export_mesh_too_dense");
  });
});

describe("exportPartFlatPatternDxf", () => {
  it("streams the cut path and reads the server filename", async () => {
    const client = clientReturning(
      new Response("  0\nSECTION", {
        status: 200,
        headers: {
          "Content-Type": "image/vnd.dxf",
          "Content-Disposition": 'attachment; filename="l-bracket-flat.dxf"',
        },
      }),
    );
    const file = await exportPartFlatPatternDxf(PART_ID, client);
    expect(file.filename).toBe("l-bracket-flat.dxf");
    expect(await file.blob.text()).toBe("  0\nSECTION");
  });

  it("explains WHY a non-sheet-metal part cannot be cut", async () => {
    // The gateway's typed refusal has to reach the user as a sentence about
    // their part, not "request failed": the fix is one click away (add a base
    // flange), and an error that does not say so sends them hunting.
    const client = clientReturning(
      new Response(
        JSON.stringify({
          error: {
            code: "flat_pattern_not_sheet_metal",
            message: "no pattern",
          },
        }),
        { status: 422, headers: { "Content-Type": "application/json" } },
      ),
    );
    await expect(exportPartFlatPatternDxf(PART_ID, client)).rejects.toThrow(
      /sheet-metal base flange/,
    );
  });

  it.each([
    ["unfold_cutout", "A cut crosses a bend.", 422, /^A cut crosses a bend\.$/],
    ["upstream_timeout", "timed out", 504, /Try again/],
  ])(
    "says what stopped sheet metal from unfolding: %s",
    async (code, message, status, said) => {
      const client = clientReturning(
        new Response(JSON.stringify({ error: { code, message } }), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
      );
      await expect(exportPartFlatPatternDxf(PART_ID, client)).rejects.toThrow(
        said,
      );
    },
  );
});
