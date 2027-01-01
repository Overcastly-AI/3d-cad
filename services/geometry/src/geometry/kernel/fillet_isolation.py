"""Run a risky edge blend (fillet or chamfer) where a crash cannot reach the service.

WHY. OCCT's blend (``ChFi3d``, under both ``BRepFilletAPI_MakeFillet`` and
``BRepFilletAPI_MakeChamfer``) can SEGFAULT, not raise: an R1 fillet of the
edges where a 4 mm box meets a ``make_torus(20, 6)`` with one box face tangent
to the torus's outer equator kills the process inside ``BRepFilletAPI_MakeFillet``
(FILLET-TORUS-SEGFAULT, OCCT 7.9.3). In-process, that takes down the geometry
worker and every request it is serving. No pre-check predicts it: the input is
``BRepCheck``-valid, the same edges at a 5 mm box width fillet fine, and two of
the eight edges alone fail cleanly. So the guard is isolation, and the question
is only what it costs.

WHAT RUNS WHERE: everything. Every fillet, chamfer and draft runs isolated
(:func:`needs_isolation` is always true). An earlier rule kept "analytic"
blends in-process (line, circle or ellipse edges between planes, cylinders,
cones and spheres), and it missed crashes that topology causes, not surface
type: an R1 fillet or 1 mm chamfer of a box's vertical edge ending where a
triangular boss's corner sits on the box corner (six edges at one vertex, every
face a plane) segfaults in ``ChFi3d`` (BLEND-ROUTE-VERTEX-NEIGHBOUR, 72 of
3 480 probes), and a draft of an all-line box wall touched by a lofted wedge
at one vertex did too. No cheap test of the input is trusted. The price is
~30 ms per blend with the server warm, once per feature (8.8 vs 37.3 ms for a
4-edge box), which is why the server is prewarmed at boot by default.

HOW. One warm server per service process (``python -m
geometry.kernel._fillet_worker``), started on first use (or at boot, setting
``BLEND_SERVER_PREWARM``), imports the kernel once. Per blend it FORKS a fresh
child (it is single-threaded, so the fork is safe, unlike forking the threaded
service), which does the blend under a CPU ceiling. Each call has its own two
socket pairs, handed to the server over its control socket: DATA (request and
reply, shared with the child) and STATUS (the server reports the child's pid,
then how it ended). The caller enforces the wall clock itself by killing that
pid, so no lock is held while a blend runs and blends run concurrently. A
crash or an overrun kills only that child; the next blend forks again at no
start-up cost. Shapes cross as OCCT binary BRep (``BinTools``, exact doubles):
the body and its edges in one compound, and back the body, its edges, the
result and the generated faces in one compound, so the result's untouched faces
ARE the returned body's (names re-anchor on it as on any working copy).

LIFECYCLE. A child dies with the server (``PR_SET_PDEATHSIG``), and the server,
when its control socket closes, kills and reaps its children before it exits.
A server found dead is dropped and replaced; closing one twice is a no-op (it
owns socket objects, never bare descriptor numbers). In a container, run the
service under an init (compose ``init: true``) so nothing orphaned by a killed
server outlives it as a zombie: uvicorn as PID 1 reaps no one.

Every draft runs here too (:func:`run_isolated_draft`, DRAFT-SEGFAULT): the
same server, its own request shape.

Cost (measured 2026-10-01, 4-core sandbox): see ``docs/RESEARCH.md``
"Blend isolation".
"""

# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

import atexit
import contextlib
import io
import json
import os
import select
import signal
import socket
import struct
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any

from build123d import Compound, Edge, Face, Solid
from OCP.BinTools import BinTools, BinTools_FormatVersion
from OCP.BRep import BRep_Builder
from OCP.BRepBuilderAPI import BRepBuilderAPI_Copy
from OCP.gp import gp_Ax3, gp_Dir, gp_Pln, gp_Pnt
from OCP.TopoDS import TopoDS, TopoDS_Compound, TopoDS_Iterator, TopoDS_Shape
from py_kit.logging import get_logger

from geometry.kernel.clock import ClockFailure
from geometry.kernel.naming import OpHistory
from geometry.kernel.types import BodyShape

_logger = get_logger("geometry.kernel")

#: CPU seconds one isolated blend may burn before it is killed (``RLIMIT_CPU``
#: in the forked child: invariant to machine load, like the STEP parse bound).
#: The blends measured for it take 70-500 ms.
BLEND_CPU_SECONDS = 60.0
#: Wall-clock backstop for a child that is wedged rather than computing.
BLEND_WALL_SECONDS = 180.0
#: How long the server may take to start (it imports the kernel once).
_START_SECONDS = 120.0


class BlendFailed(RuntimeError):
    """The isolated blend raised (OCCT's ordinary, clean failure)."""


class BlendCrashed(ClockFailure, RuntimeError):
    """The isolated blend killed its process (a signal, not an exception)."""


class BlendTimedOut(ClockFailure, RuntimeError):
    """The isolated blend exceeded its CPU or wall-clock bound."""


@dataclass
class CpuMeter:
    """The CPU seconds the child of one :func:`run_isolated` call reported it
    used: ``None`` until a child answered (one killed or crashed reports
    nothing). A caller that shares one budget across several children charges
    it with this (``kernel/shell.py``, SHELL-MULTIBODY-HANG)."""

    seconds: float | None = None


def working_copy(
    body: BodyShape, edges: Sequence[Edge]
) -> tuple[BodyShape, list[Edge]]:
    """A topology copy of *body* (geometry shared, so the result is the same
    numbers) and *edges* on it, for OCCT to blend IN PLACE (fillet, chamfer):
    a failed blend can leave its input's vertices at any tolerance."""
    copier = BRepBuilderAPI_Copy(body.wrapped, False, False)
    copy = type(body)(copier.Shape())
    return copy, [Edge(copier.ModifiedShape(edge.wrapped)) for edge in edges]


def needs_isolation(body: BodyShape, edges: Sequence[Edge]) -> bool:
    """Whether blending *edges* of *body* runs isolated: always (module
    docstring, BLEND-ROUTE-VERTEX-NEIGHBOUR). Kept as the one routing seam the
    blend ops call and the tests flip."""
    del body, edges
    return True


def run_isolated(
    op: str,
    body: BodyShape,
    edges: Sequence[Edge],
    size_mm: float,
    history: OpHistory | None,
    *,
    cpu_seconds: float = BLEND_CPU_SECONDS,
    wall_seconds: float = BLEND_WALL_SECONDS,
    meter: CpuMeter | None = None,
    attempt: int | None = None,
) -> tuple[BodyShape, list[Edge], list[Solid]]:
    """Blend *edges* of *body* (``op`` is ``"fillet"`` or ``"chamfer"``) in a
    forked child of the warm server.

    Returns ``(body', edges', solids)``: *body'* is a copy of *body* the result
    was built on (its untouched faces are the result's), *edges'* the edges on
    it, in order. *history*, when given, receives ``(edge', face)`` pairs.
    *meter*, when given, receives the CPU seconds the child reported.
    *attempt*, when given, runs it at fixed memory addresses, so that the kernel
    answers the same every time, and each number may answer differently
    (:mod:`geometry.kernel.steady_memory`).

    Raises:
        BlendFailed: the kernel raised (as the in-process call would have).
        BlendCrashed: the blend killed its process.
        BlendTimedOut: it ran past *cpu_seconds* of CPU or *wall_seconds*.
    """
    header = {
        "op": op,
        "size": size_mm,
        "history": history is not None,
        "kind": type(body).__name__,
        "cpu": cpu_seconds,
    }
    if attempt is not None:
        header["attempt"] = attempt
    blob = write_shapes([body.wrapped, *(edge.wrapped for edge in edges)])
    reply, data = _call(header, blob, wall_seconds)
    if meter is not None and "cpu" in reply:
        meter.seconds = float(reply["cpu"])
    if reply.get("status") != "ok":
        raise BlendFailed(str(reply.get("error", "unknown")))
    parts = read_shapes(data)
    copy: BodyShape = (Solid if header["kind"] == "Solid" else Compound)(parts[0])
    count = len(edges)
    moved = [Edge(TopoDS.Edge_s(shape)) for shape in parts[1 : 1 + count]]
    solids = [Solid(shape) for shape in _children(parts[1 + count])]
    if history is not None:
        faces = _children(parts[2 + count])
        for index, face in zip(reply["generated"], faces, strict=True):
            history.generated.append((moved[index], Face(TopoDS.Face_s(face))))
    return copy, moved, solids


def run_isolated_draft(
    body: BodyShape,
    faces: Sequence[Face],
    direction: gp_Dir,
    plane: gp_Pln,
    angle_deg: float,
    history: OpHistory | None,
    *,
    cpu_seconds: float = BLEND_CPU_SECONDS,
    wall_seconds: float = BLEND_WALL_SECONDS,
) -> tuple[BodyShape, list[Face], list[list[Solid] | None]]:
    """Draft *faces* of *body* (``geometry.kernel.draft.draft_lumps``) in a
    forked child of the warm server: the draft's own crash class
    (DRAFT-SEGFAULT) is the blend's, and so is the cure.

    Returns ``(body', faces', drafted)``: *body'* is a copy of *body* the result
    was built on, *faces'* the faces on it, in order, and *drafted* the solids
    per lump of *body'* (``None`` for a lump with no picked face). The pull
    *direction* and the neutral *plane* cross as their coordinates. *history*,
    when given, receives ``(face', tilted face)`` pairs.

    Raises what :func:`run_isolated` raises.
    """
    axes = plane.Position()
    header = {
        "op": "draft",
        "angle": angle_deg,
        "direction": _xyz(direction),
        "plane": [
            _xyz(axes.Location()),
            _xyz(axes.Direction()),
            _xyz(axes.XDirection()),
        ],
        "history": history is not None,
        "kind": type(body).__name__,
        "cpu": cpu_seconds,
    }
    blob = write_shapes([body.wrapped, *(face.wrapped for face in faces)])
    reply, data = _call(header, blob, wall_seconds)
    if reply.get("status") != "ok":
        raise BlendFailed(str(reply.get("error", "unknown")))
    parts = read_shapes(data)
    copy: BodyShape = (Solid if header["kind"] == "Solid" else Compound)(parts[0])
    count = len(faces)
    moved = [Face(TopoDS.Face_s(shape)) for shape in parts[1 : 1 + count]]
    lumps = parts[1 + count : -1]
    drafted: list[list[Solid] | None] = [
        [Solid(shape) for shape in _children(lump)] if was_drafted else None
        for lump, was_drafted in zip(lumps, reply["drafted"], strict=True)
    ]
    if history is not None:
        for index, face in zip(reply["generated"], _children(parts[-1]), strict=True):
            history.generated.append((moved[index], Face(TopoDS.Face_s(face))))
    return copy, moved, drafted


def draft_plane(header: dict[str, Any]) -> tuple[gp_Dir, gp_Pln]:
    """The pull direction and neutral plane a draft request carries."""
    origin, normal, x_dir = header["plane"]
    plane = gp_Pln(gp_Ax3(gp_Pnt(*origin), gp_Dir(*normal), gp_Dir(*x_dir)))
    return gp_Dir(*header["direction"]), plane


def _xyz(value: Any) -> list[float]:
    return [value.X(), value.Y(), value.Z()]


# --- the wire: frames of (JSON header, binary BRep) ---------------------------------


def write_shapes(shapes: Sequence[TopoDS_Shape]) -> bytes:
    """*shapes* as one binary BRep compound (shared subshapes kept shared)."""
    builder = BRep_Builder()
    compound = TopoDS_Compound()
    builder.MakeCompound(compound)
    for shape in shapes:
        builder.Add(compound, shape)
    sink = io.BytesIO()
    # No triangulation: a blend input carries none in-process either (the
    # working copy is made with copyMesh=False).
    BinTools.Write_s(
        compound,
        sink,
        False,
        False,
        BinTools_FormatVersion.BinTools_FormatVersion_CURRENT,
    )
    return sink.getvalue()


def read_shapes(data: bytes) -> list[TopoDS_Shape]:
    """The shapes :func:`write_shapes` wrote, in order."""
    compound = TopoDS_Shape()
    BinTools.Read_s(compound, io.BytesIO(data))
    return _children(compound)


def make_compound(shapes: Sequence[TopoDS_Shape]) -> TopoDS_Compound:
    builder = BRep_Builder()
    compound = TopoDS_Compound()
    builder.MakeCompound(compound)
    for shape in shapes:
        builder.Add(compound, shape)
    return compound


def _children(shape: TopoDS_Shape) -> list[TopoDS_Shape]:
    out: list[TopoDS_Shape] = []
    it = TopoDS_Iterator(shape)
    while it.More():
        out.append(it.Value())
        it.Next()
    return out


_LENGTHS = struct.Struct("<IQ")


def encode_frame(header: dict[str, Any], data: bytes = b"") -> bytes:
    text = json.dumps(header).encode()
    return _LENGTHS.pack(len(text), len(data)) + text + data


def _recv_exact(
    sock: socket.socket, size: int, deadline: float | None
) -> bytearray | None:
    """Exactly *size* bytes from *sock*, into one preallocated buffer; ``None``
    at EOF. Raises :class:`TimeoutError` at *deadline* (``time.monotonic``)."""
    buffer = bytearray(size)
    view = memoryview(buffer)
    got = 0
    while got < size:
        if deadline is None:
            sock.settimeout(None)
        else:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError
            sock.settimeout(remaining)
        count = sock.recv_into(view[got:])  # socket.timeout is TimeoutError
        if count == 0:
            return None
        got += count
    return buffer


def recv_frame(
    sock: socket.socket, deadline: float | None
) -> tuple[dict[str, Any], bytes] | None:
    """One frame from *sock*; ``None`` at EOF (a partial frame included).
    Raises :class:`TimeoutError` at *deadline*."""
    lengths = _recv_exact(sock, _LENGTHS.size, deadline)
    if lengths is None:
        return None
    head, size = _LENGTHS.unpack(lengths)
    body = _recv_exact(sock, head + size, deadline)
    if body is None:
        return None
    return json.loads(bytes(body[:head])), bytes(body[head:])


def send_frame(sock: socket.socket, header: dict[str, Any], data: bytes = b"") -> None:
    sock.settimeout(None)
    sock.sendall(encode_frame(header, data))


# --- one call: hand two socket pairs to the server, then wait without a lock --------

#: How long the server may take to report a child it forked or reaped.
_REAP_SECONDS = 30.0


#: How often a call somebody may give up asks whether they have.
_STOP_POLL_SECONDS = 0.02


class _Stopped(Exception):
    """*stop* said so."""


def _wait_for_reply(
    sock: socket.socket, deadline: float, stop: Callable[[], bool]
) -> None:
    """Until *sock* has something to read. Raises :class:`_Stopped` when *stop* says
    so, :class:`TimeoutError` at *deadline*."""
    # Given up before the wait began: so, however fast the child was.
    if stop():
        raise _Stopped
    while not select.select([sock], [], [], _STOP_POLL_SECONDS)[0]:
        if stop():
            raise _Stopped
        if time.monotonic() >= deadline:
            raise TimeoutError


def _call(
    header: dict[str, Any], data: bytes, wall_seconds: float
) -> tuple[dict[str, Any], bytes]:
    """The child's reply frame. Raises :class:`BlendCrashed` /
    :class:`BlendTimedOut` when the child could not give one."""
    reply = call_isolated(header, data, wall_seconds, None)
    assert reply is not None  # nobody could stop it
    return reply


def call_isolated(
    header: dict[str, Any],
    data: bytes,
    wall_seconds: float,
    stop: Callable[[], bool] | None,
) -> tuple[dict[str, Any], bytes] | None:
    """:func:`_call`, or ``None`` with the child killed once *stop* says that nobody
    wants the answer any more."""
    deadline = time.monotonic() + wall_seconds
    server = _current()
    op = str(header.get("op"))
    mine, theirs = socket.socketpair()
    status, status_theirs = socket.socketpair()
    with mine, status:
        try:
            server.hand_over(theirs, status_theirs)
        except OSError as exc:
            _discard(server)
            raise BlendCrashed("the blend server went away") from exc
        finally:
            theirs.close()
            status_theirs.close()
        try:
            started = recv_frame(status, time.monotonic() + _REAP_SECONDS)
        except TimeoutError as exc:
            _discard(server)  # it did not even fork: replace it
            raise BlendTimedOut(op) from exc
        if started is None:
            _discard(server)
            raise BlendCrashed("the blend server went away")
        pid = int(started[0]["pid"])
        reply: tuple[dict[str, Any], bytes] | None = None
        timed_out = stopped = False
        try:
            send_frame(mine, header, data)
            if stop is not None:
                _wait_for_reply(mine, deadline, stop)
            reply = recv_frame(mine, deadline)
        except (TimeoutError, _Stopped) as exc:
            stopped = isinstance(exc, _Stopped)
            timed_out = not stopped
            with contextlib.suppress(ProcessLookupError):
                os.kill(pid, signal.SIGKILL)
        except OSError:
            reply = None  # the child died before it read or answered
        try:
            ended = recv_frame(status, time.monotonic() + _REAP_SECONDS)
        except TimeoutError:
            ended = None
    if stopped:
        return None
    if timed_out:
        raise BlendTimedOut(op)
    if ended is None:
        _discard(server)
        raise BlendCrashed("the blend server went away")
    sig = int(ended[0].get("signal", 0))
    if sig in (signal.SIGXCPU, signal.SIGKILL):  # RLIMIT_CPU, soft then hard
        raise BlendTimedOut(op)
    if sig or reply is None or int(ended[0].get("exit", 1)) != 0:
        raise BlendCrashed(f"signal {sig}")
    return reply


# --- the warm server, one per service process --------------------------------------

#: How long a server may take to stop its children and exit when closed.
_STOP_SECONDS = 5.0


#: What an operator reads where the kernel's addresses cannot be fixed.
_ADDRESSES_WARNING = (
    "Shells whose walls just meet may build on one rebuild and be refused on the "
    "next: this system cannot fix the kernel's memory addresses. It needs 64-bit "
    "Linux with glibc's own malloc, and no arena limit in GLIBC_TUNABLES."
)


class _Addresses:
    """Whether the last server started can fix them (``None``: none started)."""

    fixed: bool | None = None


def _note_addresses(fixed: bool) -> None:
    if not fixed and _Addresses.fixed is not False:  # once, not per restart
        _logger.warning("kernel_addresses_not_fixed", detail=_ADDRESSES_WARNING)
    _Addresses.fixed = fixed


def addresses_warning() -> str | None:
    """The ``/readyz`` warning where :mod:`geometry.kernel.steady_memory` does
    not work, known once the blend server has started."""
    return _ADDRESSES_WARNING if _Addresses.fixed is False else None


class _Server:
    """The ``_fillet_worker`` server process and its control socket."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.pid = os.getpid()
        control, theirs = socket.socketpair()
        self._control: socket.socket | None = control
        env = dict(os.environ)
        # The server forks per blend: keep it single-threaded (BLAS pools).
        env.update(OMP_NUM_THREADS="1", OPENBLAS_NUM_THREADS="1", MKL_NUM_THREADS="1")
        # A cap on malloc's heaps saves a single-threaded process nothing, and
        # keeps kernel/steady_memory.py from getting one of its own.
        env.pop("MALLOC_ARENA_MAX", None)
        env.pop("MALLOC_ARENA_TEST", None)
        try:
            self._process = subprocess.Popen(
                [
                    sys.executable,
                    "-m",
                    "geometry.kernel._fillet_worker",
                    str(theirs.fileno()),
                ],
                pass_fds=(theirs.fileno(),),
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                env=env,
                start_new_session=True,
            )
        finally:
            theirs.close()
        self.child_pid = self._process.pid
        try:
            ready = recv_frame(control, time.monotonic() + _START_SECONDS)
        except OSError:  # TimeoutError included
            ready = None
        if ready is None or ready[0].get("status") != "ready":
            self.close()
            raise BlendCrashed("the blend server did not start")
        _note_addresses(bool(ready[0].get("steady")))

    def alive(self) -> bool:
        return self._control is not None and self._process.poll() is None

    def hand_over(self, data: socket.socket, status: socket.socket) -> None:
        """Pass one call's two sockets to the server, which forks the child."""
        with self._lock:
            if self._control is None:
                raise OSError("the blend server is closed")
            self._control.settimeout(None)
            socket.send_fds(self._control, [b"c"], [data.fileno(), status.fileno()])

    def close(self) -> None:
        """Stop the server; idempotent. Closing its control socket lets it kill
        and reap its children first; it is killed if it does not exit."""
        with self._lock:
            control, self._control = self._control, None
        if control is None:
            return
        control.close()
        try:
            self._process.wait(timeout=_STOP_SECONDS)
        except subprocess.TimeoutExpired:
            self._process.kill()
            self._process.wait()


class _Slot:
    """This process's server (``None`` until the first isolated blend)."""

    server: _Server | None = None


#: Held only to start or replace the server, never while a blend runs.
_START_LOCK = threading.Lock()
_SLOT = _Slot()


def _current() -> _Server:
    """This process's live server, started (or replaced) if need be."""
    with _START_LOCK:
        server = _SLOT.server
        if server is not None and server.pid == os.getpid() and server.alive():
            return server
        _SLOT.server = None
        if server is not None and server.pid == os.getpid():
            server.close()
        server = _SLOT.server = _Server()
        return server


def _discard(server: _Server) -> None:
    """Drop *server* (found dead or wedged) so the next call starts another."""
    with _START_LOCK:
        if _SLOT.server is server:
            _SLOT.server = None
    server.close()


#: The name of :func:`prewarm`'s thread (a test joins it to know it is done).
PREWARM_THREAD = "blend-server-prewarm"


def prewarm() -> threading.Thread:
    """Start this process's server now, in the background
    (``BLEND_SERVER_PREWARM``, on by default); the first blend then skips the
    5-9 s start. Returns the starting thread."""

    def start() -> None:
        with contextlib.suppress(BlendCrashed):
            _current()

    thread = threading.Thread(target=start, name=PREWARM_THREAD, daemon=True)
    thread.start()
    return thread


def shutdown() -> None:
    """Stop this process's blend server, if it has one (tests, shutdown)."""
    with _START_LOCK:
        server, _SLOT.server = _SLOT.server, None
    if server is not None and server.pid == os.getpid():
        server.close()


atexit.register(shutdown)


def server_pid() -> int | None:
    """The running blend server's pid (tests)."""
    with _START_LOCK:
        server = _SLOT.server
        if server is None or not server.alive():
            return None
        return server.child_pid
