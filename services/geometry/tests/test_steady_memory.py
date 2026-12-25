"""A call in :mod:`geometry.kernel.steady_memory` sees the same addresses in every
process, and another attempt sees others."""

import platform
import subprocess
import sys

import pytest

_PROBE = """
import os, random, threading
from build123d import Box
from geometry.kernel import steady_memory
from geometry.kernel.fillet_isolation import read_shapes, write_shapes

held = [bytes(random.randrange(5000)) for _ in range(random.randrange(5000))]
threads = [threading.Thread(target=bytearray, args=(9999,)) for _ in range(5)]
for thread in threads:
    thread.start()
for thread in threads:
    thread.join()
room = steady_memory.warm()
blob = write_shapes([Box(1, 2, 3).wrapped])

def addresses():
    box = read_shapes(blob)[0]
    from build123d import Solid
    return [hash(face.wrapped) for face in Solid(box).faces()]

for attempt in (0, 1, 2):
    if os.fork() == 0:
        print("AT", attempt, steady_memory.run(addresses, attempt), flush=True)
        os._exit(0)
    os.wait()
"""


@pytest.mark.skipif(
    not sys.platform.startswith("linux") or platform.libc_ver()[0] != "glibc",
    reason="fixed addresses need Linux and glibc",
)
def test_addresses_repeat_across_processes_and_differ_across_attempts() -> None:
    runs = [
        [
            line
            for line in subprocess.run(
                [sys.executable, "-c", _PROBE],
                check=True,
                capture_output=True,
                text=True,
            ).stdout.splitlines()
            if line.startswith("AT")
        ]
        for _ in range(3)
    ]
    assert len(runs[0]) == 3
    assert all(line.endswith("True)") for line in runs[0])
    assert runs[1] == runs[0]
    assert runs[2] == runs[0]
    assert len({line.split(" ", 2)[2] for line in runs[0]}) == 3
