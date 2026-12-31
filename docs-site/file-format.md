---
title: "The .loft file: an open format for parametric CAD parts"
description: A .loft file is a zip with the part's whole feature tree as JSON and its shape as STEP. What is in one, how to read it without Loft, and what it does not hold.
---

# The .loft file

A `.loft` file is one part, with every step still editable. It is an ordinary zip of
JSON and STEP, so you can read it without Loft.

## Save one and open it

1. In a part, click its name at the top, then **Save a .loft copy**.
2. On the first page, click **Open .loft** and choose the file.

You get a new part with the same steps. The old one does not change.

## Look inside

This is the imported plate from [Import and export](./import-export.md):

```bash
unzip -l bought-plate.loft
```

```text
  Length      Date    Time    Name
---------  ---------- -----   ----
     1195  1980-01-01 00:00   manifest.json
     3542  1980-01-01 00:00   tree.json
    46695  1980-01-01 00:00   blobs/sha256-8e88….step
    68395  1980-01-01 00:00   cache/body.step
```

- `manifest.json` says what the file is, and has a checksum for everything in it.
- `tree.json` is the part: its steps, sizes, parameters and materials.
- `blobs/` holds each STEP file that was imported into the part.
- `cache/body.step` is the finished shape. **Any CAD program can open it**, even if
  Loft is gone.

The dates are fixed on purpose: the same part from the same Loft gives the same
bytes, so you can compare two files or keep them in git. Named versions of the part,
if it has any, are in `versions/`.

In Python, [the `loft` package](./python.md) reads one without a server:

```python
import loft

archive = loft.open("bought-plate.loft")
print(archive.manifest.cache.properties.volume_mm3)  # 34301.71099412839
```

## What it does not hold

One part only: no assemblies, drawings, undo history or accounts. To keep all of
those, [back up the server](./server.md#back-it-up-first).

The [full specification](https://github.com/Overcastly-AI/3d-cad/blob/main/docs/FILE-FORMAT.md)
has every field.
