# Loft: open-source parametric CAD in the browser

[![ci](https://github.com/Overcastly-AI/3d-cad/actions/workflows/ci.yml/badge.svg)](https://github.com/Overcastly-AI/3d-cad/actions/workflows/ci.yml)
[![e2e](https://github.com/Overcastly-AI/3d-cad/actions/workflows/e2e.yml/badge.svg)](https://github.com/Overcastly-AI/3d-cad/actions/workflows/e2e.yml)
[![deploy-path](https://github.com/Overcastly-AI/3d-cad/actions/workflows/deploy-path.yml/badge.svg)](https://github.com/Overcastly-AI/3d-cad/actions/workflows/deploy-path.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

Loft is an open-source, self-hosted parametric 3D CAD program that you use in a
web browser: sketch, model, assemble and draw mechanical parts, then export
STEP, STL or DXF. It is an early alternative to Fusion 360, SolidWorks and
Onshape that runs on your own computer or server, with a Python API for CAD
scripting and an MIT license.

![A pillow block in Loft: the feature list on the left, the aluminum part in the
middle, its material, mass and size on the right, and the timeline along the
bottom](./docs/screenshots/realistic-materials/pillow-block.jpg)

_A 150 × 56 × 96 mm pillow block in aluminum 6061, built with ten features._

**Loft is pre-release.** There is no tagged version yet. Check important
dimensions, and keep a STEP copy of any part you depend on.

## What you can model

<!-- #region models -->

- **Parts.** Constrained sketches with dimensions and formulas, then extrude,
  revolve, sweep, loft, pipe, rib, hole, fillet, chamfer, shell, draft, pattern
  and mirror. Edit any earlier feature and the part rebuilds. A part can hold
  several bodies, and named parameters can drive its dimensions.
- **Holes and fasteners.** Simple, counterbored, countersunk and tapped holes,
  with drill points, blind, through or up to picked geometry.
  ISO metric screws, bolts, nuts and washers from M3 to M12.
- **Sheet metal.** Base flanges, edge flanges, hems and corner reliefs. Unfold
  to a flat pattern with a bend table, and export its outline and holes as DXF.
- **Assemblies.** Rigid, revolute, slider, cylindrical, planar and ball joints
  with limits, plus mates, sub-assemblies, patterns, mirrored components,
  interference checks and a bill of materials.
- **Drawings.** Standard, isometric, section and flat-pattern views, with
  dimensions, tolerances, hole callouts, notes, a parts list and a title block.
  Export PDF, DXF or SVG.
- **Rendering.** A material sets a part's mass and its look, and Render makes a
  path-traced picture of a part or an assembly.
- **Import and export.** STEP in; STEP, STL, 3MF and GLB out. A part and its
  named versions also save to a documented [`.loft` file](./docs/FILE-FORMAT.md).
- **Add-ons.** House framing (walls, floors, roofs, stairs) and cabinets, with
  cut lists. They are off until you turn them on in Settings > Add-ons. See
  [Buildings](./docs/BUILDINGS.md).

<!-- #endregion models -->

## Run it

You need Docker with Compose 2.20 or later, and about 6 GB of disk. The first
build is slow, because it builds everything from source.

```bash
git clone https://github.com/Overcastly-AI/3d-cad.git
cd 3d-cad
cp .env.example .env      # then edit the passwords
docker compose up -d --build

# once: create the two databases' tables
docker compose run --rm gateway   alembic -c /app/migrations/alembic.ini upgrade head
docker compose run --rm documents alembic -c /app/migrations/alembic.ini upgrade head
```

Open **<http://localhost:8080>** and create an account. The account lives in
your own database. Then follow [Try Loft](./docs/TRY-LOFT.md) to make a first
part. The [quickstart](./docs/QUICKSTART.md) covers problems, and running Loft
without Docker.

## Script it in Python

The [`loft-script`](./packages/loft-script/README.md) package drives the same
server as the web app:

```python
import loft

with loft.connect("http://localhost:8000", token=TOKEN) as session:
    part = session.new_part("Bracket")

    sk = part.sketch(on="XY")
    sk.rect(40, 25)
    sk.solve()

    part.extrude(sk, 10)
    part.export("bracket.step")
```

It covers sketches, parameters, extrudes, sweeps, pipes and export, not yet
every tool in the app.

## How it compares

<!-- #region compare -->

**Choose Loft** if you want CAD that you host yourself, with no license fee, no
limit on private designs, and source code you can change. Once installed, the
whole stack can run air-gapped.

**Choose something else** if you depend on your CAD every day, or need CAM,
simulation or freeform surfaces. Loft has none of these.

- **Fusion 360 and SolidWorks** are mature commercial programs, and the safer
  choice for work you depend on today.
- **Onshape** also runs in a browser, and has surfacing and branching, with CAM
  and simulation from its Professional plan up. Its free plan is for
  non-commercial, public designs.
- **FreeCAD** is also open source, uses the same OCCT geometry kernel, and runs
  as a desktop program. It has CAM, finite element analysis and IGES. Loft is a
  web app with accounts and a server.

<!-- #endregion compare -->

Our own grades, area by area, are in the
[scorecard](./docs/VISION.md#daily-driver-scorecard).

### What is missing

<!-- #region missing -->

- CAM, simulation, freeform surfaces, IGES, and STEP files with no solid in them.
- Detail views in drawings, and flexible sub-assemblies.
- Automatic version history. You can save named versions of a part, but not of
  an assembly or a drawing, and an assembly always uses a part's latest state.
- Live editing by several people, and a server for AI agents (MCP).
- Speed on large parts. On 4 cores a 200-feature test part opens in 9.2 s on
  a quiet machine and about 12 s on a busy one. Editing one of its first
  features takes as long.

<!-- #endregion missing -->

The [roadmap](./docs/ROADMAP.md) says what comes next.

## Documentation

- [Operations](./docs/OPERATIONS.md): backup, upgrades, sizing and security
- [Buildings](./docs/BUILDINGS.md): the house framing add-on
- [File format](./docs/FILE-FORMAT.md): what is in a `.loft` file
- [Architecture](./docs/ARCHITECTURE.md): how the code fits together

## Contributing

Bug reports, ideas and pull requests are welcome. Start with
[CONTRIBUTING.md](./CONTRIBUTING.md). Report security problems privately, as
[SECURITY.md](./SECURITY.md) describes. The
[code of conduct](./CODE_OF_CONDUCT.md) applies to everyone. Most of the code is
written by [a team of AI agents](./.claude/README.md), under the same checks.

## License & attribution

[MIT](./LICENSE) © Overcastly AI. Built by
[Overcastly AI](https://overcastly.com).

This software makes use of facilities provided by the **Open CASCADE
Technology** software (LGPL-2.1 with the Open CASCADE exception), and uses
**planegcs** (LGPL-2.1-or-later), Python bindings for FreeCAD's PlaneGCS
solver, for sketch constraint solving. Only the `geometry` service links
these; the `gateway` and `documents` images contain no copyleft components.
Attribution and dual-license elections are in [`NOTICE`](./NOTICE); the full
redistribution analysis — what shipping a container image obliges us to do,
and what it obliges you to do if you republish one — is in
[`docs/LICENSING.md`](./docs/LICENSING.md).

Not affiliated with, endorsed by, or sponsored by any commercial CAD vendor.
SolidWorks, Fusion 360, Onshape, FreeCAD, and other product names mentioned in
the docs are trademarks of their respective owners, used for identification
and comparison only.
