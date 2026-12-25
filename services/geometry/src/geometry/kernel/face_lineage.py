"""What a face used to be (APPEARANCE-PER-FACE).

A face reference resolves by the face's one present name, and refuses when there
is any doubt (:mod:`geometry.kernel.naming`). A colour can say more: when a face
is split, every piece of it keeps the colour, as in Fusion 360 and SolidWorks.
So each face also carries its PAST, every name it or the face it was cut from
has held. The past never names a face and no modelling reference reads it.

Some faces have no name of their own and no past that is theirs alone: a sweep's
side, a face of an imported solid, two pieces with the same neighbours. Such a
face is marked once, at the feature that leaves it so, with a digest of its place
AMONG the others it could be taken for (:func:`place_mark`), after the name they
share or the feature that made them. The place alone would be a guess: a piece
moved to where another was has that one's place. All of them in the same places
are the same faces, and when any has moved, no mark matches and the colour is
dropped rather than put on a face that merely took another's place.

A digest inside a name covers feature ids, and a copy of the part has new ones.
So digests are made of the ids the features had when their faces were first named
(:func:`digests_named_by`, :func:`as_first_named`), and the copy's names hold the
digests the original's do (``loft_wire.topo_names``). :func:`digest_of` remembers
what each stands for, and :func:`spelled_out` tells.
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportUnknownArgumentType=false
# pyright: reportAttributeAccessIssue=false, reportUnknownParameterType=false

import hashlib
import json
import re
import threading
import uuid
from collections.abc import Generator, Mapping, Sequence
from contextlib import contextmanager
from contextvars import ContextVar
from types import MappingProxyType

from loft_wire.topo_names import rename_topo_name
from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.BRepTools import BRepTools
from OCP.gp import gp_Pnt
from OCP.TopAbs import TopAbs_VERTEX
from OCP.TopExp import TopExp
from OCP.TopoDS import TopoDS, TopoDS_Shape
from OCP.TopTools import TopTools_IndexedMapOfShape

#: Decimal places (mm) a spot reads a coordinate to: far coarser than kernel
#: noise, far finer than any edit.
_SPOT_DIGITS = 4


def _rounded(point: gp_Pnt) -> list[float]:
    # ``+ 0.0`` turns -0.0 into 0.0, so one place has one spelling.
    return [round(c, _SPOT_DIGITS) + 0.0 for c in (point.X(), point.Y(), point.Z())]


def face_spot(shape: TopoDS_Shape) -> str:
    """32 hex digits for the shape and place of face *shape*: its surface type,
    its corners, and a point in the middle of its parameter range (which tells
    apart two halves of one cylinder between the same corners)."""
    face = TopoDS.Face_s(shape)
    surface = BRepAdaptor_Surface(face, False)
    umin, umax, vmin, vmax = BRepTools.UVBounds_s(face)
    middle = surface.Value((umin + umax) / 2, (vmin + vmax) / 2)
    corners = TopTools_IndexedMapOfShape()
    TopExp.MapShapes_s(face, TopAbs_VERTEX, corners)
    points = sorted(
        _rounded(BRep_Tool.Pnt_s(TopoDS.Vertex_s(corners.FindKey(i))))
        for i in range(1, corners.Extent() + 1)
    )
    # The enum's integer, not its name, which a binding may spell differently.
    record = [int(surface.GetType()), _rounded(middle), points]
    return hashlib.sha256(json.dumps(record).encode("ascii")).hexdigest()[:32]


def place_mark(own: str, group: Sequence[str]) -> str:
    """The mark of the face at spot *own*, one of the faces at spots *group*."""
    return digest_of(json.dumps([own, sorted(group)]), keep=False)


#: What the digests made in this process stand for, oldest first. A bound on
#: memory only: a name whose digest is not here cannot follow a copy, and the
#: copy then shows that face uncoloured.
_TEXTS: dict[str, str] = {}
_TEXTS_LOCK = threading.Lock()
_MAX_TEXTS = 50_000

#: The present id of each copied feature -> the id its faces were first named
#: with, for the rebuild running now. Empty for a part that is not a copy.
_FIRST_IDS: ContextVar[Mapping[str, str]] = ContextVar(
    "loft_first_ids", default=MappingProxyType({})
)


@contextmanager
def digests_named_by(first_ids: Mapping[str, str]) -> Generator[None]:
    """Make the digests in names given in this block of *first_ids*."""
    token = _FIRST_IDS.set(first_ids)
    try:
        yield
    finally:
        _FIRST_IDS.reset(token)


def as_first_named(name: str) -> str:
    """*name* (or a label) as the part this one is a copy of spells it: the text
    a digest is made of."""
    first_ids = _FIRST_IDS.get()
    return rename_topo_name(name, first_ids) if first_ids else name


def first_id(feature_id: uuid.UUID) -> uuid.UUID:
    """*feature_id* as the part this one is a copy of has it. EVERY id geometry
    derives from a feature's must be derived from this one: documents stores
    such ids (a material, a name, a color), and a copy cannot rewrite them."""
    found = _FIRST_IDS.get().get(str(feature_id))
    return feature_id if found is None else uuid.UUID(found)


#: A digest that covers feature ids: a shortened label, or the neighbours of a
#: split face's piece (:mod:`geometry.kernel.naming`).
_DIGEST = re.compile(r"(?::#|/)([0-9a-f]{32})")

#: The most one name's digests may spell out, in characters.
_MAX_SPELLED = 8192


def digest_of(text: str, *, keep: bool = True) -> str:
    """The 32 hex digits that stand for *text* inside a name."""
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()[:32]
    if keep:
        with _TEXTS_LOCK:
            _TEXTS[digest] = text
            while len(_TEXTS) > _MAX_TEXTS:
                del _TEXTS[next(iter(_TEXTS))]
    return digest


def spelled_out(name: str) -> dict[str, str]:
    """What each digest in *name* stands for, and each digest inside those.
    Empty when one is not known, or when it is too much to store."""
    found: dict[str, str] = {}
    todo = [name]
    while todo:
        for digest in _DIGEST.findall(todo.pop()):
            if digest in found:
                continue
            text = _TEXTS.get(digest)
            if text is None:
                return {}
            found[digest] = text
            if sum(map(len, found.values())) > _MAX_SPELLED:
                return {}
            todo.append(text)
    return dict(sorted(found.items()))
