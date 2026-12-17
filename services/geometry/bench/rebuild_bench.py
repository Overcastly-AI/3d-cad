"""Cold-rebuild benchmark for PERF-REBUILD-LOCAL (docs/RESEARCH.md §15a).

Times ``housing_tree(N)`` (``tests/_big_part_builders.py``) rebuilt cold, one
FRESH interpreter per sample, so no kernel or rebuild cache survives between
samples. Other jobs share the host, so every sample prints the 1-minute load
beside it and the summary reports the median and the spread (min..max).

Usage::

    uv run python services/geometry/bench/rebuild_bench.py            # N=100,200 x3
    uv run python services/geometry/bench/rebuild_bench.py -n 100 -r 5
    uv run python services/geometry/bench/rebuild_bench.py --profile 200 out.txt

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


def _one_sample(n: int) -> dict[str, Any]:
    """Run in the child: import, build the request, time one cold evaluate."""
    from geometry.features import evaluate_tree
    from geometry.features.evaluate import reset_rebuild_cache
    from loft_wire.features import EvaluateTreeRequest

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


def _load() -> float:
    return os.getloadavg()[0]


def _spawn(n: int) -> dict[str, Any]:
    out = subprocess.run(
        [sys.executable, str(Path(__file__).resolve()), "--child", str(n)],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(out.stdout.strip().splitlines()[-1])  # type: ignore[no-any-return]


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Cold-rebuild benchmark (RESEARCH §15a)."
    )
    parser.add_argument("-n", type=int, action="append", help="feature count(s)")
    parser.add_argument("-r", "--repeat", type=int, default=3)
    parser.add_argument("--child", type=int, help=argparse.SUPPRESS)
    parser.add_argument(
        "--profile", nargs=2, metavar=("N", "OUT"), help="cProfile one cold run"
    )
    args = parser.parse_args()

    if args.child is not None:
        print(json.dumps(_one_sample(args.child)))
        return
    if args.profile is not None:
        import cProfile
        import pstats

        n, out = int(args.profile[0]), args.profile[1]
        _one_sample(5)  # import + first-call warmup outside the profile
        profiler = cProfile.Profile()
        profiler.enable()
        sample = _one_sample(n)
        profiler.disable()
        with open(out, "w", encoding="utf-8") as handle:
            stats = pstats.Stats(profiler, stream=handle)
            stats.sort_stats("cumulative").print_stats(80)
            stats.sort_stats("tottime").print_stats(60)
        print(json.dumps(sample))
        return

    sizes = args.n or [100, 200]
    times: dict[int, list[float]] = {n: [] for n in sizes}
    for round_ in range(args.repeat):
        for n in sizes:
            load = _load()
            sample = _spawn(n)
            times[n].append(sample["seconds"])
            print(
                f"round {round_ + 1} N={n}: {sample['seconds']:.2f} s "
                f"(load {load:.2f}) faces={sample['faces']} "
                f"volume={sample['volume_mm3']} statuses={sample['statuses']} "
                f"mesh={str(sample['mesh_glb_id'])[:19]}",
                flush=True,
            )
    for n in sizes:
        ts = times[n]
        print(
            f"N={n}: median {statistics.median(ts):.2f} s, "
            f"spread {min(ts):.2f}..{max(ts):.2f} s over {len(ts)} runs"
        )


if __name__ == "__main__":
    main()
