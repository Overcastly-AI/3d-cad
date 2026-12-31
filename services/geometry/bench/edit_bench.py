"""CPU seconds of opening a part, of an early edit, and of listing its edges for the
pointer (RESEARCH §15g).

    uv run python services/geometry/bench/edit_bench.py
    uv run python services/geometry/bench/edit_bench.py -r 5 --part gearbox
    uv run python services/geometry/bench/edit_bench.py --against OLD_PYTHONPATH

CPU and not wall time, because other jobs share the machine. Meshing uses several
cores, so what a user waits is a little less. ``--against`` takes turns with another
source tree (its ``src`` folder, e.g. from ``git archive``), one process per sample.
Each sample prints the mesh ids, so a speed-up that changed the part shows at once.
"""

from __future__ import annotations

import argparse
import json
import os
import statistics
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from edit_parts import bracket, parts

_STEPS = ("open", "edit", "edges")


def _sample(part: str) -> dict[str, Any]:
    from geometry.features.evaluate import evaluate_tree, reset_rebuild_cache
    from geometry.kernel.edges import annotated_edge_signatures
    from loft_wire.features import EvaluateTreeRequest

    evaluate_tree(EvaluateTreeRequest.model_validate(bracket()))  # the imports
    requests = [EvaluateTreeRequest.model_validate(tree) for tree in parts()[part]]
    reset_rebuild_cache()
    out: dict[str, Any] = {"meshes": []}
    for step, request in zip(_STEPS, requests, strict=False):
        start = time.process_time()
        made = evaluate_tree(request)
        out[step] = time.process_time() - start
        out["meshes"].append(str(made.result.mesh_glb_id)[:19])
        if step == "edit":
            assert made.body is not None
            start = time.process_time()
            annotated_edge_signatures(made.body, made.face_names())
            out["edges"] = time.process_time() - start
        del made
    return out


def _spawn(part: str, pythonpath: str | None) -> dict[str, Any]:
    env = dict(os.environ)
    if pythonpath:
        env["PYTHONPATH"] = pythonpath
    out = subprocess.run(
        [sys.executable, str(Path(__file__).resolve()), "--child", part],
        check=True,
        capture_output=True,
        text=True,
        env=env,
    )
    return json.loads(out.stdout.strip().splitlines()[-1])


def main() -> None:
    parser = argparse.ArgumentParser(description="CPU seconds of an early edit.")
    parser.add_argument("-r", "--repeat", type=int, default=3)
    parser.add_argument("--part", action="append", choices=list(parts()))
    parser.add_argument("--against", metavar="PYTHONPATH")
    parser.add_argument("--child", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.child is not None:
        print(json.dumps(_sample(args.child)))
        return
    sides: list[tuple[str, str | None]] = [("this", None)]
    if args.against:
        sides.insert(0, ("against", args.against))
    for part in args.part or list(parts()):
        samples: dict[str, list[dict[str, Any]]] = {side: [] for side, _ in sides}
        for _ in range(args.repeat):
            for side, pythonpath in sides:
                samples[side].append(_spawn(part, pythonpath))
        for side, taken in samples.items():
            times = ", ".join(
                f"{step} {statistics.median(s[step] for s in taken):.2f} "
                f"({min(s[step] for s in taken):.2f}-{max(s[step] for s in taken):.2f})"
                for step in _STEPS
            )
            meshes = sorted({mesh for s in taken for mesh in s["meshes"]})
            print(f"{part} {side}: {times} CPU s, meshes {meshes}", flush=True)


if __name__ == "__main__":
    main()
