# Quickstart

Get Loft running and model something. Two paths:

- **[Option A — Docker Compose](#option-a--docker-compose-self-hosting)**: the
  self-hosting path. Datastores included. Start here if you want to *use* Loft.
- **[Option B — container-free](#option-b--container-free-development)**: no
  Docker, no Postgres, no object store. Start here if you want to *develop* Loft.

Both end at the same place: a browser at a modeling viewport with a part in it.

> **Pre-release.** There are no tagged releases and no published images yet —
> you build from source either way. See
> [`docs/LICENSING.md`](./LICENSING.md) for why images aren't published yet and
> what has to be true before they are.

---

## Option A — Docker Compose (self-hosting)

<!-- #region compose -->

### What you need

- **Docker** with the Compose plugin, version 2.20 or later
  (`docker compose version` tells you).
- About 6 GB of disk.

Docker builds everything, so you do not need Python or Node. The first build is
slow, because it includes the OCCT geometry kernel. Later builds are cached.

### Start it

```bash
git clone https://github.com/Overcastly-AI/3d-cad.git
cd 3d-cad

cp .env.example .env
docker compose up -d --build
```

`.env` holds the settings. Its default passwords are public, so they are for
your own computer only. Before anyone else can reach the server, set
`LOFT_ENV=production`, a `JWT_SECRET` of at least 32 characters, and your own
`POSTGRES_PASSWORD` and `S3_SECRET_ACCESS_KEY`. Without them, Loft then refuses
to start.

### Create the tables

Do this once for each of the two databases. Running it again changes nothing.

```bash
docker compose run --rm gateway   alembic -c /app/migrations/alembic.ini upgrade head
docker compose run --rm documents alembic -c /app/migrations/alembic.ini upgrade head
```

### Open it

Open **<http://localhost:8080>** and click **Create account**. The account lives
in your own database, and Loft sends no email to check it. Next:
[make your first part](#your-first-part).

| Port                    | What it is                                       |
| ----------------------- | ------------------------------------------------ |
| `8080` (`WEB_PORT`)     | The app                                          |
| `8000` (`GATEWAY_PORT`) | The REST API, for scripts. A browser needs only 8080 |

If you open Loft from another computer over plain `http://`, you are signed out
after an hour. Behind HTTPS, or on `localhost`, a session lasts 24 hours from
your last use, up to 7 days. [Operations, section 7](./OPERATIONS.md#7-security-notes) covers
HTTPS.

### Stop it

```bash
docker compose down          # keeps your parts
docker compose down -v       # deletes your parts and accounts too
```

<!-- #endregion compose -->

### Check it

```bash
curl -fsS http://127.0.0.1:8000/healthz    # gateway
curl -fsS http://127.0.0.1:8000/readyz     # gateway + its upstreams
curl -fsS http://127.0.0.1:8080/healthz    # the web service itself
```

`just compose-smoke` proves the whole path, and CI runs the same script
([`deploy-path.yml`](../.github/workflows/deploy-path.yml)). Its last step,
`just web-smoke`, runs on its own against any live stack.

`documents` and `geometry` are reachable only inside the compose network. There
is no API explorer on either published port: `/docs` and `/redoc` are off because
they load JavaScript from a CDN, which would break an air-gapped install.
`/openapi.json` is served, so point a local explorer at it.

---

## Option B — container-free development

No Docker required. Documents and gateway use SQLite; geometry keeps meshes in
an in-process LRU cache; the rate limiter no-ops without Redis. This is how the
project is developed day to day.

### Prerequisites

- **Python 3.12** (see `.python-version`)
- **Node 22** + **pnpm 10** (pinned in `package.json` → `packageManager`)
- **[uv](https://docs.astral.sh/uv/)**
- **[just](https://just.systems/)** — `uv tool install rust-just`

### Install

```bash
git clone https://github.com/Overcastly-AI/3d-cad.git
cd 3d-cad
uv sync          # Python workspace (services + py-kit)
pnpm install     # TS workspace (web app + design + ts-client)
```

`uv sync` downloads the OCCT wheel. It is large; be patient the first time.

### Create the schemas

**Do not run alembic against SQLite** — the migrations render Postgres DDL
verbatim (`DEFAULT (now())`), which SQLite rejects at insert time. Use
SQLAlchemy's `create_all`, which renders dialect-correct DDL:

The database files live outside the repo so they can never dirty your working
tree (`scripts/e2e.sh` uses a `mktemp` directory for the same reason):

```bash
export LOFT_LOCAL="$HOME/.loft-local"
mkdir -p "$LOFT_LOCAL" && rm -f "$LOFT_LOCAL"/documents.db "$LOFT_LOCAL"/gateway.db

DOC_DSN="sqlite+aiosqlite:///$LOFT_LOCAL/documents.db" \
GW_DSN="sqlite+aiosqlite:///$LOFT_LOCAL/gateway.db" \
uv run python - <<'EOF'
import asyncio, os
from sqlalchemy.ext.asyncio import create_async_engine
from documents.db import Base as D
from gateway.db import Base as G
from py_kit.db import async_dsn

async def main():
    for url, base in ((os.environ["DOC_DSN"], D), (os.environ["GW_DSN"], G)):
        engine = create_async_engine(async_dsn(url))
        async with engine.begin() as conn:
            await conn.run_sync(base.metadata.create_all)
        await engine.dispose()
        print("schema created:", url.rsplit("/", 1)[-1])

asyncio.run(main())
EOF
```

`create_all` does **not** migrate. If you pulled changes and something fails
with `no such column`, delete the two `.db` files and re-run the block above.
Keep `LOFT_LOCAL` exported for the next step, or substitute the path inline.

### Start the three services

All three are required. The gateway proxies parts and feature trees to
`documents` and geometry work to `geometry`; without `documents` you get a
`503` on the very first request.

```bash
# geometry — keep --workers 1: the mesh LRU is per-process
uv run uvicorn geometry.main:app --host 127.0.0.1 --port 8002 --workers 1 &

POSTGRES_URL="sqlite+aiosqlite:///$LOFT_LOCAL/documents.db" \
  uv run uvicorn documents.main:app --host 127.0.0.1 --port 8001 &

LOFT_ENV=dev \
POSTGRES_URL="sqlite+aiosqlite:///$LOFT_LOCAL/gateway.db" \
GEOMETRY_URL=http://127.0.0.1:8002 \
DOCUMENTS_URL=http://127.0.0.1:8001 \
  uv run uvicorn gateway.main:app --host 127.0.0.1 --port 8000 &
```

`LOFT_ENV=dev` is required — the gateway fails closed on JWT posture
otherwise, and it is what permits the publicly-known dev fallback secret.
Expect two startup warnings (`jwt_dev_fallback_secret_in_use`,
`rate_limit_disabled_no_redis`); both are correct for a local run.

Verify:

```bash
just smoke        # /healthz + /readyz on all three
```

### Start the web app

```bash
pnpm --filter @loft/web dev
```

Open **<http://localhost:5173>**. Vite proxies `/api` to the gateway on
`:8000` (override with `GATEWAY_ORIGIN`).

> The port differs from Option A's `8080` on purpose: this Vite runs on your
> host, Option A's web service runs in a container, and the two are meant to be
> able to coexist. `just dev` — the containerized dev stack, with hot reload for
> the services *and* the web app — uses `8080` like Option A, so its URL never
> changes either.

> **Running a second stack on other ports? Do not write `--`.**
> pnpm 10 **silently discards** the npm-idiomatic `--` separator, so
> `pnpm --filter @loft/web dev -- --port 5199` starts Vite on **5173**, not
> 5199 — no error, no warning. Measured on pnpm 10.33.0. Use one of:
>
> ```bash
> pnpm --filter @loft/web dev --port 5199        # no `--`
> pnpm --filter @loft/web exec vite --port 5199  # equivalent
> ```
>
> This matters more than it looks. `apps/web/playwright.config.ts` sets
> `reuseExistingServer: true`, so a stray Vite on 5173 gets **reused** by the
> next `just e2e` — and if its `/api` proxy points at a gateway you have since
> torn down, every spec fails at `seedSession` with a 500 that looks like a
> code regression. Always confirm the port Vite actually printed, and kill
> your own Vite in teardown, not just your uvicorns.

### Prove the whole path without a browser

```bash
python3 scripts/compose-roundtrip.py --base-url http://127.0.0.1:8000
```

Nine checks — register, create a part, author a sketch and an extrude,
evaluate, fetch the GLB from the mesh store, reject an unauthenticated fetch,
export STEP, and confirm the internal services aren't exposed. Stdlib only.

---

## Your first part

1. **Register.** The landing page takes an email and password. There is no
   email verification; this is a local account in your own database.
2. **New part.** You get an empty feature tree, three origin planes, and the
   viewport.
3. **Sketch.** Pick a plane, draw a rectangle. Dimension it — dimensions accept
   expressions, and you can mark them driving or driven. The solver status
   ("Solved" / "Under-constrained") sits under the tree.
4. **Extrude.** Finish the sketch, choose Extrude, give it a depth. The
   geometry service evaluates the B-rep with OCCT and streams back a
   deterministic GLB.
5. **Read the numbers.** The inspector shows volume, surface area, centroid,
   bounding box and topology counts read back from the evaluated B-rep — not
   estimated from the mesh. Assign a material to get mass; until you do, mass
   is `null` rather than a made-up default.
6. **Export.** STEP (B-rep) or STL (mesh) from the same panel.

### Check the numbers yourself

The mass properties are read back from the evaluated B-rep, so they should
agree with arithmetic you can do on paper. A worked example you can rebuild in
four features — sketch a 120 × 80 rectangle, extrude 40, shell 3 mm with the
top face open, break the edges at R1:

```
outer block        120 × 80 × 40   = 384 000 mm³
less the cavity    114 × 74 × 37   = 312 132 mm³
                                   ---------------
                                     71 868 mm³
less the R1 edge breaks                 173.52 mm³
                                   ---------------
Loft reports                         71 694.48 mm³
```

That part is `docs/screenshots/part-enclosure-1600.png`. If your numbers don't
reconcile, that's a bug worth filing — wrong geometry is a first-class bug
here, not a rounding complaint.

### Build a house

The Build tools frame houses, decks and cabinets from typed inputs and price
them in the cut list. [`BUILDINGS.md`](./BUILDINGS.md) walks through B7, a
24 x 16 ft house, from its outline sketch to its drawings.

### Expectations before you scale up

On 4 cores, the first rebuild of a 200-feature test part takes 9.2 s on a quiet
machine and about 12 s on a busy one.
[`docs/OPERATIONS.md`](./OPERATIONS.md) §6 has the sizing tables.

---

## Troubleshooting

### With Docker

<!-- #region compose-trouble -->

**`http://localhost:8080` refuses the connection.** Run
`docker compose ps -a web`. If it shows `Exited (1)`, the web server refused to
start, and `docker compose logs web` has a line marked `[emerg]` that says why.
If there is no container, another program is probably using port 8080: set
`WEB_PORT` in `.env` and run `docker compose up -d` again.

**The app loads, but every request fails with `502`.** This is normal for a few
seconds after starting. If it goes on, run `docker compose ps`: the gateway waits
until `db`, `documents` and `geometry` are all healthy.

<!-- #endregion compose-trouble -->

**The app loads and `/api` returns `404`.** That is nginx answering rather than
the gateway: the `/api` proxy is not in effect. `just web-smoke` names which of
the two it is.

### Without Docker

**`database_unavailable: Database is not configured; set POSTGRES_URL.`**
The gateway booted without a database. In Option B, `POSTGRES_URL` must be set
on both the gateway and documents processes; see the block above.

**`503` on `/api/v1/parts` but `/healthz` is `200`.**
The `documents` service isn't running or `DOCUMENTS_URL` is wrong. Health is
per-service; `/readyz` on the gateway is what checks upstreams.

**`no such column: …` in Option B.**
Your SQLite file predates a schema change. `create_all` never migrates —
delete `$LOFT_LOCAL/*.db` and re-create.

**`attempt to write a readonly database` after a long session (Option B).**
A long-lived uvicorn's SQLite handle goes bad after ~10 minutes of idle. It is
not a code regression. Restart the three services.

**The viewport is blank but the feature tree says `ok`.**
The mesh didn't come back. Check the geometry service's log: with `S3_URL` set
but no credentials, every mesh `put`/`get` 403s while the config stays valid.
Unset `S3_URL` to use the in-process store.

**Vite refused to start with "Port 5173 is already in use."**
Something else already holds 5173 — `apps/web/vite.config.ts` sets
`strictPort: true`, so Vite fails loudly instead of silently falling back to
another port. Find and stop whatever is holding 5173 (a stray Vite from an
earlier session is the usual cause), or pass a free `--port` explicitly
(without a `--` separator — see the note above).

**Every e2e spec fails at registration with a 500, but curl to the gateway works.**
A stale Vite on 5173 is being reused, and its `/api` proxy points at a dead
gateway. `ps -eo pid,args | grep vite/bin/vite`, kill it, re-run.

---

## What to run before you open a PR

```bash
just lint        # ruff + ruff format + pyright strict + eslint + prettier + tsc
just test        # pytest + vitest
just e2e         # geometry gates + Playwright (same script CI's e2e.yml runs)
```

[`CONTRIBUTING.md`](../CONTRIBUTING.md) has the full expectations.
