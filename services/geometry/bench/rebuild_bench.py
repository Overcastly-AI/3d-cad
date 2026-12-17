"""Cold-rebuild benchmark for PERF-REBUILD-LOCAL (docs/RESEARCH.md §15a).

Times ``housing_tree(N)`` (``tests/_big_part_builders.py``) rebuilt cold, one
fresh interpreter per sample, so no kernel or rebuild cache survives between
samples. Other jobs share the host, so every sample prints the 1-minute load
beside it and the summary reports the median and the spread (min..max).

Usage::

    uv run python services/geometry/bench/rebuild_bench.py            # N=100,200 x3
    uv run python services/geometry/bench/rebuild_bench.py -n 100 -r 5 --mode warm
    uv run python services/geometry/bench/rebuild_bench.py --against OLD_PYTHONPATH

``warm`` is what a user of a running service waits for (the blend server is
prewarmed at boot and the imports are done; the rebuild cache is empty);
``fresh`` adds a new interpreter's first-call costs (~3 s, mostly spawning the
blend server), and is how §15a's tables were measured. ``--against`` runs
every sample twice, interleaved: once on another source tree (a
``PYTHONPATH`` of its ``src`` folders, e.g. from ``git archive``), once here.

Each sample also prints a fingerprint of the result (status counts, volume,
face count, mesh id) so a speed-up that changed the part is visible at once.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import statistics
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

_HERE = Path(__file__).resolve().parent
_BUILDERS = _HERE.parent / "tests" / "_big_part_builders.py"


def _housing_tree(n: int) -> dict[str, Any]:
    spec = importlib.util.spec_from_file_location("_loft_bench_builders", _BUILDERS)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.housing_tree(n)  # type: ignore[no-any-return]


def _one_sample(n: int, warm: bool) -> dict[str, Any]:
    """Run in the child: time one cold evaluate of ``housing_tree(n)``.

    *warm* first evaluates ``housing_tree(5)``, as a running service has: its
    blend server is up (``main.py`` prewarms it) and every lazy import done.
    Either way the rebuild cache is emptied before the timed evaluation."""
    from geometry.features import evaluate_tree
    from geometry.features.evaluate import reset_rebuild_cache
    from loft_wire.features import EvaluateTreeRequest

    if warm:
        evaluate_tree(EvaluateTreeRequest.model_validate(_housing_tree(5)))
    request = EvaluateTreeRequest.model_validate(_housing_tree(n))
    reset_rebuild_cache()
    start = time.perf_counter()
    evaluation = evaluate_tree(request)
    seconds = time.perf_counter() - start
    result = evaluation.result
    statuses: dict[str, int] = {}
    for feature in result.features:
        statuses[feature.status] = statuses.get(feature.status, 0) + 1
    props = result.properties
    return {
        "n": n,
        "seconds": seconds,
        "statuses": statuses,
        "volume_mm3": None if props is None else props.volume,
        "faces": None if props is None else props.topology.faces,
        "mesh_glb_id": result.mesh_glb_id,
    }


def _spawn(n: int, warm: bool, pythonpath: str | None) -> dict[str, Any]:
    env = dict(os.environ)
    if pythonpath:
        env["PYTHONPATH"] = pythonpath
    command = [sys.executable, str(Path(__file__).resolve()), "--child", str(n)]
    out = subprocess.run(
        [*command, *(["--warm"] if warm else [])],
        check=True,
        capture_output=True,
        text=True,
        env=env,
    )
    return json.loads(out.stdout.strip().splitlines()[-1])  # type: ignore[no-any-return]


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Cold-rebuild benchmark (RESEARCH §15a)."
    )
    parser.add_argument("-n", type=int, action="append", help="feature count(s)")
    parser.add_argument("-r", "--repeat", type=int, default=3)
    parser.add_argument(
        "--mode",
        choices=("warm", "fresh", "both"),
        default="both",
        help="warm: a running service (blend server up); fresh: a new process",
    )
    parser.add_argument(
        "--against",
        metavar="PYTHONPATH",
        help="interleave every sample with one run on these sources (A/B)",
    )
    parser.add_argument("--child", type=int, help=argparse.SUPPRESS)
    parser.add_argument("--warm", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()

    if args.child is not None:
        print(json.dumps(_one_sample(args.child, args.warm)))
        return

    sizes = args.n or [100, 200]
    modes = ("warm", "fresh") if args.mode == "both" else (args.mode,)
    sides: tuple[tuple[str, str | None], ...] = (("this", None),)
    if args.against:
        sides = (("against", args.against), ("this", None))
    times: dict[tuple[str, str, int], list[float]] = {}
    for round_ in range(args.repeat):
        for n in sizes:
            for mode in modes:
                for side, pythonpath in sides:
                    load = os.getloadavg()[0]
                    sample = _spawn(n, mode == "warm", pythonpath)
                    times.setdefault((side, mode, n), []).append(sample["seconds"])
                    print(
                        f"round {round_ + 1} {side} {mode} N={n}: "
                        f"{sample['seconds']:.2f} s (load {load:.2f}) "
                        f"faces={sample['faces']} volume={sample['volume_mm3']} "
                        f"statuses={sample['statuses']} "
                        f"mesh={str(sample['mesh_glb_id'])[:19]}",
                        flush=True,
                    )
    for (side, mode, n), ts in times.items():
        print(
            f"{side} {mode} N={n}: median {statistics.median(ts):.2f} s, "
            f"spread {min(ts):.2f}..{max(ts):.2f} s over {len(ts)} runs"
        )


if __name__ == "__main__":
    main()
