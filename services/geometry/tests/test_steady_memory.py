"""A call in :mod:`geometry.kernel.steady_memory` sees the same addresses in every
process, and another attempt sees others."""

# pyright: reportPrivateUsage=false

import os
import platform
import subprocess
import sys

import pytest
from fastapi.testclient import TestClient
from geometry.kernel import fillet_isolation
from geometry.main import GeometrySettings, build_app

needs_glibc = pytest.mark.skipif(
    not sys.platform.startswith("linux") or platform.libc_ver()[0] != "glibc",
    reason="fixed addresses need Linux and glibc",
)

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


@needs_glibc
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


_SERVER = """
from geometry.kernel import fillet_isolation

fillet_isolation.prewarm().join()
print("SAYS", fillet_isolation.addresses_warning())
fillet_isolation.shutdown()
fillet_isolation.prewarm().join()
"""


@needs_glibc
@pytest.mark.parametrize(
    ("name", "value", "works"),
    [
        # The blend server drops this one for itself.
        ("MALLOC_ARENA_MAX", "2", True),
        ("GLIBC_TUNABLES", "glibc.malloc.arena_max=2", False),
    ],
)
def test_a_system_that_cannot_says_so_once(name: str, value: str, works: bool) -> None:
    done = subprocess.run(
        [sys.executable, "-c", _SERVER],
        check=True,
        capture_output=True,
        text=True,
        env={**os.environ, name: value},
    )
    logged = (done.stdout + done.stderr).count("kernel_addresses_not_fixed")
    assert ("SAYS None" in done.stdout) == works
    assert logged == (0 if works else 1)  # and not again when a server restarts


def test_readyz_warns_and_stays_ready(monkeypatch: pytest.MonkeyPatch) -> None:
    client = TestClient(build_app(GeometrySettings(blend_server_prewarm=False)))
    monkeypatch.setattr(fillet_isolation._Addresses, "fixed", True)
    assert "warnings" not in client.get("/readyz").json()
    monkeypatch.setattr(fillet_isolation._Addresses, "fixed", False)
    response = client.get("/readyz")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert "memory addresses" in body["warnings"][0]


_SHELLS = """
import hashlib
from build123d import Axis, Box, Cylinder, Pos, Rectangle, Rot, extrude, fillet
from geometry.kernel.fillet_isolation import write_shapes
from geometry.kernel.shell import ShellThicknessError, shell_body

def floor(body):
    return fillet(body.faces().sort_by(Axis.Z)[0].edges(), 3).solid()

def bodies():
    yield "filleted floor", floor(Box(40, 30, 20)), 1.5
    drafted = extrude(Rectangle(40, 30), 20, taper=5)
    yield "drafted, filleted floor", floor(drafted), 1.5
    rod = Cylinder(10, 40) - Rot(0, 90, 0) * Cylinder(6, 40)
    yield "cross-bored rod", rod.solid(), 2

for _ in range(3):
    for name, body, wall in bodies():
        top = body.faces().sort_by(Axis.Z)[-1]
        for opened in ([], [top]):
            built = write_shapes([shell_body(body, opened, wall).wrapped])
            print("SHELL", name, len(opened), hashlib.sha256(built).hexdigest())
    # An L open at both ends: one concave edge, no free face. 6 mm is exactly 2t.
    for arm in (10, 6):
        ell = Pos(20, 5, 12.5) * Box(40, 10, 25)
        ell = (ell + Pos(arm / 2, 15, 12.5) * Box(arm, 30, 25)).solid()
        ends = ell.faces().sort_by(Axis.Z)
        try:
            built = write_shapes([shell_body(ell, [ends[0], ends[-1]], 3).wrapped])
            print("SHELL", "ell", arm, hashlib.sha256(built).hexdigest())
        except ShellThicknessError as refused:
            print("SHELL", "ell", arm, refused)
"""


@needs_glibc
def test_a_shell_is_the_same_bytes_every_time() -> None:
    """Faces away from the opening were met in hash order: a new mesh id on nearly
    every rebuild, and 41 to 43 edges on the drafted box."""
    lines: list[str] = []
    for _ in range(2):
        done = subprocess.run(
            [sys.executable, "-c", _SHELLS], check=True, capture_output=True, text=True
        )
        lines += [line for line in done.stdout.splitlines() if line[:5] == "SHELL"]
    assert len(lines) == 2 * 3 * 8
    assert len(set(lines)) == 8
