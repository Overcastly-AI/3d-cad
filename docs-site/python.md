---
title: Python CAD scripting
description: Script parametric CAD in Python with Loft, which is open source. Build a part, drive it with parameters, read its volume and export STEP files in a loop.
---

# Python CAD scripting

The `loft` package builds and changes parts on your Loft server. A part made by a
script opens in the browser like any other, and a script can open a part that you
drew by hand.

## Install it

It needs Python 3.12 or later, and installs from the folder where you
[cloned Loft](./install.md):

```bash
python3 -m venv cad
. cad/bin/activate
pip install ./packages/loft-wire ./packages/loft-script
```

Set the address and your Loft account. A script talks to port 8000, not to the web
page's 8080:

```bash
export LOFT_URL=http://localhost:8000
export LOFT_EMAIL=you@example.com
export LOFT_PASSWORD=your-password
```

## One plate, three sizes

```python
import os

import loft

with loft.connect(
    os.environ["LOFT_URL"],
    email=os.environ["LOFT_EMAIL"],
    password=os.environ["LOFT_PASSWORD"],
) as session:
    part = session.new_part("Link plate (Python)")
    part.set_parameter("width", "80")
    part.set_parameter("depth", "40")

    sketch = part.sketch(on="XY")
    sketch.rect("width", "depth", center=True)
    part.extrude(sketch, 12)

    holes = part.sketch(on="XY", name="Holes")
    holes.circle((-25, 0), diameter=10)
    holes.circle((25, 0), diameter=10)
    part.extrude(holes, 12, operation="cut")

    for width in (80, 100, 120):
        part.set_parameter("width", str(width))
        print(width, round(part.mass_properties().volume, 2))
        part.export(f"plate-{width}.step")
```

It prints the volumes in mm³ and saves three STEP files:

```text
80 36515.04
100 46115.04
120 55715.04
```

- Lengths are in millimeters.
- Two parts cannot have the same name. To run the script again, delete the first part
  or change the name.
- Where a size goes, you can write a number, or a formula as text:
  `"width / 2"`.
- The ending of the file name sets the format: `.step`, `.stl`, `.3mf` or `.glb`.

## When something is wrong

Every error is a `loft.LoftError` with a short, fixed `code`:

```python
try:
    part.set_parameter("depth", "widht / 2")
except loft.LoftError as error:
    print(error.code)  # expression_unknown_name
```

## What it covers

Sketches with constraints and dimensions, parameters, extrude, sweep, pipe,
planes, named versions, `.loft` files, and export of parts and assemblies.

It has no commands for the other part features, sheet metal, building assemblies,
or drawings. Use the app for those. The
[package's README](https://github.com/Overcastly-AI/3d-cad/blob/main/packages/loft-script/README.md)
lists every command.
