# How agents can do better in Loft

Researched 2026-12-25. **Measured** means I ran it on a local stack; **read**
means a cited source; **opinion** is mine. The sample is small: one model
family and one run each of three builds and three edits (a seventh brief, a
snap-lid enclosure, was written but not built). The agent leaned on reading
Loft's source, which most customers' agents will not have open. Logs, step by step, are in [`logs/`](logs/);
prototypes are in [`probes/`](probes/).

## What I tried (measured)

| Brief | Steps | Result, checked by hand calculation |
| --- | --- | --- |
| A: L-bracket, holes, slots, fillets | 7 | Volume matches; STEP re-read matches |
| C: stepped shaft with keyway | 3 | Volume and keyway match; one failed call |
| D: plate bolted to a block, two screws, clash check | 7 | Correct, but the clash check needed raw HTTP |
| E: three edits ("wall 1 mm thicker", "move the holes", "20% lighter") | 16 | All reached, after two results that were wrong and reported "ok" |
| A again in the browser, without slots | 20 | Volume matches; about three times the steps |

**Building new parts mostly worked. Editing is where it went wrong, quietly.**
A 100-task FreeCAD benchmark sees the same split: 41.5% of create-and-edit
trials score zero against 22.6% of creation trials ([Parametric CAD Bench
v3][pcb], read). In [neuralCAD-Edit][nce] the best model's edits were accepted
25% of the time against 78% for human experts (read).

## What goes wrong, worst first

1. **"Ok" does not mean right** (2 of 3 edits, and once when provoked; measured). Thickening a
   wall dropped 8 rib-root rounds; the only sign was a `rule_no_edges` warning
   that loft-script never shows. Cutting weight by 20% hit the number exactly
   and left 0.12 mm of metal beside a hole. When I deliberately pushed a hole
   out through an end face (wall -0.5 mm), every feature still said "ok".
2. **A copy is not the same part** (measured, a bug). Duplicate a box with a
   shell and a hole in its inside floor: 15,526.867 mm³ becomes 15,552.000, the
   hole gone, before any edit. [Repro](probes/duplicate_repro.py). A `.loft`
   copy starts correct but can lose picked edges at the next edit. The rounds
   lost in item 1 came from my own re-seeded part; Loft's Duplicate and
   `.loft` copy then lost them the same way. "Work on a copy" depends on this.
3. **The script API stops before most features** (3 of 3 builds, measured).
   There is no typed verb for hole, fillet, chamfer, shell, pattern, mirror,
   revolve, mates, interference or undo. I read about 150 KB of wire types to
   hand-build them. loft-script cannot evaluate or clash-check an assembly at
   all: it refuses both calls with `ContractMismatch`, because the contract
   names the body `EvaluateAssemblyRequest-Input`.
4. **Directions are guessed** (1 of 3 builds, measured). Nothing in loft-script
   says that the XZ plane's normal is -Y. My upright landed 60 mm on the wrong
   side, and the error said it did not touch the body, not where it was.
5. **Errors explain but rarely give the way out** (15 deliberate mistakes,
   measured). 14 were reported in clear English; the silent one was a hole half
   off an edge. Only 2 of 6 numeric-limit errors gave a working value.
6. **Seeing the part is expensive** (7 parts, measured). The tree and overlay
   of the bracket are 101,856 characters. A plain description with the same
   feature values and face names is 1,865, about 55 times smaller.
7. **A failed step leaves debris** (2 of 3 builds, measured): a stray sketch
   once, half-made parts once.

The browser was better at two things worth copying: a live preview shows the
direction before you commit, and the Hole dialog states its own axes and "On
solid material". Its picks are named by index and coordinates, not intent.

## The smallest set of changes

| Order | Change | Expected effect | Size | Touches |
| --- | --- | --- | --- | --- |
| 1 | Fix Duplicate and `.loft` face names | Copies equal originals; makes drafts safe | S-M | documents |
| 2 | `describe` and `check` | Caught 3 of 3 problems Loft called "ok", with 1 false alarm in 3 good edits (measured on a prototype) | M | geometry, loft-script |
| 3 | Typed verbs that take names | 124 of 129 faces found again by name after five edits, 59 by coordinates (measured) | M-L | loft-script |
| 4 | Draft, diff, accept or discard | Wrong edits never reach the part; no debris (opinion) | M | documents, loft-script, web |
| 5 | Errors carry the limit and the location | One call, not seven: I bisected a fillet limit in 7 tries, 5.4 s (measured) | M | geometry |

The names already exist: 125 of 127 faces carry one such as "Base end", and
120 are unique (measured). Matching must be exact: "end of Base" as a loose
search also hits the fillet next to it. One paper reports 82.5% of edit scripts
parsing when geometry is referenced by feature name against 58.4% for
CadQuery ([LLM4CAD-Editor][l4c], read; its model was trained on the former).

**Held up:** intent names, checks after each change, compact text, dry run.
The fastener edit preview, which stores nothing, is already a good dry run.
**Not tested:** labeled renders, shared pointing, few against many tools. One
study's agents improved with a text blueprint plus 21 rendered views (overlap
0.444 to 0.592), but it does not separate the two ([FEA feedback][fea], read).
**Dropped:** sending the raw overlay, and coordinates as the main way to pick.

## The MCP server: first tool list (opinion, from the above)

Ten tools over loft-script, no arbitrary code. Every result is short text plus
structured data; every write names the version it was based on.

| Tool | Inputs | Output |
| --- | --- | --- |
| `list_documents` | folder, search | ids, names, kinds |
| `describe` | document, detail | size, mass, parameters, features, named faces, plane directions, warnings |
| `find` | part, name or rule | exact names with position and normal, or the near misses |
| `measure` | two names, or one | distance, angle, radius, wall thickness |
| `open_draft` | document | a draft id; the original is untouched |
| `change` | draft, list of typed operations | all or nothing: check report, or an error with the limit and location |
| `check` | draft or document, rules | volume and face changes, lost features, thin walls, breakouts, clashes |
| `render` | document, set view | PNG with face names |
| `finish_draft` | draft, submit or discard | a request for the person to accept |
| `export` | document, format | file handle |

```text
> describe(part="Housing")
  120 x 80 x 35 mm. Shell1 thickness 2. Fillet1 rounds 8 rib roots. [...]
> open_draft(part="Housing")                       -> draft d1
> change(d1, [{set: "Shell1.thickness", to: "3 mm"}])
  ok. volume +37%. LOST: 8 rounds from Fillet1 (its edges were not found).
> change(d1, [{set: "Fillet1.edges", to: {between: ["Ribs", "Shell1"]}}])
  ok. 8 rounds back. NOTE: ribs stand 1 mm less proud; Datum1 is fixed at z=2.
> finish_draft(d1, "submit")                       -> waiting for the person
```

The session is illustrative; the problems in it are the ones I hit in brief E1.

## Security model

- **Whose rights.** The agent acts as one person and never exceeds them. Today
  the only credential I found is the person's own session token (one hour,
  refreshable), which can do everything they can. There are no API keys.
- **Keys.** Add keys that are stored hashed, expire, can be revoked at once,
  and carry a scope: read, draft, accept or export, on named folders. Default
  to read and draft. The MCP guidance says a server must not accept tokens not
  issued for it, and warns against catch-all scopes ([MCP security][mcp], read).
- **Limits.** Per-key rate, rebuild time and document count. Compute limits
  apply today only when rate limiting is configured.
- **Prompt injection.** Loft accepted a part name, a sketch name and a
  parameter comment containing instructions and returned them word for word
  (measured, [log](logs/injection-names.txt); I did not test whether an agent
  obeys). Names from STEP and `.loft` files are the same risk (opinion).
  Return them as quoted data fields, never in tool descriptions. That is not
  enough alone, so accept, delete, share and export need the person or an
  explicit scope.
- **Record.** Log each change with its key, and make each accepted draft one
  restorable version.

## How to measure progress

Keep 15 tasks in the repository: 5 builds, 7 edits, 2 assemblies and 1 part
whose names contain instructions. Weight edits, since they fail most. Run each
three times per release with a pinned model, against a fresh stack. Score by
program, never by a model: neuralCAD-Edit found that a model judge overrated
model edits (read).

- **Pass:** volume within 0.1%, hole positions and radii right, no unrequested
  face change, minimum wall kept, STEP re-reads as valid.
- **Also record:** silent failures (the agent says done, the score says no),
  calls, failed calls, characters returned.
- **Baseline:** these runs had 2 wrong results reported "ok" in 3 edits (one
  on my re-seeded part). Aim for zero silent failures before raising the pass rate.

## What competitors offer today

`docs/VISION.md` says agent access "is the one gap no incumbent can answer."
**That is no longer true.**

- **Autodesk Fusion:** a [local desktop server and a cloud data server][adsk],
  introduced in [May][adsk-local] and [July][adsk-data] 2026 (dates from search
  results), and [Fusion Compute][adsk-compute], which runs Fusion in the cloud
  for agents, in public beta (post dated 2026-09-30). Its default mode
  [runs scripts the agent writes][adsk-tools]; it needs a Fusion license.
- **Onshape:** a [FeatureScript server][ons], 2026-08-11, in early access, plus
  a [metadata server][ons-list]; drawings and rendering are "coming soon".
- **SolidWorks:** built-in assistants, [LEO in beta][sw], 2026-04-13. I found no
  vendor server for outside agents.
- **Blender:** an official server, 2026-04-27, that runs model-written code
  "without any guards" ([a competing vendor's post][bl]). **FreeCAD:** I found
  [community servers][fc] only.

Suggested wording: "Fusion and Onshape already offer agent access. Loft's is
self-hosted, free and open, and checks the geometry after every change." The
last part is not true until change 2 ships. I did not try any competitor's
server, so whether they catch silent failures is unknown.

[pcb]: https://arxiv.org/abs/2611.02659
[nce]: https://arxiv.org/abs/2604.16170
[l4c]: https://arxiv.org/abs/2606.20607
[fea]: https://arxiv.org/abs/2605.17448
[mcp]: https://modelcontextprotocol.io/specification/latest/basic/security_best_practices
[adsk]: https://help.autodesk.com/cloudhelp/ENU/Fusion-MCP/files/FMCP-OVERVIEW.htm
[adsk-local]: https://www.autodesk.com/products/fusion-360/blog/introducing-the-fusion-mcp-opening-fusion-to-ai-powered-workflows/
[adsk-data]: https://www.autodesk.com/products/fusion-360/blog/introducing-the-autodesk-fusion-data-mcp-server/
[adsk-compute]: https://blog.autodesk.io/fusion-compute-mcp-server/
[adsk-tools]: https://help.autodesk.com/cloudhelp/ENU/ADSKMCP-FusionComputeMcp/files/fusioncomputemcp_tools.html
[ons]: https://www.onshape.com/en/blog/featurescript-mcp-server-enables-text-code-cad
[ons-list]: https://www.onshape.com/es/features/mcp-servers
[sw]: https://blogs.solidworks.com/products/solidworks/meet-the-solidworks-ai-design-companions
[bl]: https://www.strayspark.studio/blog/official-blender-mcp-server-comparison-2026
[fc]: https://pypi.org/project/freecad-robust-mcp/
