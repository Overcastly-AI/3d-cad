set shell := ["bash", "-cu"]

# List recipes
default:
    @just --list

# Full dev stack via docker compose — needs a running docker daemon.
# db/redis/seaweedfs + gateway/documents/geometry + the web app, all with hot
# reload (the Python services via uvicorn --reload, the web app via the Vite
# dev server). The app is at http://localhost:${WEB_PORT:-8080}; the gateway's
# REST API is at :8000. Foreground; Ctrl-C then `just dev-down`.
dev:
    docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build

# Tear down the dev stack (keeps named volumes; add -v manually to wipe data)
dev-down:
    docker compose -f docker-compose.yml -f docker-compose.dev.yml down

# Probe /healthz + /readyz on all three services (compose or bare uvicorn).
# Usage: just smoke [base_port]
smoke base_port="8000":
    scripts/smoke-healthz.sh {{base_port}}

# Prove the documented self-host path on a real docker daemon: build + boot
# the BASE compose stack, migrate both schemas from the service images, then
# drive a real modeling round-trip over the published gateway port (register →
# part → sketch → extrude → evaluate → fetch the mesh → export STEP) and
# assert the internal services are unreachable. Same script CI runs
# (the `deploy-path` workflow). Tears the stack down; KEEP_STACK=1 to keep it.
compose-smoke:
    scripts/compose-smoke.sh

# What a BROWSER sees on the two published ports, against a stack that is
# ALREADY running (compose or `just dev`): the SPA entry document, the hashed
# bundle it names, a missing asset 404ing, a client-side route falling back,
# /api transparent to the gateway, and no CDN-loading /docs explorer. This is
# the last step of `just compose-smoke`; run it alone to check a live stack.
web-smoke:
    scripts/web-smoke.sh

# Prove those assertions can FAIL, with no Docker at all: stub servers that
# reproduce the serving rules, then one per defect. ~11s. Run it when editing
# web-smoke.sh — its only other exercise is CI, twenty minutes at a time.
web-smoke-selftest:
    scripts/web-smoke.sh --self-test

# Back up a RUNNING stack: pg_dump -Fc of both databases + a manifest carrying
# each one's alembic revision, exact per-table row counts and dump checksums.
# The object store is NOT included (it holds only derived, content-addressed
# meshes/drawing artifacts) — docs/OPERATIONS.md. Default destination:
# backups/loft-<UTC timestamp>/
backup dest="":
    scripts/backup.sh {{dest}}

# Restore a backup taken by `just backup`. Refuses (exit 3) if the backup came
# from a NEWER Loft than this one; migrates forward LOUDLY if it came from an
# older one; verifies the restored row counts against the manifest before
# declaring success. Add --force to overwrite non-empty databases.
restore dir *flags:
    scripts/restore.sh {{dir}} {{flags}}

# The proof: seed real data → back up → DESTROY every volume → boot from
# nothing → restore → re-evaluate the part and demand the same volume and the
# same content-addressed mesh id. Needs a docker daemon; CI runs the same
# script (the `deploy-path` workflow).
backup-drill:
    scripts/backup-restore-drill.sh

# Lint + typecheck: ruff (lint + format), pyright strict, eslint + prettier,
# and TS typecheck (tsc) across the pnpm workspace. The TS typecheck is here so
# a backend change that regenerates packages/ts-client and breaks a frontend
# type can't pass a builder's gate before pushing (caught only by CI otherwise).
lint:
    uv run ruff check .
    uv run ruff format --check .
    uv run pyright
    pnpm run lint
    pnpm -r --if-present run typecheck
    # ~4s, and it is here rather than only in CI so a dependency that drags in
    # GPL code fails at the moment somebody adds it — the OCP wheel proved that
    # "reviewers enforce the no-GPL rule" cannot work when the metadata lies.
    python3 scripts/check-licences.py --profile source-env
    # ~50ms, same reasoning: a COPY source excluded by .dockerignore resolves to
    # nothing and fails the image build, and the blocked registry puts that
    # failure out of local reach entirely — it surfaced only in `deploy-path`,
    # the slowest signal we have (2026-08-01, scripts/corresponding_source.py).
    # It now also asks the question the first check cannot: is every uv
    # workspace member in a service's dependency closure COPYed AT ALL? Adding
    # a package and wiring it into py-kit touches no Dockerfile, so nothing in
    # that diff suggests the image needs a line — `loft-wire` broke all three
    # images exactly that way on 2026-09-15, and layer 1 resolves happily
    # without it, so the obvious probe says everything is fine.
    python3 scripts/check-build-context.py --self-test
    python3 scripts/check-build-context.py
    # ~0.1s, no daemon. compose-verdict.sh is the last thing deploy-path says
    # and the job log is the only channel out of CI, so a verdict that inspects
    # NOTHING — SERVICES empty — printing "PASS, every step of this proof
    # completed" is the walks-nothing shape in the one file whose whole purpose
    # is legibility. It cannot turn a red job green, which is why it would never
    # be noticed. Unlike `web-smoke-selftest` this is cheap enough to live here,
    # and its docker stub means the branches are reachable despite the blocked
    # registry — otherwise nothing about this file is verifiable outside CI.
    bash scripts/compose-verdict.sh --self-test
    # ~60ms (mostly the PyYAML cross-check), same class of problem: a
    # concurrency expression cannot be exercised locally and only misbehaves
    # when two pushes land close together, so deploy-path.yml sat ref-keyed for
    # two weeks after ci/e2e were fixed, risking the only image-build evidence
    # a commit can have (CI-2, 2026-08-15). Asserts every push-triggered
    # workflow (ci.yml, and e2e.yml, which calls deploy-path.yml) agrees on the
    # per-commit push / per-ref PR shape.
    python3 scripts/check-workflow-concurrency.py --self-test
    python3 scripts/check-workflow-concurrency.py
    # ~40ms, and the same class again one level deeper: a context used where it
    # is not AVAILABLE is rejected by GitHub at run-creation, so the run exists
    # with `total_jobs: 0` and zero duration and the WHOLE FILE never executes.
    # A `runner.temp` expression in a job-level `env:` did exactly that to
    # deploy-path.yml on 2026-09-15 — taking down the jobs that were about to
    # prove an unrelated container fix — and it is invisible to every other
    # gate: valid YAML, no duplicate keys, correct job/step structure.
    # (NB the braces are spelled out in prose here on purpose: `just`
    # interpolates a doubled curly brace even inside a recipe comment.)
    python3 scripts/check-workflow-contexts.py --self-test
    python3 scripts/check-workflow-contexts.py
    # ~0.1s, the same class once more. A full lane dispatched with `-f sha=S`
    # posts its checks on the dispatched ref's TIP, so a plainly named
    # `full lane complete` would put a green check on a commit it never
    # tested. Holds the conditional verdict name, and that every checkout in
    # the lane takes the commit that name compares.
    python3 scripts/check-dispatch-verdict.py --self-test
    python3 scripts/check-dispatch-verdict.py
    # ~30ms, no browser and no daemon. Two questions nothing else can answer
    # cheaply. (a) Does deploy/docker/web/nginx.conf still have the shape
    # `scripts/dist-leg.sh` can serve natively? That leg is the ONLY thing that
    # ever loads the production bundle, and the registry block means the image
    # it imitates cannot be built here at all — so a config reshaped past the
    # renderer would silently take the browser gate offline. (b) Do the FOUR
    # separately-written copies of the Content-Security-Policy still agree?
    # They are transcribed rather than shared on purpose (a check that reads
    # the value out of the thing under test proves only that it equals itself),
    # and the price of that is drift, which this refuses — including the case
    # where an extraction finds NOTHING, since four empty copies agree
    # perfectly.
    python3 scripts/render-web-nginx.py --self-test
    python3 scripts/render-web-nginx.py --check-only
    # ~900ms for both, over 877 tracked source files. Closes the class that put
    # a stopped agent's mutation-test constant into product code on 2026-08-14:
    # a `// <marker>: always 0` in apps/web/e2e/diagnostics.ts survived lint,
    # pyright and 1598 unit tests, because the only gate that could see it was
    # the e2e — and the e2e was the gate that got skipped. It then failed on
    # every commit for the next ten (docs/RETRO.md §4b). It flags markers that
    # LABEL code, never the word in prose: the four legitimate mentions in
    # apps/web/e2e/** must keep passing, and the self-test is what proves both
    # halves still hold.
    python3 scripts/check-mutation-markers.py --self-test
    python3 scripts/check-mutation-markers.py
    # ~0.9s over 429 scanned files. A Tailwind utility outside the CLOSED token
    # scales emits no rule at all — no warning, no build error — so the element
    # gets no style and measures ZERO. `w-32` on a progress bed (spacing is
    # closed at 12) was the third zero-area defect of 2026-08-27/28 and the only
    # one a static check can catch. The sibling vitest guard
    # (apps/web/src/test/tailwindUtilities.test.ts) compiles through the real
    # Tailwind and stays authoritative; this runs at LINT time, where the class
    # is still on screen, and additionally reads interpolated template literals,
    # which that guard's literal regex cannot match at all.
    python3 scripts/check-tailwind-scale.py --self-test
    python3 scripts/check-tailwind-scale.py
    # ~2.3s over 147 backend + 314 web source files. "The whole stack can run
    # air-gapped" (README.md) is a load-bearing sales claim that NOTHING graded
    # until AIRGAP-1 measured it false: every service's `/docs` sourced
    # swagger-ui from cdn.jsdelivr.net and `/redoc` pulled fonts.googleapis.com,
    # on the ONE port a self-hoster publishes. No test could have caught it —
    # the URLs live inside the fastapi package, so only a structural check on
    # our FastAPI(...) call can see them. Six surfaces, each with a count floor,
    # because a gate that examines nothing passes vacuously (the lesson
    # check-build-context.py's "0 COPY source(s)" taught).
    python3 scripts/check-air-gap.py --self-test
    python3 scripts/check-air-gap.py
    # ~150ms. check-flow-cost.py reads the e2e suite as a transcript of real
    # gestures and is what the redesign loop steers by, so a silent zero in it
    # would aim a whole wave at the wrong surface. Its self-test found three
    # such zeros before it shipped (a destructuring brace, a TypeScript object
    # literal parameter type, and test.describe double-counting) and carries
    # negative controls so the drag-collapse and typed-param rules fail loudly
    # if they ever stop doing anything.
    python3 scripts/check-flow-cost.py --self-test
    # ~30ms. The verdict block scripts/e2e.sh ends with is the ONLY readable
    # channel into a red CI shard — `get_job_logs` returns a tail and artifact
    # download is policy-denied here — so a summariser that emits nothing on an
    # unfamiliar report shape leaves a red exactly as unreadable as it was
    # before it existed. Its self-test proves the empty-summary guard FIRES
    # (negative control: strip the failures out of a red report and it must go
    # red) and stays quiet on an ordinary red. Same reasoning as its five
    # neighbours: a gate that cannot fail is not a gate.
    python3 scripts/e2e-verdict.py --self-test
    # ~0.2s + ~1.5s, CI-VERDICT-HANG-1. The class: an e2e job whose LOG says
    # one thing and whose RESULT says another, or that hangs after it has
    # already said it. (a) The workflows' last step must end on job.status and
    # exit 0 only on success: the sweep proves no other status/verdict pair
    # exits 0 or ends on GREEN, and a mutant that ignores job.status fails 14
    # of its checks. (b) e2e.sh's teardown must be bounded and run before the
    # verdict: it reproduces the old kill-then-wait hang on a SIGTERM-ignoring
    # fixture, then proves the new one SIGKILLs it (and an orphanable
    # grandchild) inside the bound, with a negative control that escalates
    # nothing. Neither path can be exercised here otherwise: (a) runs only on a
    # runner and (b) only when a service misbehaves.
    scripts/e2e-job-verdict.sh --self-test
    scripts/e2e-teardown.sh --self-test
    # ~50ms. e2e-shard-plan.py decides WHICH specs each CI shard runs, so a
    # defect in it is a coverage hole rather than a wrong number — the highest
    # stakes of the three e2e self-tests. It pins GATE-1 by name (a spec absent
    # from the duration manifest must still be assigned to exactly one shard,
    # weighted as the HEAVIEST file rather than the lightest) and carries the
    # negative control for the pattern anchoring: a bare `mirror\.spec\.ts$`
    # also selects sketch-mirror.spec.ts, and there are four such
    # basename-suffix pairs in the suite today, so an unanchored pattern would
    # run four files twice and leave four shards short. It also checks the
    # per-commit smoke list (ci.yml `e2e smoke`): every entry is a real,
    # measured spec file and the set is inside its time budget, because a
    # renamed smoke spec is a filter Playwright drops without a word.
    python3 scripts/e2e-shard-plan.py --self-test
    # ~60ms. pytest_shards.py decides which pytest FILES each ci.yml shard
    # runs, so a defect in it is a coverage hole behind green jobs. Its
    # self-test proves the packing places every discovered file exactly once
    # (manifest or not), that the reconcile refuses a missing shard, a test
    # run twice or by nobody, and shards that collected different suites, and
    # that ci.yml's matrix, its `/N` and `--expect-shards` still agree: the
    # one drift `pytest complete` would only report after a full CI run.
    python3 scripts/pytest_shards.py --self-test
    # ~0.3s. The drill's build retry, graded against canned daemon output:
    # the one BuildKit EOF retries once; nothing else ever does.
    bash scripts/compose-build-retry.sh --self-test
    # ~0.3s + ~1.6s, FILE-SIZE-RATCHET. Every commit adds a few lines to the
    # file the change lives in, because that is always the cheapest edit, and
    # nothing pushed back: PartPage.tsx reached 6,502 lines that way. No .py,
    # .ts or .tsx file may pass 1,500 lines, and the files already over it
    # (scripts/file-size-allowlist.json) may not grow by one. An entry above
    # its file's real size also fails, so a split must lower or drop it in the
    # same commit (`--tighten`) and the list only shrinks.
    python3 scripts/check-file-size.py --self-test
    python3 scripts/check-file-size.py
    # ~5s. American English in everything people read: the app's strings, the
    # services' messages, the API descriptions and the docs. Stored keys keep
    # their spelling (scripts/spelling-allowlist.json holds the rest).
    python3 scripts/check-spelling.py --self-test
    python3 scripts/check-spelling.py
    # vendor/planegcs is the PyPI sdist plus vendor/planegcs-loft.patch and
    # nothing else (SKETCH-SOLVE-HEAP-ORDER; the LGPL source offer depends on it).
    python3 scripts/check-vendored-planegcs.py --self-test
    python3 scripts/check-vendored-planegcs.py

# Unit tests: pytest across the uv workspace + vitest via pnpm (recursive)
test:
    uv run pytest
    pnpm run test

# Detailed geometry performance timings (opt-in tier 2 of the perf suite).
# Runs the `benchmark`-marked detailed run (median/p95 per real operation) and
# prints the markdown table for docs/GEOMETRY-QA.md. The generous CI tripwires
# (tier 1) run in the DEFAULT `just test`; this is the human-watched detail and
# is NOT a CI gate. `-s` surfaces the printed table.
bench:
    uv run pytest services/geometry/tests/test_benchmarks.py -m benchmark -s -p no:cacheprovider

# The REAL-PART GAUNTLET (docs/GEOMETRY-QA.md) — the bar this project is graded
# against, as opposed to the bar it sets itself. Two legs that fail differently:
# a genuinely foreign STEP part (import / tessellation / round-trip / mass
# properties at 160–10 665 faces) and a deep parametric tree (rebuild depth,
# incremental edit) that an imported B-rep with no history cannot test at all.
#
# NOT a CI gate and must not become one. It is ~25 min, it needs egress to fetch
# its fixtures, and a timing gate on a shared runner is a false-red machine
# (docs/PERF.md's standing rule). `--json` makes it adoptable by a nightly job.
# The fixtures are FETCHED, never committed: every one of them is third-party
# CAD this MIT repo may not redistribute — see goldens-gauntlet/fixtures.json.
gauntlet:
    uv run python scripts/gauntlet.py

# Regenerate OpenAPI contracts (pydantic → packages/contracts) + typed TS
# client (packages/ts-client) + the Python client's gateway operation table
# (packages/loft-script/src/loft/_operations.py). All three are committed; CI
# fails on drift.
#
# The Python step emits ROUTES ONLY, not types — see the header of
# scripts/gen-py-operations.py for why generating Python DTOs out of an OpenAPI
# document generated out of Python DTOs would be a lossy round trip. Step 2 and
# step 3 both read the contracts step 1 wrote, so one `just gen` cannot leave
# the three layers describing different source.
gen:
    uv run scripts/gen-contracts.py
    node scripts/gen-ts-client.mjs
    uv run scripts/gen-py-operations.py

# Drift check (CI calls this): regenerate into a tempdir and diff against the
# committed output — non-zero on drift, never dirties the working tree.
gen-check:
    scripts/gen-check.sh

# What CI will see: regenerate from the tree your NEXT COMMIT would have (the
# git index), not from the working tree. Run this instead of `gen-check` before
# committing a schema change while other agents are editing schemas — the
# default mode's input is whatever is on disk, so it cannot see that your
# generated output captured somebody else's uncommitted work.
gen-verify:
    scripts/gen-check.sh --from-index

# Licence gate over the BINARIES in the local venv — not wheel metadata, which
# declared Apache-2.0 while the OCP wheel shipped a GPL-2.0 library
# (docs/LICENSING.md §4). Every loose .so must be classified with a written
# reason; a new vendored library from an OCP/OCCT bump fails until someone
# looks at it. No docker daemon needed.
licences:
    python3 scripts/check-licences.py --profile source-env

# Prove the gate can FAIL. Runs it against the real, unstripped GPL library
# (must fail, naming libjbig), then applies the production strip script and
# runs it again (must pass). A gate nobody has watched fail is not a gate.
licence-selftest:
    python3 scripts/check-licences.py --self-test

# Build the mirrored corresponding-source bundle for the LGPL components we
# redistribute (OCCT, planegcs, LibRaw) — LGPL-2.1 §6(d) wants source from the
# same place as the object code, and a link to a third party who may retire a
# URL is the weak reading. Verifies the shipped versions first, verifies every
# download against deploy/licenses/corresponding-source.json, and writes
# dist/corresponding-source/. It does NOT publish: attaching a release asset is
# a human decision. Release procedure: docs/LICENSING.md §7.
corresponding-source release="dev":
    python3 scripts/fetch-corresponding-source.py --release {{release}}

# Same, but write freshly computed digests (and the resolved git commit) back
# into the manifest. Only for a version bump — REVIEW THE DIFF before
# committing; an unreviewed digest attests to nothing.
corresponding-source-record release="dev":
    python3 scripts/fetch-corresponding-source.py --release {{release}} --record

# End-to-end gate: geometry gates (goldens + STEP round-trip), then the
# Playwright suite for @loft/web. Boots geometry (:8002) + gateway (:8000)
# itself (background uvicorn, PID-tracked, cleaned up on exit); E2E_REUSE=1
# tests the ones already up. Playwright starts/reuses the Vite dev server.
e2e:
    scripts/e2e.sh

# Just the BROWSER leg — the same command the full lane's shards run, minus the
# shard flag. Use it to reproduce a red CI shard locally: pass the shard
# through and you run exactly what that job ran, e.g.
#     just e2e-web --shard=3/4
# The geometry leg is skipped because `just test` (and CI's `pytest` shards)
# already runs the whole geometry suite. MEASURED 352 tests in 50.6 min under
# load (nearer 30 quiet); one shard is a quarter of that. Narrow it further
# with a file: `just e2e-web e2e/measure.spec.ts`.
e2e-web *args:
    scripts/e2e.sh --web-only -- {{args}}

# The per-commit SMOKE — exactly what ci.yml's `e2e smoke` job runs: the five
# specs of the sketch -> extrude -> save -> reload journey (SMOKE_SPECS in
# scripts/e2e-shard-plan.py, which says why each is there). 17 tests, ~3 min
# on the dev container including the stack boot. The full suite is `e2e-web`,
# and in CI it is the full lane (e2e.yml), which runs before a merge to main.
e2e-smoke *args:
    scripts/e2e.sh --web-only -- --smoke --forbid-only {{args}}

# THE BUILT-BUNDLE LEG — `vite build` output served through the REAL production
# nginx config, in a real browser. Everything above drives the Vite DEV server,
# which means two things that only ship to users had never been exercised: the
# Content-Security-Policy (the dev server emits none, and a policy that blocks
# a worker, a blob: URL or an inlined font is a total failure that ships green),
# and rollup's module graph (three@0.185.1 ships a dual ESM/CJS build, so
# `instanceof PerspectiveCamera` is false for a real camera whenever both
# records reach one graph — already true under vitest).
#
# Needs nginx on PATH: apt-get install -y --no-install-recommends nginx-light.
# ~15s to build plus ~20s of browser. Runs in CI as e2e.yml's `dist-bundle`.
dist-leg *args:
    scripts/dist-leg.sh {{args}}
