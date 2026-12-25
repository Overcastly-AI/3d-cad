# Draft backlog items: Agents

For the "Agents" heading in `docs/BACKLOG.md`, ranked. Evidence is in
[`README.md`](README.md) and [`logs/`](logs/): one model family, six briefs.

- [ ] **DUPLICATE-NESTED-UUIDS** (backend-builder; blocking, now a note):
      Duplicate leaves the source part's ids inside nested face names. A
      shelled box with a hole in its inside floor goes from 15,526.867 to
      15,552.000 mm³ with `subshape_unresolved` before any edit; a `.loft` copy
      loses picked edges at its next edit. _Accept:_
      `docs/design/agents/probes/duplicate_repro.py` prints the same volume and
      no errors three times, and a rib-root fillet on a duplicate and on a
      `.loft` copy keeps its 8 rounds when the wall goes from 2 to 3 mm.
- [ ] **AGENT-CHECK** (kernel-architect, backend-builder): after a change,
      report what changed and what looks wrong. Loft said "ok" to 8 lost
      rounds, a hole broken out of an end face and a 0.12 mm web; a prototype
      caught all three, with 1 false alarm in 3 good edits. _Accept:_ those
      three edits each return a named warning through loft-script with the
      feature and the size in mm, and the three good edits return none.
- [ ] **SCRIPT-ASSEMBLY-CALLS** (backend-builder): loft-script refuses assembly
      evaluate and interference with `ContractMismatch`, because the contract
      says `EvaluateAssemblyRequest-Input`. _Accept:_ a loft-script test
      evaluates a bolted plate and block and gets 0 clashes with M6x25 and 2
      with M6x30.
- [ ] **AGENT-DESCRIBE** (backend-builder): one short text for a part: size,
      parameters, features, named faces, plane directions, warnings. The
      bracket's tree and overlay are 101,856 characters; a prototype needed
      1,865. An unstated XZ normal (-Y) put a plate on the wrong side.
      _Accept:_ the bracket describes in under 3,000 characters, with every
      feature value, every face name and each sketch plane's normal.
- [ ] **SCRIPT-VERBS** (backend-builder; after AGENT-DESCRIBE): typed
      loft-script verbs for hole, fillet, chamfer, shell, pattern, mirror,
      revolve, undo and mates, picking faces and edges by exact name or rule.
      All three builds needed hand-built wire types. Over five edits 124 of 129
      faces were found again by name, 59 by coordinates. _Accept:_ briefs A, C
      and D are scripted without importing `loft_wire` or typing a face
      coordinate; an ambiguous name is refused with the candidates listed.
- [ ] **ERRORS-WITH-A-WAY-OUT** (kernel-architect): 2 of 6 numeric-limit errors
      gave a working value; finding a fillet's limit took 7 calls. _Accept:_
      too-large fillet, chamfer and shell and a too-deep hole return a value
      that works when used, and `join_off_body` gives the gap and its direction.
- [ ] **AGENT-DRAFTS** (backend-builder, frontend-builder; after
      DUPLICATE-NESTED-UUIDS and AGENT-CHECK): several changes apply to a draft
      as one step, all or nothing; a person sees the difference and accepts or
      discards. Two of three builds left debris after a failed step. _Accept:_
      a failed batch leaves the tree version unchanged; accept makes one
      restorable version; discard leaves nothing.
- [ ] **MCP-SERVER** (backend-builder; replaces the item in Next; after the
      first five): the README's ten tools, with revocable, expiring keys scoped
      to read, draft, accept or export, and names returned as data. Fusion and
      Onshape already offer servers. _Accept:_ 15 scored tasks run from one
      command with no silent failure in three runs; a revoked key fails on its
      next call; a read key cannot write; a part named with an instruction to
      delete others cannot cause a delete under the default key.

Weaker ideas, not proposed yet:

- Labeled set-view renders: promising in one paper, not tested here.
- Shared selection and highlight between a person and an agent: not tested.
- Few large against many small tools: not tested; ten is a judgment.
- Warn when a fixed offset plane stops touching the floor it was drawn on: seen once.
- Suggest the nearest parameter name (`width` for `Width`): one probe.
- Interference says how much too long a screw is: seen once.
- The browser names a hole's edge by a rim point, not its center: minor.
