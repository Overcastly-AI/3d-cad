"""Run a kernel call at the same memory addresses every time (SHELL-REFUSAL-FLIP).

Some OCCT algorithms walk hash maps keyed by the ADDRESSES of their shapes
(``BRepOffset_MakeOffset::BuildOffsetByArc``, OCCT 7.9.3). Where a result is close
to degenerate the order decides whether it comes out at all: the same body was
shelled on one rebuild and refused on the next. Nothing about the body tells which
ones do that (a leaning rib sunk 0.0 or 0.5 mm into its plate always built, sunk
0.1 mm it built one time in four, with the same faces), so the order is fixed.

:func:`run` is for a process that does one job and exits: a forked child of the
blend server (``kernel/_fillet_worker.py``). It reserves the whole address space
(``PROT_NONE``, no memory behind it) except a few fixed places, then runs the call in
a new thread. glibc gives that thread a heap of its own, the heap can only go to
the first of those places, and it is empty: every address the call sees follows
from what it allocates. A different *attempt* first leaves its own fixed pattern
of holes there, so the call meets its shapes in another order, the same one in
every process.

What else could reach that heap is held still: Python's garbage collector is off
(it would free shapes at a moment that depends on the process), Python's own
allocator has free room from the start (:func:`warm`), and glibc's moving
thresholds are pinned.

It takes no privilege (turning address randomization off does, in a container),
only glibc and Linux. Elsewhere the call just runs. The blend server tries it
once when it starts (:func:`holds`), and geometry's ``/readyz`` carries a warning
where it does not work.
"""

import ctypes
import gc
import os
import sys
import threading
from collections.abc import Callable

_MB = 1 << 20
#: glibc's heap for one thread, and its alignment (``HEAP_MAX_SIZE``, 64-bit).
_HEAP = 64 * _MB
#: Where the heaps go: low enough for a 39-bit address space (small ARM boards),
#: and nowhere near where Linux puts a program, its libraries or its stack.
_BASE = 0x20_0000_0000
_HEAPS = 48
#: The places left open: one heap each, too far apart for anything larger, and
#: one more above them for thread stacks and Python's own arenas, which the
#: kernel fills first and which no heap fits in.
_OPEN = [(_BASE + 2 * i * _HEAP, _BASE + (2 * i + 1) * _HEAP) for i in range(_HEAPS)]
_OPEN.append((_BASE + 2 * _HEAPS * _HEAP, _BASE + 2 * _HEAPS * _HEAP + 48 * _MB))

_PROT_NONE = 0
#: private, anonymous, no memory reserved, never over an existing mapping
_MAP_FLAGS = 0x02 | 0x20 | 0x4000 | 0x100000
_M_TRIM_THRESHOLD, _M_MMAP_THRESHOLD = -1, -3
#: The ends an address space can have (x86-64, ARM 48 and 39 bit).
_ENDS = (1 << 48, (1 << 47) - 4096, 1 << 39)

_HOLES = 4096


class _Unavailable(RuntimeError):
    """This system cannot hold the addresses still."""


def warm() -> list[list[bytes]]:
    """Free room in every size class of Python's allocator, for as long as the
    returned list lives: a call then takes its Python objects from there and
    the allocator does not grow in the middle of it. Once per server."""
    kept: list[list[bytes]] = []
    for size in range(1, 480, 16):
        per_pool = 16384 // (size + 48)
        row = [bytes(size) for _ in range(16 * per_pool)]
        kept.append(row[:: max(1, per_pool // 2)])
    return kept


def _libc() -> ctypes.CDLL:
    if not sys.platform.startswith("linux") or sys.maxsize < 1 << 40:
        raise _Unavailable("not 64-bit Linux")
    libc = ctypes.CDLL(None, use_errno=True)
    try:
        libc.gnu_get_libc_version  # noqa: B018 - glibc only
        libc.mallopt.argtypes = [ctypes.c_int, ctypes.c_int]
    except AttributeError as exc:
        raise _Unavailable("not glibc") from exc
    libc.mmap.restype = ctypes.c_void_p
    libc.mmap.argtypes = [
        ctypes.c_void_p,
        ctypes.c_size_t,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_long,
    ]
    libc.malloc.restype = ctypes.c_void_p
    libc.malloc.argtypes = [ctypes.c_size_t]
    libc.free.argtypes = [ctypes.c_void_p]
    return libc


def _mapped() -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    with open("/proc/self/maps") as maps:
        for line in maps:
            low, high = line.split(" ", 1)[0].split("-")
            if int(low, 16) < 1 << 48:  # not the kernel's own page
                out.append((int(low, 16), int(high, 16)))
    return out


def _use_up_spare_heaps(libc: ctypes.CDLL) -> None:
    """Hold every heap a finished (or, after a fork, a lost) thread left behind:
    a new thread is given one of those before it is given a new one."""
    before = _mapped()
    hold = threading.Event()
    for _ in range(1000):
        got: list[int] = []
        ready = threading.Event()

        def idle(got: list[int] = got, ready: threading.Event = ready) -> None:
            got.append(int(libc.malloc(64) or 0))
            ready.set()
            hold.wait()

        threading.Thread(target=idle, daemon=True).start()
        ready.wait()
        if not any(low <= got[0] < high for low, high in before):
            return
    raise _Unavailable("no new heap")


def _reserve(libc: ctypes.CDLL) -> None:
    """Take every free address but :data:`_OPEN`."""

    def take(low: int, high: int) -> bool:
        got = libc.mmap(low, high - low, _PROT_NONE, _MAP_FLAGS, -1, 0)
        return got == low

    mapped = _mapped()
    if any(low < _OPEN[-1][1] and high > _BASE for low, high in mapped):
        raise _Unavailable("the fixed addresses are taken")
    top = max(high for _low, high in mapped)
    if not any(end <= top or take(top, end) for end in _ENDS):
        raise _Unavailable("the top of the address space is unknown")
    for _ in range(8):  # the reading and the taking may themselves map memory
        at, free = 0x10000, False
        for low, high in sorted([*_mapped(), *_OPEN]):
            if low > at:
                free = True
                take(at, low)
            at = max(at, high)
        if not free:
            return
    raise _Unavailable("the address space could not be reserved")


def _leave_holes(libc: ctypes.CDLL, attempt: int) -> None:
    """Attempt *attempt*'s pattern of free blocks (none for the first)."""
    if attempt == 0:
        return
    state = (attempt * 2654435761) & 0x7FFFFFFF
    blocks = (ctypes.c_void_p * _HOLES)()
    for index in range(_HOLES):
        state = (state * 1103515245 + 12345) & 0x7FFFFFFF
        blocks[index] = libc.malloc(24 + 16 * ((state >> 16) % 30))
    for index in range(_HOLES):
        state = (state * 1103515245 + 12345) & 0x7FFFFFFF
        if state >> 16 & 1:
            libc.free(blocks[index])


class _State:
    given_up = False


def give_up() -> None:
    """Stop trying in this process and its forks: :func:`holds` said no."""
    _State.given_up = True


def holds() -> bool:
    """Whether this system can hold the addresses still, tried in a fork."""
    pid = os.fork()
    if pid == 0:
        code = 1
        try:
            code = 0 if run(lambda: None, 0)[1] else 1
        finally:
            os._exit(code)
    return os.waitpid(pid, 0)[1] == 0


def run[T](call: Callable[[], T], attempt: int) -> tuple[T, bool]:
    """What *call* returns (or raises), and whether it ran at fixed addresses.

    Only in a process that exits afterwards: its address space stays reserved.
    """
    if _State.given_up:
        return call(), False
    try:
        libc = _libc()
        gc.disable()
        libc.mallopt(_M_MMAP_THRESHOLD, _HEAP // 2)
        libc.mallopt(_M_TRIM_THRESHOLD, 1 << 30)
        _use_up_spare_heaps(libc)
        _reserve(libc)
    except (_Unavailable, OSError):
        return call(), False
    done: list[T] = []
    failed: list[BaseException] = []
    steady: list[bool] = []

    def work() -> None:
        try:
            at = int(libc.malloc(64) or 0)
            steady.append(_OPEN[-2][0] <= at < _OPEN[-2][1])
            _leave_holes(libc, attempt)
            done.append(call())
        except BaseException as exc:
            failed.append(exc)

    thread = threading.Thread(target=work)
    thread.start()
    thread.join()
    if failed:
        raise failed[0]
    return done[0], steady[0]
