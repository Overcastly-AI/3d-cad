# Loft: Operations

For the person running Loft: backup, restore, upgrade, sizing and metrics.
The numbers were measured on a 4-core, 15.7 GiB Linux container. The full
measurements are in git: `git show 5b6fd28:docs/OPERATIONS.md`,
`git show 5b6fd28:docs/PERF.md` and `git show 5b6fd28:docs/OBSERVABILITY.md`.

## TL;DR

```bash
just backup                      # -> backups/loft-<UTC timestamp>/
just restore backups/loft-...    # fresh volumes -> live stack
just backup-drill                # prove the whole cycle on your own machine
```

Back up **both Postgres databases**. Do not back up the object store. Keep a
copy off the machine. Run `just backup-drill` once on your own hardware before
you trust any of it.

## 1. What is stateful

<!-- #region stateful -->

| Component                 | Holds                                                                                         | Backed up |
| ------------------------- | --------------------------------------------------------------------------------------------- | --------- |
| Postgres `loft_gateway`   | users, password hashes                                                                        | **yes**   |
| Postgres `loft_documents` | parts, feature trees, assemblies, drawings, undo snapshots, materials, inline STEP of imports | **yes**   |
| S3 bucket (SeaweedFS)     | content-addressed meshes, drawing artifacts and thumbnails                                    | no        |
| Redis                     | rate-limit counters, job queue                                                                | no        |
| `.loft` files users export | one part's tree and cached body; no undo history, drawings, assemblies or accounts ([FILE-FORMAT.md](./FILE-FORMAT.md)) | **not a backup** |

<!-- #endregion stateful -->

The bundled object store is SeaweedFS (Apache-2.0), the `seaweedfs` compose
service: one container running `weed server -s3`, pinned by image tag and
digest. It creates `S3_BUCKET` at startup and reports healthy only once the
bucket exists and accepts its own credentials. To use any other S3 instead
(AWS, Cloudflare R2, an existing MinIO), set `S3_URL`, `S3_REGION`,
`S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` in `.env` and create
the bucket yourself. Geometry uses path-style requests, which all of these
accept. The bundled container keeps running but holds nothing.

The object store holds only artifacts derived from Postgres. Evaluation is
deterministic, so a restored part re-derives a bit-identical mesh with the same
address. The drill asserts this. The cost is one cold rebuild the first time each
part is opened. A 200-feature test part on 4 cores takes 9.2 s on a quiet machine and
about 12 s on a busy one.
The two databases are deliberately separate: both alembic trees start at
`0001`.

## 2. Backup

`just backup [dest]` (or `scripts/backup.sh`) works against a **running**
stack through `docker compose exec db`. It is online, with one transaction per
database. It writes `gateway.dump` and `documents.dump` (`pg_dump -Fc`), a
`manifest.json` (Loft commit, alembic revision, exact per-table row counts,
checksums) and `SHA256SUMS`. It fails at backup time if a dump cannot be
listed or lacks the product's tables, or if a database is unmigrated.
`backups/` is git-ignored because it holds user data.

Keep a copy off the machine, for example with nightly cron plus `rsync` and
14 days of retention.

## 3. Restore

```bash
just restore backups/loft-20260731T120000Z
scripts/restore.sh <dir> --force    # target databases are not empty
```

<!-- #region restore-steps -->

It works from nothing: a new machine, the repo at the same or a newer commit,
then `docker compose up -d db` and restore. The steps are:

1. Verify the checksums.
2. Compare each database's alembic revision with this image's migrations.
3. Refuse a non-empty target unless `--force` is given.
4. Stop gateway and documents, then run `pg_restore --single-transaction`
   (all or nothing).
5. Verify the revision and the exact row counts against the manifest.
6. Migrate forward if the backup is older.
7. Re-create the empty bucket and start the stack.

Exit codes: `0` restored, `1` usage, `2` target not empty, `3` version skew
(nothing changed), `4` verification failed (**do not use that install**).

<!-- #endregion restore-steps -->

## 4. Version skew

| Backup's revision                      | Result                                                                  |
| -------------------------------------- | ----------------------------------------------------------------------- |
| equal to head                          | restore only                                                            |
| older (an ancestor of head)            | restore, then `alembic upgrade head` inside the service image, loudly   |
| unknown (from a newer Loft, or a fork) | **refused, exit 3.** Restore with a Loft at least as new as the backup. |

Downgrades are not supported.

## 5. Upgrading

<!-- #region upgrade -->

```bash
just backup /srv/loft/pre-upgrade      # always first
git pull && docker compose build
docker compose up -d --wait --remove-orphans db redis seaweedfs
for s in gateway documents; do
  docker compose run --rm --no-deps "$s" alembic -c /app/migrations/alembic.ini upgrade head
done
docker compose up -d
scripts/smoke-healthz.sh 8000
```

Migrations only go forward, and run from the images. To roll back, restore the
pre-upgrade backup with the old tag's images.

<!-- #endregion upgrade -->

### Upgrade notes

- **Object store: MinIO -> SeaweedFS (2026-10-21).** The bundled store is now
  SeaweedFS, because MinIO is AGPL-3.0 and no longer maintained upstream. The
  `minio` and `minio-init` services and the locally built `loft-minio` image
  are gone; the new `seaweedfs` service pulls a pinned image and creates the
  bucket itself. Run `docker compose up -d --remove-orphans` once so compose
  removes the old containers.
  - **Rename these in `.env`.** The old names still work for one release,
    when the new one is unset, and are then removed:

    | Old (deprecated)      | New                    |
    | --------------------- | ---------------------- |
    | `MINIO_ROOT_USER`     | `S3_ACCESS_KEY_ID`     |
    | `MINIO_ROOT_PASSWORD` | `S3_SECRET_ACCESS_KEY` |
    | `MINIO_PORT`          | `S3_PORT`              |
    | `MINIO_CONSOLE_PORT`  | none: SeaweedFS has no console here; ignored |

    The defaults changed too (`loft-s3` / `loft-s3-dev-only`). Outside
    `LOFT_ENV=dev`, geometry still refuses both the old and the new default
    secret.
  - **Your data does not need to move.** The bucket is a cache of meshes,
    drawings and thumbnails derived from Postgres (section 1). The new store
    starts empty and each part rebuilds once, the first time it is opened. The
    old volume, `loft_minio-data`, is left in place.
  - **To carry the cache across anyway,** start the old server on its volume
    on a spare port, then copy with `rclone` (or `aws s3 sync` through a local
    directory, since it cannot copy between two endpoints):

    ```bash
    docker compose up -d --wait seaweedfs
    docker run -d --name loft-minio-old -p 127.0.0.1:9100:9000 \
      -v loft_minio-data:/data -e MINIO_ROOT_USER=<old user> \
      -e MINIO_ROOT_PASSWORD=<old password> loft-minio server /data
    export RCLONE_CONFIG_OLD_TYPE=s3 RCLONE_CONFIG_OLD_PROVIDER=Minio \
      RCLONE_CONFIG_OLD_ENDPOINT=http://127.0.0.1:9100 \
      RCLONE_CONFIG_OLD_ACCESS_KEY_ID=<old user> \
      RCLONE_CONFIG_OLD_SECRET_ACCESS_KEY=<old password>
    export RCLONE_CONFIG_NEW_TYPE=s3 RCLONE_CONFIG_NEW_PROVIDER=SeaweedFS \
      RCLONE_CONFIG_NEW_ENDPOINT=http://127.0.0.1:9000 \
      RCLONE_CONFIG_NEW_ACCESS_KEY_ID="$S3_ACCESS_KEY_ID" \
      RCLONE_CONFIG_NEW_SECRET_ACCESS_KEY="$S3_SECRET_ACCESS_KEY"
    rclone copy old:loft new:loft --checksum --progress
    docker rm -f loft-minio-old
    ```

    `loft-minio` is the image the old compose file built. If you pruned it,
    `docker compose build minio` in a checkout of the previous release builds
    it again. The bucket name is your `S3_BUCKET` (`loft` by default). When you
    are satisfied, `docker volume rm loft_minio-data`.
  - **To keep an existing MinIO** (or any S3) instead, point `S3_URL` and the
    `S3_*` credentials at it, as in section 1.
- **Price book saves are versioned (PRICE-BOOK-VERSION, migration 0023).**
  `PUT /api/v1/price-book` now requires `If-Match` with the book's version
  (the `ETag` and `version` of the `GET`; `"0"` for a book never saved). A
  save without it is refused with **428** `price_book_version_required`, and
  one drafted from a book saved since with **412** `price_book_stale`
  (`details.version` is the current version); neither changes the book.
  The web app sends it; a script or integration that PUTs the book must GET
  it first and send its `ETag` back. Existing books start at version 1.
  Migration 0023 also adds per-sheet prices; its downgrade drops the version
  and DELETES sheet prices (lumber prices are kept), so back up first.

- **Sketch solver build (SKETCH-SOLVE-HEAP-ORDER).** Geometry now builds the
  sketch solver with a patch that makes solves independent of memory layout
  (docs/RESEARCH.md §2). Goldens and small sketches rebuild byte-identically.
  One kind of stored part can shift once, on its first rebuild after the
  upgrade: a sketch that meets all three of these conditions.
  - It is under-constrained.
  - It has more than 64 free parameters (each line has 4, each arc has 9).
  - Its last edit was saved unsolved, so the stored geometry does not satisfy
    its constraints.

  Such a sketch was not reproducible before the upgrade either: the old
  solver could give it different answers in different worker processes.
  Fully constrain these sketches, so the constraints alone fix the geometry.
  Re-check any downstream feature that depends on them.

- **History names for old picks (DESIGN-INTENT-BACKFILL, migration 0016).**
  Parts saved before 2026-10-01 (and Hole rim picks made before HOLE-NAMES,
  and old `.loft` imports) store picked faces and edges without the history
  names that let a size edit carry them along (docs/RESEARCH.md §14). After
  the upgrade each such part is named **automatically, the first time it is
  opened**: the rebuild that opens it also notes what each pick is, the gateway
  asks for those notes after the user's own evaluate has answered (nothing is
  built again while the worker still caches the part), and documents writes a name
  only for a pick that still matches its stored geometry exactly at the part's
  current sizes. Nothing geometric changes: the part rebuilds byte for byte,
  the edit history gains no step, and neither `updated_at` nor
  `tree_version` moves, so the user's own edits are never refused because the
  write landed; a save from an editor that read the tree before the write
  keeps the names. A pick that no longer matches exactly (the part was edited after the
  pick) is left unnamed; re-pick it if a size edit loses it.
  - **Back up first** (as for every upgrade). The write is journaled in
    `ref_name_backfills` (params before and after, geometry's report and
    build), so one part can be reverted, but a backup is the only undo for
    everything.
  - **Optional sweep** for parts nobody opens. Preview, then run:

    ```bash
    docker compose run --rm gateway python -m gateway.ref_backfill --dry-run
    docker compose run --rm gateway python -m gateway.ref_backfill --limit 500
    ```

    It prints one line per part (`written`, `unchanged`, `stale`,
    `not_needed` or `failed`, with counts per outcome) and exits non-zero if
    any part failed. `--part ID` forces one part, even one already checked.
    Each part nobody has open costs one rebuild on a geometry worker, so run big sweeps
    off-hours. A `stale` part was edited while it ran and is retried later.
  - **Failures back off.** A run that writes nothing (a geometry error, a
    rebuild that outlives `GEOMETRY_TIMEOUT_S`, a stale write) is counted on
    the part: an open retries it after 10 minutes, then after an hour, and the
    third failure gives up (the part is marked checked and journaled
    `gave_up`). Only one run per part is in flight per gateway. The sweep
    ignores the backoff; a part that gave up is retried only with `--part`
    (the sweep waits up to 10 minutes per part, so it can finish a rebuild an
    open could not).
  - **Revert one part:**
    `docker compose run --rm gateway python -m gateway.ref_backfill --revert PART`
    restores each feature the last write touched and leaves the part marked
    checked. It is refused once the part was edited after the write, because
    later features may rely on the names; `--force` reverts anyway and warns
    that a fillet, shell or hole may then move on the next size edit. Unlike
    the write, a revert bumps `tree_version`, so an editor still holding the
    named tree is told to re-sync instead of saving the names back.
  - A downgrade below 0016 drops the journal and the pending marker, and
    keeps the names: they are valid params in every earlier version.

## 6. Sizing

Three facts drive sizing:

- **Geometry is CPU-bound, and one worker uses one core.** OCP does not
  release the GIL, so each extra modeler on a worker multiplies everyone's
  latency. A 50-feature edit takes 2.1 s for one user, 4.6 s for two and
  9.7 s for four.
- **The rebuild cache is a per-process LRU of 8 entries**
  (`REBUILD_CACHE_CAPACITY`). A modeler uses two, so one worker serves about
  four modelers before hit rates collapse.
- **Session affinity is built in.** `GEOMETRY_URL` takes a comma-separated
  list, and the gateway pins each user to one worker by rendezvous hash. Use
  `docker compose -f docker-compose.yml -f docker-compose.scale.yml up -d`
  with `S3_URL` set. Bare `--scale geometry=N` has no affinity.

**Rule: one geometry worker per concurrent modeler, one core and about 1.5 GiB
of RAM per worker.** An idle worker's floor is about 500 MiB, plus about
0.5 GiB for its blend server, which runs every fillet, chamfer and draft in a
forked child so an OCCT crash cannot take the worker down (~30 ms per blend).
Shell runs OCCT offsets there under a CPU budget too: a sealed shell's
Intersection build, most offsets of bodies with fillets or inside corners, and
that of a body of 500 faces or more.
The server starts at boot; `BLEND_SERVER_PREWARM=false` defers it to the first
blend, which then waits 5-9 s. If geometry's `/readyz` has a `warnings` entry
about memory addresses (no glibc, or a malloc arena limit), a few borderline
shells can build on one rebuild and be refused on the next. Run geometry under an init (compose sets `init: true`;
on Kubernetes, use an init such as tini as the entrypoint). Gateway and
documents need tens of MiB, and Postgres 0.5 to 1 GiB. Size the Postgres disk
for imported STEP stored inline, which can reach 16 MiB per import.

<!-- #region sizes -->

| Use                                    | Cores |    RAM |  Geometry workers |
| -------------------------------------- | ----: | -----: | ----------------: |
| One engineer, parts up to ~50 features |     2 |  4 GiB |                 1 |
| One engineer, up to ~100 features      |     4 |  8 GiB |                 2 |
| Four concurrent modelers              |     8 | 16 GiB | 4 (scale overlay) |
| Eight concurrent modelers             |    16 | 32 GiB |                 8 |

<!-- #endregion sizes -->

**Part sizes (one user, 4 cores).** On a quiet machine, a 200-feature test part
opens in 9.2 s, an edit at feature 104 takes 7.0 s, and one at feature 8 takes
as long as opening. On a busy machine it opens in about 12 s, and parts of 25,
50 and 100 features in 0.9 s, 2.0 s and 5.1 s; adding one more feature to those
took 0.2 s, 0.5 s and 1.0 s.

**Overload behavior.** Each geometry worker admits `ADMISSION_CONCURRENCY`
(1) request at a time, queues up to `ADMISSION_QUEUE_DEPTH` (8), and waits at
most `ADMISSION_MAX_WAIT_S` (20 s). The expected wait is the sum over the jobs
running and queued, each at the measured average of its kind (route and part
size). Small sketch jobs (a part of at most 10 sketches and 400 entities
and constraints, or one sketch of at most 1,200 sent to a sketch tool)
go ahead of queued rebuilds. They hold one back by at most 2 s of predicted
time, so by more when they run longer than predicted. Past the bound, it answers
**503 `service_overloaded`** with `Retry-After`. The gateway waits
`GEOMETRY_TIMEOUT_S` (90 s) and then answers **504 `upstream_timeout`**; the
work goes on, unless a newer version is saved, so a retry is cheaper. A **502**
means something really is down. STEP import is capped at 20 CPU-seconds and a 16 MiB upload.

## 7. Security notes

<!-- #region security -->

- **Never publish `documents` (:8001) or `geometry` (:8002).** Documents
  trusts the gateway's `X-Loft-User` header. `scripts/check-compose.py`
  gates this.
- Set `LOFT_ENV=production`, a real `JWT_SECRET` (at least 32 characters),
  `POSTGRES_PASSWORD` and `S3_SECRET_ACCESS_KEY`. Outside dev, the services
  refuse to boot on the dev defaults.
- Session limits: `SESSION_IDLE_TTL_S` (24 h, sliding), `SESSION_MAX_AGE_S`
  (7 d) and `JWT_TTL_S` (1 h), checked at boot. The refresh cookie is
  `Secure`, so run TLS, or sessions on a host other than localhost are capped
  at 1 h.
- Sign-in rate limits count per client address. The gateway believes
  `X-Forwarded-For` only from `TRUSTED_PROXIES` (comma-separated IPs, CIDRs
  or hostnames; compose sets `web`, the bundled nginx) and takes the
  right-most address that is not a trusted proxy. IPv6 clients count per
  /64. Behind your own proxy or load balancer, add its address, and have
  the outermost one overwrite the header with the client address
  (`proxy_set_header X-Forwarded-For $remote_addr;`), not append to it. Do
  not trust the compose subnet: the published gateway port can present
  outside clients with the bridge address.
- Backups hold password hashes and every part. Protect them like the
  database.

<!-- #endregion security -->

## 8. Proving it on your own hardware

`just backup-drill` seeds a user, part, assembly and drawing; backs up;
destroys every volume; boots from nothing; restores; and demands the same
volume and the same `mesh_glb_id`. CI runs it on every push (`deploy-path`).

## 9. Metrics

Every service exposes the same Prometheus metrics at `/metrics`
(`packages/py-kit/src/py_kit/metrics.py`). With `LOFT_ENV=dev` the endpoint is
open. Otherwise it returns 404 unless the request carries
`Authorization: Bearer $METRICS_TOKEN`. That applies on the internal network
too, because it is not an authentication boundary. `METRICS_ENABLED=false`
removes the endpoint entirely. Scrape `gateway:8000`, `documents:8001` and
`geometry:8002` from a Prometheus on the compose network:

```yaml
scrape_configs:
  - job_name: loft
    authorization:
      type: Bearer
      credentials_file: /etc/prometheus/loft-metrics-token
    static_configs:
      - targets: ["gateway:8000", "documents:8001", "geometry:8002"]
```

**Is it broken, or is it a big part?**

- `loft_rebuild_duration_seconds{cache,tree_size}` shows rebuild time, with
  the cache (`hit`, `partial`, `miss`) and the tree-size band as labels.
- `loft_rebuild_cache_hits_total` and `loft_rebuild_cache_misses_total`: a
  falling hit rate means too few workers, or no affinity.
- `loft_admission_queued` and `loft_admission_in_flight`: a queue that stays
  above zero, or in-flight pinned at the bound, means you need more workers.
  `loft_admission_rejected_total{reason}` counts the 503s, and
  `loft_admission_service_seconds_sum{kind}` over `_count{kind}` shows which
  jobs take the time.
- `loft_feature_errors_total{code}` counts modeling failures by error code.
- `loft_step_import_duration_seconds{outcome}` and
  `loft_step_import_refusals_total{reason}`: a refusal means a resource
  limit was hit, not that the input was bad.
- The history-name backfill (§5): `loft_ref_backfill_runs_total{trigger,result}`
  (gateway; `trigger` is `open` or `sweep`), `loft_ref_backfill_writes_total{result}`
  (documents; `stale` means an edit won the race, `backoff` and `gave_up`
  count failed runs) and
  `loft_ref_backfill_refs_total{outcome}` (geometry; only `named` writes
  anything, and `not_exact:*`, `unresolved` or `ambiguous` are picks a user
  may need to re-pick). Once the old parts are done, `written` stops moving;
  `not_needed` keeps counting opens of parts whose leftover picks cannot be
  named (an imported body, a pick edited before the upgrade). `in_flight`
  counts opens that found the part's backfill already running.
