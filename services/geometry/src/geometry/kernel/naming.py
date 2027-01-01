"""History-based face and edge names (DESIGN-INTENT-REFS, docs/RESEARCH.md).

WHY. Every stage-1 signature tier (:mod:`geometry.kernel.faces`,
:mod:`geometry.kernel.edges`) re-finds a picked face or edge by WHERE it is.
An early dimension edit moves things, and some moves no geometric invariant
survives: a 1.5 deg drafted wall that moves 5 mm along X also shifts 0.13 mm
within its own plane, so the face tiers (which pin the in-plane centroid) lose
it, and the corner edges picked against it go with it. Fusion 360, SolidWorks
and Onshape keep such picks because they name a face by HOW IT WAS MADE ("the
side Extrude1 swept from sketch line e2, tilted by Draft1"), not by where it is.
This module is that name.

WHAT A NAME IS. A face name is ``"<feature id>:<label>"``, a pure function of
the feature tree, never of a coordinate:

* an op that CREATES a face names it from what generated it (OCCT history): an
  extrude's side face from its sketch entity id (``side:e2``) and its caps
  (``start`` / ``end``); a fillet or chamfer face from the name of the edge it
  replaced;
* an op that MODIFIES a face in place (a draft tilting it) passes the face's old
  name to the new face;
* every other face KEEPS its name if the op kept it: the same OCCT shape, or
  (when the op rebuilt its boundary) the same supporting surface
  (:class:`~geometry.kernel.provenance.SurfaceKey`, compared exactly).

An edge name is the canonical pair of its two face names.

REFUSE, NEVER GUESS. A wrong name is worse than no name, because a wrong name
moves a fillet to the wrong corner with no error. So every doubt is ``None``,
and ``None`` means "use the old geometric tiers, exactly as before":

* a face two sources claim (two names on one surface, or a named and an
  unnamed face on one surface) gets no name;
* a name two faces end up holding (a face split by a cut, coplanar pattern
  copies) is withdrawn from all of them, unless exactly one holder kept the
  original OCCT shape, which is then certainly the named face; the pieces
  of a split face are instead named by their neighbours (step 2,
  :func:`_qualify_splits`), and a piece whose neighbourhood does not pin it
  stays unnamed;
* an edge whose two faces are not both named, or whose pair names more than one
  edge, gets no name;
* an op with no naming hook names the faces it creates ``None``.

DETERMINISM. Names are built from feature ids, sketch entity ids and OCCT
history, all pure functions of the tree, and the walk orders are OCCT's
deterministic explorer orders. A rebuild-cache fork re-anchors the names on the
copied body face for face (:meth:`BodyNames.fork`), so a resumed rebuild names
exactly what a cold one does (``tests/test_naming.py``).
"""
# pyright: reportMissingTypeStubs=false, reportUnknownMemberType=false
# pyright: reportUnknownVariableType=false, reportAttributeAccessIssue=false
# pyright: reportUnknownArgumentType=false, reportUnknownParameterType=false

import json
import math
import uuid
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace

from build123d import Edge, Face
from OCP.BRep import BRep_Tool
from OCP.BRepClass import BRepClass_FaceClassifier
from OCP.TopAbs import (
    TopAbs_EDGE,
    TopAbs_FACE,
    TopAbs_IN,
    TopAbs_OUT,
    TopAbs_VERTEX,
)
from OCP.TopExp import TopExp
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Shape
from OCP.TopTools import (
    TopTools_IndexedDataMapOfShapeListOfShape,
    TopTools_IndexedMapOfShape,
)

from geometry.kernel.clean_history import MergedFaces
from geometry.kernel.face_lineage import (
    as_first_named,
    digest_of,
    face_spot,
    place_mark,
    spelled_out,
)
from geometry.kernel.face_overlap import (
    CLASSIFY_TOL,
    Region,
    interior_points,
    near_any,
    overlap,
)
from geometry.kernel.occt_lists import items_of
from geometry.kernel.provenance import (
    CopiedFaces,
    SurfaceKey,
    explore_faces,
    surface_key,
)
from geometry.kernel.types import BodyShape

#: A name longer than this is replaced by a digest of its label. Nested names
#: (a fillet face is named from an edge, which is named from two faces) would
#: otherwise grow with every level; 128 bits of SHA-256 keep them unique.
_MAX_NAME_CHARS = 256


def face_name(feature_id: uuid.UUID, label: str) -> str:
    """The name of a face *feature_id* created, from its generator *label*."""
    name = f"{feature_id}:{label}"
    if len(name) <= _MAX_NAME_CHARS:
        return name
    return f"{feature_id}:#{digest_of(as_first_named(label))}"


def edge_name(a: str, b: str) -> str:
    """The name of the edge between faces named *a* and *b* (order-free).

    JSON-encoded so that no pair of face names can spell another pair."""
    return json.dumps(sorted((a, b)), separators=(",", ":"))


#: An op's naming hook: faces of its raw result, each with its name (or ``None``).
NameHook = Sequence[tuple[Face, str | None]]


@dataclass
class OpHistory:
    """Where a kernel op's new faces came from, filled in by the op.

    ``generated`` pairs each SOURCE subshape of the op's input (a filleted edge,
    a drafted face, a profile edge) with a face of the op's raw result it
    produced. ``start`` / ``end`` are a prism's two caps. The kernel op reports
    OCCT history only; turning it into names is the feature layer's job, because
    only it knows the feature id and the sources' names.
    """

    generated: list[tuple[Edge | Face, Face]] = field(
        default_factory=list[tuple[Edge | Face, Face]]
    )
    #: A sweep's side faces: the profile edge, the path edge that carried it
    #: (``None`` for a twist, which runs one straight spine of its own), and the
    #: raw face. Its raw caps are ``start`` / ``end`` in the path's direction.
    swept: list[tuple[Edge, Edge | None, Face]] = field(
        default_factory=list[tuple[Edge, Edge | None, Face]]
    )
    start: Face | None = None
    end: Face | None = None
    #: Faces the op itself labels by their ROLE in its own construction, where
    #: the source is not a subshape of the input: a sheet-metal fold's faces by
    #: the edge of the cross-section it swept (``bend_inner``, ``outer``,
    #: ``tip``...), and its caps by the face the picked edge ends on there.
    #: ``None`` is a face the op made but cannot label (it stays unnamed).
    labelled: list[tuple[str | None, Face]] = field(
        default_factory=list[tuple[str | None, Face]]
    )
    #: The faces the op's ``clean`` MERGED, in order
    #: (:mod:`geometry.kernel.clean_history`): each merged face carries the
    #: names of all the faces it was made from (:func:`carry_names`).
    merged: list[MergedFaces] = field(default_factory=list[MergedFaces])
    #: The copy of the input the op worked on, when it did not work on the
    #: input itself (a fillet): the result's untouched faces are this copy's.
    worked_on: BodyShape | None = None


#: A free-form face's identity across an op: its supporting ``Geom_Surface``
#: OBJECT (compared by handle, never by value) and the 3x4 matrix of its
#: location. A boolean or ``clean`` that re-bounds a B-spline face keeps the very
#: same surface object, and pattern copies (which share one ``TShape`` at
#: different locations) differ in the matrix, so this tells copies apart.
GeomKey = tuple[object, tuple[float, ...]]


#: A name as a face of ONE body has held it: the body the name was given on (its
#: base feature's id), and the name. A cut through two bodies gives a face of each
#: the same name; a face keeps the body it was named on when the bodies are joined.
HeldName = tuple[str, str]


#: For each name of a joined face, what it stood for when it was joined.
Regions = Mapping[str, tuple[Region, ...]]


@dataclass(frozen=True)
class _Entry:
    face: TopoDS_Shape
    name: str | None
    key: SurfaceKey | None
    #: Set only for a face without a :class:`SurfaceKey` (free-form).
    geom: GeomKey | None = None
    #: The name before split qualification (:func:`_qualify_splits`): equal to
    #: ``name`` for an unsplit face, ``None`` exactly when ``name`` is.
    base: str | None = None
    #: The OTHER names this face answers to: the faces a ``clean`` merged into
    #: it (:func:`_merge_entries`). Empty whenever ``name`` is ``None``.
    aliases: frozenset[str] = frozenset()
    #: On a face made of several: each of its names (``base`` too, once known) with
    #: the faces it stood for when they became one, copied. An alias lives only while
    #: the face still has some of that region (:meth:`_Regions.left`).
    regions: Regions = field(default_factory=dict[str, tuple[Region, ...]])
    #: The part ``name`` stood for has been cut away, and ``aliases`` name what is
    #: left. The entry keeps its name (the names of split pieces beside it are made
    #: from it); what the body hands out is one of the others (:func:`_held`).
    outlived: bool = False
    #: Every name the face, or the face it was cut from, has held so far, and on
    #: which body (:mod:`geometry.kernel.face_lineage`). Never read by a name rule: a
    #: reference resolves by ``name`` and ``aliases`` alone.
    past: frozenset[HeldName] = frozenset()

    def __post_init__(self) -> None:
        # ``aliases`` is the ONE list of a face's other names. A FaceName carries a
        # list of its own, which nothing here would ever shorten, so a name that is
        # gone would go on being answered to: a plain str is all that gets in.
        for name in (self.name, self.base, *self.aliases):
            assert name is None or type(name) is str, "a FaceName inside an entry"
        assert not self.aliases or self.aliases <= self.regions.keys(), (
            "an alias without the region it stands for"
        )


class FaceName(str):
    """A face name that also answers to *aliases*: the names of the faces a
    ``clean`` merged into this one (a flange's cap merged into the base
    flange's flush side face is both). It IS its primary name as a ``str``
    (equality, hashing, JSON, edge names), so only the named tier
    (:func:`geometry.kernel.faces.named_match`) sees the aliases."""

    aliases: frozenset[str]
    #: From an op that merged faces itself: the faces each name stands for
    #: (:attr:`_Entry.regions`). Empty on the names a body hands out.
    regions: Regions
    #: What the face was called although that part of it is gone. A reference saved
    #: under it is this face only where the face still has the stored shape
    #: (:func:`geometry.kernel.faces.was_called`).
    former: str | None
    #: On a name a body hands out: the part of the face each alias stands for, for
    #: an edge of that face (:mod:`geometry.kernel.edge_sides`).
    parts: Regions
    #: Where the face's name among the :attr:`BodyNames.earlier` is another: that
    #: name, alone in a tuple (the face may have had none).
    then: tuple[str | None] | None = None

    def __new__(
        cls,
        name: str,
        aliases: frozenset[str],
        regions: Regions | None = None,
        former: str | None = None,
        parts: Regions | None = None,
    ) -> "FaceName":
        made = super().__new__(cls, name)
        made.aliases = aliases
        made.regions = regions or {}
        made.former = former
        made.parts = parts or {}
        return made


def then_of(name: str | None) -> str | None:
    """The name the face called *name* has among the :attr:`BodyNames.earlier`."""
    then = getattr(name, "then", None)
    return name if then is None else then[0]


def with_then(name: str | None, then: str | None) -> str | None:
    """*name*, telling *then* as its :func:`then_of`."""
    if name is None or then == name:
        return name
    if isinstance(name, FaceName):
        made = FaceName(name, name.aliases, name.regions, name.former, name.parts)
    else:
        made = FaceName(name, frozenset())
    made.then = (then,)
    return made


def named_after(feature_id: uuid.UUID, label: str, name: str | None) -> str | None:
    """``"<feature id>:<label>:<name>"``, then as now: a face made from the one (or
    from the edge) called *name*. ``None`` when that has no name."""
    if name is None:
        return None
    then = then_of(name)
    return with_then(
        face_name(feature_id, f"{label}:{carried(name)}"),
        None if then is None else face_name(feature_id, f"{label}:{carried(then)}"),
    )


def carried(name: str) -> str:
    """The name a face is CARRIED under: *name*, or the outlived one. Whatever is
    named after a face (a fillet, a copy, a flange's cap) is named after this, so a
    part cut away from the face renames nothing else."""
    return getattr(name, "former", None) or name


def _key_of(face: TopoDS_Shape) -> SurfaceKey | None:
    return surface_key(Face(TopoDS.Face_s(face)))


def _geom_of(face: TopoDS_Shape) -> GeomKey:
    location = TopLoc_Location()
    surface = BRep_Tool.Surface_s(TopoDS.Face_s(face), location)
    matrix = location.Transformation()
    return (
        surface,
        tuple(matrix.Value(row, col) for row in (1, 2, 3) for col in (1, 2, 3, 4)),
    )


def _entry(face: TopoDS_Shape, name: str | None) -> _Entry:
    key = _key_of(face)
    return _Entry(face, name, key, _geom_of(face) if key is None else None, name)


def _named(face: TopoDS_Shape, name: str | None) -> _Entry:
    """The entry of a face an op's hook calls *name*.

    A :class:`FaceName` made by the op says what each of its names stands for, and
    keeps the ones it can. One that a body handed out does not: the op moved or
    tilted the face (a draft), so nothing can tell later which part is whose, and
    the other names are dropped. A face that had outlived its first name has it
    still, and the name of what was left stands for all of it.
    """
    if not isinstance(name, FaceName):
        return _entry(face, name)
    if name.former is None:
        known = name.aliases & name.regions.keys()
        entry = _entry(face, str(name))
        return replace(entry, aliases=known, regions=name.regions if known else {})
    if name.aliases:
        return _entry(face, None)  # several are left, and nothing says which is where
    left = str(name)
    return replace(
        _entry(face, str(name.former)),
        aliases=frozenset({left}),
        regions={left: (Region.kept(face),)},
        outlived=True,
    )


class BodyNames:
    """The names of one body's faces, keyed by OCCT face identity.

    Keyed by identity (``hash`` + ``IsSame``, which compares the location too,
    so two pattern copies sharing one ``TShape`` are two faces), never by
    enumeration index: an OCCT op may rewrite a shared subshape in place, and an
    index-aligned list would then silently name the wrong face. A face this map
    does not hold simply has no name.

    ``copies`` names the faces a ``body``-scope mirror or pattern of a cut made,
    after the faces they copy, for the readers that only ask what a face IS (the
    hole callout, :meth:`described_names`). It is kept apart because every name
    here takes part in resolving STORED references: naming the copies among them
    renamed the faces a copy merged with, and saved picks stopped resolving.

    ``earlier`` holds the names and pasts these faces would have if sweeps, twists
    and trimmed extrudes still named nothing, as they did at first. Colors stored then
    go by it (:mod:`geometry.appearance`): a face of one had a mark of its own, or the
    name of the face it was joined to, and no rule on today's names tells which.
    ``None`` while the part has no such feature. No pick is resolved by it.
    """

    __slots__ = (
        "_entries",
        "_hashed",
        "_noted",
        "_surfaces",
        "copies",
        "earlier",
    )

    def __init__(
        self,
        entries: Iterable[_Entry] = (),
        copies: "BodyNames | None" = None,
        noted: str | None = None,
        earlier: "BodyNames | None" = None,
    ) -> None:
        self.copies = copies
        self.earlier = earlier
        #: The body whose id every past here was brought up to date for.
        self._noted = noted
        self._entries: tuple[_Entry, ...] = tuple(entries)
        # Built when first read: a rebuild-cache rung is mostly copied, never asked.
        self._hashed: dict[int, list[_Entry]] | None = None
        self._surfaces: dict[SurfaceKey | GeomKey, list[_Entry]] | None = None

    @property
    def _by_hash(self) -> dict[int, list[_Entry]]:
        """The entries by their face's OCCT hash."""
        if self._hashed is None:
            hashed: dict[int, list[_Entry]] = {}
            for entry in self._entries:
                hashed.setdefault(hash(entry.face), []).append(entry)
            self._hashed = hashed
        return self._hashed

    @classmethod
    def of_pairs(cls, pairs: Iterable[tuple[Face, str | None]]) -> "BodyNames":
        """Entries for explicit ``(face, name)`` pairs (an op's naming hook)."""
        return cls(_named(face.wrapped, name) for face, name in pairs)

    def _as_held(self, face: TopoDS_Shape, at: int) -> _Entry | None:
        """The entry of the very *face* (its hash is *at*), if carrying it on would
        not change it: a nameless entry that remembers a base would lose it."""
        for entry in self._by_hash.get(at, ()):
            if face.IsEqual(entry.face):
                settled = entry.name is not None or entry.base is None
                return entry if settled else None
        return None

    def _lookup(self, face: TopoDS_Shape) -> _Entry | None:
        for entry in self._by_hash.get(hash(face), ()):
            if face.IsSame(entry.face):
                return entry
        return None

    def _on_surface(self, key: SurfaceKey | None, geom: GeomKey | None) -> list[_Entry]:
        """The entries on the same supporting surface: the same
        :class:`SurfaceKey`, or for a free-form face the same surface object at
        the same location."""
        surface = geom if key is None else key
        if surface is None:
            return []
        if self._surfaces is None:
            surfaces: dict[SurfaceKey | GeomKey, list[_Entry]] = {}
            for entry in self._entries:
                held = entry.geom if entry.key is None else entry.key
                if held is not None:
                    surfaces.setdefault(held, []).append(entry)
            self._surfaces = surfaces
        return self._surfaces.get(surface, [])

    def name_of(self, face: Face) -> str | None:
        """The name of *face*, or ``None`` when it has none (or is not held)."""
        return self._handed(face.wrapped)

    def _handed(self, face: TopoDS_Shape) -> str | None:
        entry = self._lookup(face)
        name = None if entry is None else _held(entry)
        if name is None or self.earlier is None:
            return name
        return with_then(name, self.earlier._handed(face))

    def lineage_of(self, face: TopoDS_Shape) -> tuple[str | None, frozenset[HeldName]]:
        """The name of *face* (aliases included) and its :attr:`_Entry.past`."""
        entry = self._lookup(face)
        if entry is None:
            return None, frozenset()
        # A color is stored under the name the entry has, outlived or not.
        return _held(replace(entry, outlived=False)), entry.past

    def with_past(self, more: Mapping[int, HeldName]) -> "BodyNames":
        """These names with one more past name for some entries, by position."""
        return BodyNames(
            (
                replace(entry, past=entry.past | {more[index]})
                if index in more
                else entry
                for index, entry in enumerate(self._entries)
            ),
            self.copies,
            self._noted,
            self.earlier,
        )

    def as_earlier(self) -> "BodyNames":
        """:attr:`earlier`, or these where the two are the same."""
        return self if self.earlier is None else self.earlier

    def with_earlier(self, earlier: "BodyNames") -> "BodyNames":
        return BodyNames(self._entries, self.copies, self._noted, earlier)

    def face_names(self, body: BodyShape) -> list[str | None]:
        """Names aligned with ``body.faces()`` (the enumeration every resolver
        and the selection overlay walk); a merged face's is a
        :class:`FaceName` carrying its aliases."""
        return [self._handed(face) for face in explore_faces(body)]

    def described_name_of(self, face: Face) -> str | None:
        """:meth:`name_of`, or what :attr:`copies` calls a face it leaves unnamed.
        Never store it in a reference, and never resolve one with it."""
        name = self.name_of(face)
        if name is not None or self.copies is None:
            return name
        return self.copies.name_of(face)

    def fork(self, body: CopiedFaces) -> "BodyNames":
        """These names re-anchored on a ``BRepBuilderAPI_Copy`` of their body (a
        rebuild-cache rung).

        The copy keeps the explorer order face for face (the same alignment
        :meth:`~geometry.kernel.provenance.FaceProvenanceRecorder.fork` relies
        on). A copy that walks to a different face count is not trusted: the
        fork then holds no names, which degrades to the geometric tiers rather
        than misnaming anything. A free-form face's surface identity is read
        again on the copy (the copy has its own surface objects).
        """
        if not body.faces:
            return BodyNames()
        # The entries are in the body's own face order as a rule; one that is not
        # where it should be is looked up.
        guesses: Sequence[_Entry | None] = self._entries
        if len(guesses) != len(body.faces):
            guesses = [None] * len(body.faces)
        entries: list[_Entry] = []
        for face, twin, guess in zip(body.faces, body.copies, guesses, strict=True):
            here = guess is not None and face.IsSame(guess.face)
            entry = guess if here else self._lookup(face)
            if entry is not None:
                # Everything else about the entry goes with the face.
                geom = None if entry.key is not None else _geom_of(twin)
                entries.append(replace(entry, face=twin, geom=geom))
        copies = None if self.copies is None else self.copies.fork(body)
        earlier = None if self.earlier is None else self.earlier.fork(body)
        return BodyNames(entries, copies, self._noted, earlier)


def _held(entry: _Entry) -> str | None:
    if entry.name is None or not entry.aliases:
        return entry.name
    if entry.outlived:
        first = min(entry.aliases)
        others = entry.aliases - {first}
        return FaceName(first, others, former=entry.name, parts=entry.regions)
    return FaceName(entry.name, entry.aliases, parts=entry.regions)


def carry_names(
    body: BodyShape,
    sources: Sequence[BodyNames],
    generated: NameHook = (),
    merged: Sequence[MergedFaces] = (),
    copied: NameHook = (),
    owner: uuid.UUID | None = None,
    once_nameless: frozenset[str] = frozenset(),
) -> BodyNames:
    """Name every face of *body*, the result of an op on the bodies *sources*
    names, plus the faces the op's hook named in *generated*.

    *merged* are the faces the op's ``clean`` merged
    (:attr:`OpHistory.merged`). Each merged face is named first, from the
    faces it was made from (:func:`_merge_entries`), and then counts as a
    source face: the same face, or a face on its surface, takes its name and
    its aliases.

    Per face, the first rule that finds anything decides:

    1. IDENTITY - the face IS a face a source or the hook holds (``IsSame``);
    2. SURFACE - the face lies on the supporting surface of source faces (the op
       re-bounded it: a boolean trimmed it, a fillet cut its corner). "The same
       surface" is the exact :class:`SurfaceKey` for an analytic face, and the
       same ``Geom_Surface`` object at the same location for a free-form one (a
       loft's B-spline side, which has no analytic key);
    3. SURFACE OF A HOOK FACE - likewise against the hook's raw faces (the op's
       own result, before :func:`~geometry.kernel.healing.clean_shape`).

    When faces with DIFFERENT names share the surface (coplanar faces: a boss
    flush with its base's side, a mirrored boss whose sides lie in its
    original's planes), the face takes the name of the one claimant whose region
    contains it (:func:`_containing`: every sample point of the face inside that
    claimant and outside every other). Otherwise rules 2 and 3 stand: a rule that
    finds more than one distinct value (two names, or a name and an unnamed
    face) names the face ``None``, with one exception: names that are all pieces
    of ONE split face (:func:`_qualify_splits`) give the face that face's name,
    to be qualified again below. Sources win over the hook in rule 2, so a base
    face a boss was fused onto keeps the base's name rather than the boss's
    coplanar cap's. A face named by rule 2 or 3 that lies clear of every face
    that carried the name (disjoint bounding boxes) shares only the surface and
    is new material, so it gets no name: an op without a hook names nothing,
    even on an old face's plane. Finally :func:`_qualify_splits` settles every
    name more than one face holds.

    *copied* names the copies a ``body``-scope mirror or pattern cut. They go
    into :attr:`BodyNames.copies`, carried by the same rules and never consulted
    here, so the names above are exactly what they are without it.

    *owner* is the body *body* is now, by its base feature's id; with it, each
    face's :attr:`_Entry.past` is kept up to date (:func:`_note_past`).

    *once_nameless*: the ids of the part's features that named nothing at first. With
    any, :attr:`BodyNames.earlier` is carried by the same rules, without the names
    that come from them.
    """
    names = _carry(body, sources, BodyNames.of_pairs(generated), merged, owner)
    if once_nameless:
        names.earlier = _carry(
            body,
            [source.as_earlier() for source in sources],
            BodyNames.of_pairs(
                # Those features told nothing of their own faces; an op on them (a
                # copy, a chamfer) told of a face without a name.
                (face, None if then and _names_any(then, once_nameless) else then)
                for face, name in generated
                if name is None or name.split(":")[0] not in once_nameless
                for then in (then_of(name),)
            ),
            merged,
            owner,
        )
    copies = [source.copies for source in sources if source.copies is not None]
    if copies or copied:
        names.copies = _carry(body, copies, BodyNames.of_pairs(copied), merged)
    return names


def _names_any(name: str, ids: frozenset[str]) -> bool:
    """Whether *name* is, or is made from, the name of a face one of *ids* made."""
    text = " ".join((name, *spelled_out(name).values()))
    return any(one in text for one in ids)


def _carry(
    body: BodyShape,
    sources: Sequence[BodyNames],
    hook: BodyNames,
    merged: Sequence[MergedFaces] = (),
    owner: uuid.UUID | None = None,
) -> BodyNames:
    """The rules of :func:`carry_names`, for one set of names. With *owner*,
    each face's past is brought up to date too (:func:`_note_past`).

    A face the op left alone, on a body with ONE source, keeps its entry object
    (RESEARCH §15c): the rules would only write the same one again."""
    olds = [*sources, *_merge_entries(merged, sources, hook)]
    holders = (*olds, hook)
    entries: list[_Entry] = []
    certain: list[bool] = []
    at = _Regions(holders)
    only = sources[0] if len(sources) == 1 else None
    elsewhere = {at for names in holders if names is not only for at in names._by_hash}  # pyright: ignore[reportPrivateUsage]
    for face in explore_faces(body):
        code = hash(face)
        if only is not None and code not in elsewhere:
            held = only._as_held(face, code)  # pyright: ignore[reportPrivateUsage]
            if held is not None:
                entries.append(held)
                certain.append(True)
                continue
        hits = [entry for src in holders if (entry := src._lookup(face)) is not None]  # pyright: ignore[reportPrivateUsage]
        if hits:
            name, base, aliases = _settle(hits)
            past = frozenset[HeldName]().union(*(entry.past for entry in hits))
            regions = (
                {n: _merged_regions(n, hits) for n in (base, *aliases)}
                if aliases and base is not None
                else {}
            )
            entries.append(
                _Entry(
                    face,
                    name,
                    hits[0].key,
                    hits[0].geom,
                    base,
                    aliases,
                    regions,
                    _all_outlived(base, hits),
                    past,
                )
            )
        else:
            entries.append(_by_surface(face, olds, hook, at)[0])
        certain.append(bool(hits))
    split = _qualify_splits(body, entries, certain)
    named = [
        # A face the op left alone has lost no part, unless it answers to a new name.
        entry if sure and entry is held else _outlived(entry, at)
        for held, entry, sure in zip(
            entries, _answer_for_vanished(split, holders, at), certain, strict=True
        )
    ]
    if owner is None:
        return BodyNames(named)
    noted = str(owner)
    return BodyNames(_note_past(noted, sources, entries, named), None, noted)


def _note_past(
    owner: str,
    sources: Sequence[BodyNames],
    before: list[_Entry],
    named: list[_Entry],
) -> list[_Entry]:
    """*named* with each face's past including the names it has now: its base
    (*before* the splits were qualified, so a piece left unnamed still knows the
    face it was cut from) and its own.

    A name the face already held keeps the body it was given on. A base it holds
    anew is the *owner*'s, unless a face of the *sources* held it (an op that
    rebuilt that face hands its name on): then it is that body's. A name given on
    a body joined from several gets a ``+``: it is not the name a face of the
    *owner* had before the join. It gets ``++`` when faces of two bodies held it,
    or when it comes by way of a wall joined from two: then it is not certainly
    either's. A piece's name goes with its base.

    An entry carried as it was from a body noted for the same *owner* has all this
    already.
    """
    done = {
        id(entry)
        for source in sources
        if len(sources) == 1 and source._noted == owner  # pyright: ignore[reportPrivateUsage]
        for entry in source._entries  # pyright: ignore[reportPrivateUsage]
    }
    wanted = frozenset(
        old.base
        for old, entry in zip(before, named, strict=True)
        if old.base is not None
        and id(entry) not in done
        and all(old.base != name for _, name in entry.past)
    )
    bodies = {
        body
        for source in sources
        for entry in source._entries  # pyright: ignore[reportPrivateUsage]
        for body, _ in entry.past
    }
    plus = "+" if len(bodies) > 1 else ""
    given: dict[str, set[HeldName]] = {}
    if wanted:
        for source in sources:
            for entry in source._entries:  # pyright: ignore[reportPrivateUsage]
                for held in entry.past:
                    if (name := held[1].rstrip("+")) in wanted:
                        given.setdefault(name, set()).add(held)
                # A wall joined from two holds the other's name too: on a joined
                # body, that may have been the other body's.
                for name in entry.aliases & wanted if plus else ():
                    given.setdefault(name, set()).add((owner, f"{name}++"))
    out: list[_Entry] = []
    for old, entry in zip(before, named, strict=True):
        if old.base is None or id(entry) in done:
            out.append(entry)
            continue
        base = str(old.base)
        own = {held for held in entry.past if held[1].rstrip("+") == base}
        own = own or given.get(base) or {(owner, base + plus)}
        body, held_as = next(iter(own)) if len(own) == 1 else (owner, f"{base}++")
        new = {(body, held_as)}
        if entry.name is not None and entry.name != base:
            new.add((body, entry.name + held_as[len(base) :]))
        out.append(replace(entry, past=entry.past | new))
    return out


#: A name longer than this gets no mark; its face is then left uncoloured by an
#: edit rather than named without bound.
_MAX_MARKED_CHARS = 440


def mark_alike(
    feature_id: uuid.UUID,
    topo_names: dict[uuid.UUID, BodyNames],
    before: Mapping[uuid.UUID, BodyNames],
) -> None:
    """After feature *feature_id*: give every face that has neither a name nor a
    past of its own a mark in its past (:mod:`geometry.kernel.face_lineage`), among
    the names of now and among the :attr:`BodyNames.earlier` ones.

    *before* is *topo_names* as the feature found it.
    """
    _mark(feature_id, topo_names, before)
    if all(names.earlier is None for names in topo_names.values()):
        return
    then = {body: names.as_earlier() for body, names in topo_names.items()}
    _mark(
        feature_id, then, {body: names.as_earlier() for body, names in before.items()}
    )
    for body, names in topo_names.items():
        if names.earlier is not None:
            topo_names[body] = names.with_earlier(then[body])


def _mark(
    feature_id: uuid.UUID,
    topo_names: dict[uuid.UUID, BodyNames],
    before: Mapping[uuid.UUID, BodyNames],
) -> None:
    """:func:`mark_alike` for one set of names: give every face that has neither a
    name nor a past of its own a mark in its past.

    *before* is *topo_names* as the feature found it: only the bodies it touched
    are read, and only a feature that leaves such a face costs more than a look.
    The faces a mark tells apart are taken over ALL the bodies the feature made,
    so a body moved to another's place does not pass for it.
    """
    touched = [b for b, names in topo_names.items() if names is not before.get(b)]
    if not any(e.name is None for b in touched for e in topo_names[b]._entries):  # pyright: ignore[reportPrivateUsage]
        return
    holders: dict[HeldName, list[_Entry]] = {}
    for names in topo_names.values():
        for entry in names._entries:  # pyright: ignore[reportPrivateUsage]
            for name in entry.past:
                holders.setdefault(name, []).append(entry)
    alike: dict[HeldName | None, list[_Entry]] = {}
    todo: list[tuple[uuid.UUID, int, HeldName | None, HeldName]] = []
    for body_id in touched:
        for index, entry in enumerate(topo_names[body_id]._entries):  # pyright: ignore[reportPrivateUsage]
            if entry.name is not None:
                continue
            if any(len(holders[name]) == 1 for name in entry.past):
                continue
            if entry.past:
                # The name the fewest share; the text settles a tie.
                shared = min(
                    entry.past,
                    key=lambda held: (len(holders[held]), len(held[1]), held),
                )
                alike[shared] = holders[shared]
                stem = (shared[0], f"{shared[1]}~")
            else:
                shared = None  # nothing to share: new faces nobody named
                alike.setdefault(shared, []).append(entry)
                stem = (str(body_id), f"{feature_id}:~")
            todo.append((body_id, index, shared, stem))
    spots: dict[int, str] = {}

    def spot_of(entry: _Entry) -> str:
        if id(entry) not in spots:
            spots[id(entry)] = face_spot(entry.face)
        return spots[id(entry)]

    groups = {name: [spot_of(entry) for entry in held] for name, held in alike.items()}
    marked: dict[uuid.UUID, dict[int, HeldName]] = {}
    for body_id, index, shared, stem in todo:
        group = groups[shared]
        own = spot_of(topo_names[body_id]._entries[index])  # pyright: ignore[reportPrivateUsage]
        # Two faces in one place cannot be told apart at all.
        if group.count(own) == 1 and len(stem[1]) <= _MAX_MARKED_CHARS:
            mark = (stem[0], stem[1] + place_mark(own, group))
            marked.setdefault(body_id, {})[index] = mark
    for body_id, marks in marked.items():
        topo_names[body_id] = topo_names[body_id].with_past(marks)


def _unnamed_past(
    face: TopoDS_Shape, claimants: Sequence[_Entry]
) -> frozenset[HeldName]:
    """The past of an unnamed *face* on the surface of the *claimants*: that of
    the one it was cut from, else what the ones it touches all share. Nothing
    when it lies clear of them (new material)."""
    if not any(entry.past for entry in claimants):
        return frozenset()
    near = [entry for entry in claimants if near_any(face, [entry.face])]
    if len({entry.past for entry in near}) > 1:
        # Told apart by position in the list: they may have no names.
        told = [replace(entry, name=str(i)) for i, entry in enumerate(near)]
        inside = _containing(face, told)
        if inside is not None:
            return inside.past
    return _shared_past(near)


def _shared_past(entries: Sequence[_Entry]) -> frozenset[HeldName]:
    pasts = [entry.past for entry in entries]
    return frozenset.intersection(*pasts) if pasts else frozenset()


def _by_surface(
    face: TopoDS_Shape, sources: Sequence[BodyNames], hook: BodyNames, at: "_Regions"
) -> tuple[_Entry, bool]:
    """Rules 2 and 3 of :func:`carry_names` for *face*, which no source or
    hook face IS: its entry, and whether the name came from *sources* (the
    body before the op) rather than the op's own hook. It answers to the other
    names of its claimants whose part of it is left: a pocket that takes all of
    B's half of a joined top takes B's name with it."""
    key = _key_of(face)
    geom = _geom_of(face) if key is None else None
    ours = [e for src in sources for e in src._on_surface(key, geom)]  # pyright: ignore[reportPrivateUsage]
    theirs = hook._on_surface(key, geom)  # pyright: ignore[reportPrivateUsage]
    name, base, aliases = _settle(ours or theirs)
    from_source = bool(ours)
    claimants = [*ours, *theirs]
    region: _Entry | None = None
    if len({entry.name for entry in claimants}) > 1:
        region = _containing(face, claimants)
        if region is not None:
            name, base, aliases = region.name, region.base, region.aliases
            from_source = any(region is entry for entry in ours)
    if base is not None and not near_any(
        face, [e.face for e in claimants if e.base == base]
    ):
        # Only the surface is shared: the face lies clear of every face
        # that carried the name, so it is new material, not that face.
        name = base = None
    if name is None:
        aliases = frozenset[str]()
        past = _unnamed_past(face, claimants)
    elif region is not None:
        past = region.past
    else:
        # The op's own faces have held no name yet; the body's face says it all.
        past = _shared_past([e for e in ours if e.base == base])
    outlived = _all_outlived(base, claimants if region is None else [region])
    entry = _Entry(face, name, key, geom, base, outlived=outlived, past=past)
    left = [alias for alias in aliases if at.left(alias, entry)]
    return _with_aliases(entry, left, at), from_source


def _merge_entries(
    merged: Sequence[MergedFaces], sources: Sequence[BodyNames], hook: BodyNames
) -> list[BodyNames]:
    """One holder per ``clean`` merge, in order, naming its merged face.

    Each face the merge was made from (as it was before the clean) is named by
    rules 2 and 3 of :func:`carry_names` against *sources*, the earlier merges
    and *hook*. The merged face is all of them, so it answers to every one of
    their names (its aliases), and its NAME is the one the old body gave
    (sources win, as in :func:`carry_names`: a base flange's side face keeps
    its name when a flange's cap merges into it), else the one the op's hook
    gave. Two different old names, or two hook names and no old one, leave the
    face no primary name and so no name at all: there is no single answer to
    "which face is this", and doubt is ``None``.
    """
    out: list[BodyNames] = []
    for face, members in merged:
        olds: set[str] = set()
        news: set[str] = set()
        every: set[str] = set()
        parts: list[_Entry] = []
        live: set[str] = set()
        regions: dict[str, tuple[Region, ...]] = {}
        at = _Regions([*sources, *out, hook])
        for member in members:
            entry, from_source = _by_surface(member.wrapped, [*sources, *out], hook, at)
            parts.append(entry)
            if entry.name is None or entry.base is None:
                continue
            (olds if from_source else news).add(entry.base)
            every.update(entry.aliases)
            own = dict(entry.regions) or {entry.base: (Region.kept(member.wrapped),)}
            if entry.outlived:
                own.pop(entry.base, None)
            else:
                every.add(entry.base)
                live.add(entry.base)
            for part, faces in own.items():
                regions[part] = (*regions.get(part, ()), *faces)
        pool = olds or news
        name = next(iter(pool)) if len(pool) == 1 else None
        aliases = frozenset(every - {name}) if name is not None else frozenset[str]()
        made = replace(
            _entry(face.wrapped, name),
            aliases=aliases,
            regions=regions if aliases else {},
            outlived=name is not None and name not in live,
        )
        # The past of the face that gave the name; unnamed, what all share.
        same = [e for e in parts if name is None or e.base == name]
        out.append(BodyNames([replace(made, past=_shared_past(same))]))
    return out


def _containing(face: TopoDS_Shape, claimants: Sequence[_Entry]) -> _Entry | None:
    """The claimant whose face CONTAINS *face* (all on one surface), or ``None``.

    A few points strictly inside *face* are classified against each claimant's
    face: a claimant contains it when every point is IN, and is ruled out when
    every point is OUT. Any other outcome (a point ON a claimant's boundary, or
    points on both sides: *face* is a merge of several claimants) decides
    nothing, and neither do containers with different names. Doubt is ``None``.
    """
    points = interior_points(TopoDS.Face_s(face))
    if not points:
        return None
    inside: list[_Entry] = []
    for entry in claimants:
        claimant = TopoDS.Face_s(entry.face)
        states = {
            BRepClass_FaceClassifier(claimant, point, CLASSIFY_TOL).State()
            for point in points
        }
        if states == {TopAbs_IN}:
            inside.append(entry)
        elif states != {TopAbs_OUT}:
            return None
    return inside[0] if len({entry.name for entry in inside}) == 1 else None


class _Regions:
    """What the names of *holders* stand for, looked up once per operation."""

    def __init__(self, holders: Sequence[BodyNames]) -> None:
        self._holders = holders
        self._by_name: dict[str, list[_Entry]] | None = None
        self._of: dict[str, tuple[Region, ...]] = {}
        self._faces: dict[int, Region] = {}

    def of(self, name: str) -> tuple[Region, ...]:
        """The regions kept with *name*, else the whole faces that are called so."""
        if self._by_name is None:
            self._by_name = {}
            for entry in (e for names in self._holders for e in names._entries):  # pyright: ignore[reportPrivateUsage]
                for held in {entry.base, *entry.aliases} - {None}:
                    self._by_name.setdefault(str(held), []).append(entry)
        if name not in self._of:
            self._of[name] = _merged_regions(name, self._by_name.get(name, ()))
        return self._of[name]

    def left(self, name: str, entry: _Entry) -> bool:
        """Whether *entry*'s face has some of what *name* stands for."""
        now = self._faces.setdefault(id(entry.face), Region(entry.face))
        return any(
            overlap(part, now) for part in entry.regions.get(name, self.of(name))
        )


def _merged_regions(name: str, entries: Iterable[_Entry]) -> tuple[Region, ...]:
    out: list[Region] = []
    for entry in entries:
        if name != entry.base and name not in entry.aliases:
            continue
        for region in entry.regions.get(name) or (Region.kept(entry.face),):
            if not any(region.face.IsSame(seen.face) for seen in out):
                out.append(region)
    return tuple(out)


def _with_aliases(entry: _Entry, aliases: Iterable[str], at: _Regions) -> _Entry:
    """*entry* with *aliases* and what each of its names stands for."""
    names = frozenset(aliases)
    if not names or entry.base is None:
        return replace(entry, aliases=frozenset(), regions={})
    regions = {n: entry.regions.get(n) or at.of(n) for n in (entry.base, *names)}
    return replace(entry, aliases=names, regions=regions)


def _all_outlived(base: str | None, claimants: Sequence[_Entry]) -> bool:
    """Whether *base* had outlived its part on every claimant that is called so."""
    held = [entry.outlived for entry in claimants if entry.base == base]
    return base is not None and bool(held) and all(held)


def _outlived(entry: _Entry, at: _Regions) -> _Entry:
    """*entry*, marked when nothing is left of the part it is NAMED for: the pocket
    took A's half of a joined top, and what is called A's top is B's half."""
    if entry.outlived or entry.base is None or not entry.aliases:
        return entry
    return entry if at.left(entry.base, entry) else replace(entry, outlived=True)


def _answer_for_vanished(
    entries: list[_Entry], holders: Sequence[BodyNames], at: _Regions
) -> list[_Entry]:
    """*entries*, where a face that took in another also answers to its name.

    An extrude whose top lands flush with the body's makes one face of the two, and
    it can carry one name. The other name is on no face of the result, though the
    face it stood for is still there, as a part of the first. So each name of
    *holders* that no face of the result holds is looked for by the region it stood
    for: if that is on ONE face of the result, and it is named, that face answers to
    the name (an alias). On two faces, or on an unnamed one, is doubt, and the name
    is gone. (A boolean leaves a boundary point the side its material
    was on, so the face there faces the way the old one did.)
    """
    kept = {e.base for e in entries} | {a for e in entries for a in e.aliases}
    by_key: dict[SurfaceKey, list[int]] = {}
    for index, entry in enumerate(entries):
        if entry.key is not None:
            by_key.setdefault(entry.key, []).append(index)
    found: dict[str, set[int]] = {}
    for old in (e for names in holders for e in names._entries):  # pyright: ignore[reportPrivateUsage]
        if old.base is None or old.key is None or old.key not in by_key:
            continue
        # A name whose part is gone already is not looked for.
        for name in old.aliases | (frozenset() if old.outlived else {old.base}):
            if name in kept or name in found:
                continue
            found[name] = {i for i in by_key[old.key] if at.left(name, entries[i])}
    more: dict[int, set[str]] = {}
    for name, on in found.items():
        if len(on) == 1:
            more.setdefault(next(iter(on)), set()).add(name)
    out = list(entries)
    for index, names in more.items():
        if out[index].name is not None:
            out[index] = _with_aliases(out[index], out[index].aliases | names, at)
    return out


def _settle(
    hits: Sequence[_Entry],
) -> tuple[str | None, str | None, frozenset[str]]:
    """``(name, base, aliases)`` for a face the entries *hits* claim (see
    :func:`carry_names`): one name, or one base when the claimants are all pieces
    of one split face, else nothing. The aliases are every claimant's."""
    names = {entry.name for entry in hits}
    aliases = frozenset[str]().union(*(entry.aliases for entry in hits))
    if len(names) == 1:
        (only,) = hits[:1]
        if only.name is None:
            return None, None, frozenset()
        return only.name, only.base, aliases
    bases = {entry.base for entry in hits}
    if None in names or len(bases) != 1:
        return None, None, frozenset()
    (base,) = bases
    return base, base, aliases


def _qualify_splits(
    body: BodyShape, entries: list[_Entry], certain: list[bool]
) -> list[_Entry]:
    """Settle every base name more than one face holds, then withdraw any name
    still held twice.

    A base held by several faces is a face an op SPLIT (a hub cylinder the
    blades of a pattern cut into strips, a top face a slot cut in two). The base
    alone cannot say which piece is which, so step 1 withdrew it; Onshape and
    Fusion instead name each piece by what bounds it, and so does this: each
    piece is ``"<base>/<digest of its neighbours' base names>"``. The piece of
    the hub between blade 2 and blade 3 is "the hub side bounded by the caps,
    blade 2's trailing side and blade 3's leading side", whatever the hub
    diameter. A piece is left UNNAMED when any neighbour has no name (the
    neighbourhood would not pin it), and two pieces with the same neighbourhood
    are both withdrawn, so a qualified name is held by exactly one face or none.

    Exception kept from step 1: when exactly one holder IS the original OCCT face
    and still carries the plain base name, it keeps it, since the others are
    certainly not it; they are qualified as above.
    """
    by_base: dict[str, list[int]] = {}
    for index, entry in enumerate(entries):
        if entry.base is not None:
            by_base.setdefault(entry.base, []).append(index)
    shared = {base: held for base, held in by_base.items() if len(held) > 1}
    out = list(entries)
    if shared:
        neighbours = face_neighbours(body, len(entries))
        for base, held in shared.items():
            keepers = [i for i in held if certain[i] and entries[i].name == base]
            keeper = keepers[0] if len(keepers) == 1 else None
            for index in held:
                if index == keeper:
                    continue
                around = [entries[j].base for j in neighbours[index]]
                out[index] = replace(
                    entries[index],
                    name=_split_name(base, around),
                    aliases=frozenset(),
                    regions={},
                )
    counts = Counter(entry.name for entry in out if entry.name is not None)
    out = [
        entry
        if entry.name is None or counts[entry.name] == 1
        else replace(entry, name=None, base=None, aliases=frozenset(), regions={})
        for entry in out
    ]
    if not any(entry.aliases for entry in out):
        return out
    # An alias answers for ONE face: one that another face also holds (as an
    # alias or as its name) is withdrawn from every holder.
    held_by = Counter(
        alias
        for entry in out
        for alias in {*entry.aliases, *([entry.name] if entry.name else [])}
    )
    return [
        replace(entry, aliases=frozenset(a for a in entry.aliases if held_by[a] == 1))
        if any(held_by[a] > 1 for a in entry.aliases)
        else entry
        for entry in out
    ]


def _split_name(base: str, around: Sequence[str | None]) -> str | None:
    """The name of one piece of the split face *base*, from the base names of
    the faces *around* it; ``None`` if any of them is unnamed."""
    if any(name is None for name in around):
        return None
    others = sorted({name for name in around if name is not None and name != base})
    if not others:
        return None
    first = sorted(as_first_named(name) for name in others)
    return f"{base}/{digest_of(json.dumps(first))}"


def face_neighbours(body: BodyShape, count: int) -> list[list[int]]:
    """For each face of *body* (explorer order), the indices of the OTHER faces
    it shares an edge with (a seam edge, shared with itself, adds nothing)."""
    faces = explore_faces(body)
    if len(faces) != count:
        return [[] for _ in range(count)]
    index = TopTools_IndexedMapOfShape()
    for face in faces:
        index.Add(face)
    ancestors = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(body.wrapped, TopAbs_EDGE, TopAbs_FACE, ancestors)
    around: list[set[int]] = [set() for _ in range(count)]
    for i in range(1, ancestors.Extent() + 1):
        incident = {
            index.FindIndex(face) - 1 for face in items_of(ancestors.FindFromIndex(i))
        }
        incident.discard(-1)
        for face_index in incident:
            around[face_index].update(incident - {face_index})
    return [sorted(s) for s in around]


EndNames = list[tuple[tuple[float, float, float], str]]


class EdgeEnds:
    """For the edges of one body, the name of the ONE face each end of an
    edge ends on: the face at that vertex other than the two the edge bounds
    (a base flange's top edge ends on the side face across the corner). An
    end with several such faces, or one unnamed, has none: a fold's caps and
    a partial flange's offset end are anchored on these (step 3), and an
    unpinned end must stay unanchored rather than guessed. Primary names
    only. The maps are built once, so the overlay can ask for every edge."""

    def __init__(self, body: BodyShape, face_names: Sequence[str | None]) -> None:
        faces = explore_faces(body)
        self._names = list(face_names) if len(faces) == len(face_names) else None
        self._index = TopTools_IndexedMapOfShape()
        for face in faces:
            self._index.Add(face)
        self._by_vertex = TopTools_IndexedDataMapOfShapeListOfShape()
        TopExp.MapShapesAndAncestors_s(
            body.wrapped, TopAbs_VERTEX, TopAbs_FACE, self._by_vertex
        )
        self._by_edge = TopTools_IndexedDataMapOfShapeListOfShape()
        TopExp.MapShapesAndAncestors_s(
            body.wrapped, TopAbs_EDGE, TopAbs_FACE, self._by_edge
        )

    def of(self, edge: Edge) -> EndNames:
        """Each named end of *edge*: its position and that face's name."""
        names = self._names
        if names is None or not self._by_edge.Contains(edge.wrapped):
            return []
        own = {
            self._index.FindIndex(f)
            for f in items_of(self._by_edge.FindFromKey(edge.wrapped))
        }
        out: EndNames = []
        for vertex in edge.vertices():
            if not self._by_vertex.Contains(vertex.wrapped):
                continue
            others = {
                self._index.FindIndex(f)
                for f in items_of(self._by_vertex.FindFromKey(vertex.wrapped))
            }
            others -= own | {0}
            if len(others) != 1:
                continue
            name = names[others.pop() - 1]
            if name is not None:
                out.append(((vertex.X, vertex.Y, vertex.Z), name))
        return out

    def at(self, edge: Edge, point: tuple[float, float, float]) -> str | None:
        """The name of the face *edge* ends on at its end *point*, or ``None``."""
        hits = [n for at, n in self.of(edge) if math.dist(at, point) <= _END_TOL_MM]
        return str(hits[0]) if len(hits) == 1 else None


def ends_on(name: str, anchor: str) -> bool:
    """Whether the face *name* is the one stored as *anchor*, by its present name or
    the one it has outlived: it says which END of a found edge was picked."""
    return anchor in (name, carried(name))


#: An edge's end and a vertex of it are the same point: the subshape linear
#: class (the signature's endpoint tolerance).
_END_TOL_MM = 1e-6


def edge_end_names(
    body: BodyShape, face_names: Sequence[str | None], edge: Edge
) -> EndNames:
    """:meth:`EdgeEnds.of` for one edge."""
    return EdgeEnds(body, face_names).of(edge)


def edge_names(
    body: BodyShape,
    face_names: Sequence[str | None],
    edges: Sequence[Edge] | None = None,
    *,
    runs: bool = False,
) -> list[str | None]:
    """Names of *edges* (default: every edge, aligned with ``body.edges()``),
    from *face_names* (aligned with ``body.faces()``).

    An edge is named only when it bounds exactly two DISTINCT faces, both named,
    and no other edge bounds the same pair (two faces meeting along two runs).
    Asking for a few edges (a fillet's, before it runs) checks that last rule
    on the two faces alone instead of naming the whole body.
    """
    faces = explore_faces(body)
    if len(faces) != len(face_names):
        return [None] * (len(body.edges()) if edges is None else len(edges))
    face_index = TopTools_IndexedMapOfShape()
    for face in faces:
        face_index.Add(face)
    ancestors = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(body.wrapped, TopAbs_EDGE, TopAbs_FACE, ancestors)

    def pair_of(edge: TopoDS_Shape) -> tuple[int, int] | None:
        if not ancestors.Contains(edge):
            return None
        incident = items_of(ancestors.FindFromKey(edge))
        if len(incident) != 2 or incident[0].IsSame(incident[1]):
            return None
        a, b = (face_index.FindIndex(shape) for shape in incident)
        return (a, b) if a > 0 and b > 0 else None

    def name_of(pair: tuple[int, int] | None) -> str | None:
        if pair is None:
            return None
        a, b = face_names[pair[0] - 1], face_names[pair[1] - 1]
        return edge_name(a, b) if a is not None and b is not None and a != b else None

    if edges is None:
        all_edges = body.edges()
        pairs = [pair_of(edge.wrapped) for edge in all_edges]
        names = [name_of(pair) for pair in pairs]
        counts = Counter(name for name in names if name is not None)
        whole = {
            name
            for name, count in counts.items()
            if count > 1
            and runs
            and _one_run(
                body,
                [e for e, n in zip(all_edges, names, strict=True) if n == name],
                ancestors,
            )
        }
        return [
            name if name is None or counts[name] == 1 or name in whole else None
            for name in names
        ]

    out: list[str | None] = []
    for edge in edges:
        pair = pair_of(edge.wrapped)
        name = name_of(pair)
        if pair is not None and name is not None:
            shared = TopTools_IndexedMapOfShape()
            TopExp.MapShapes_s(faces[pair[0] - 1], TopAbs_EDGE, shared)
            other = TopTools_IndexedMapOfShape()
            TopExp.MapShapes_s(faces[pair[1] - 1], TopAbs_EDGE, other)
            common = sum(
                1
                for i in range(1, other.Extent() + 1)
                if shared.Contains(other.FindKey(i))
            )
            if common != 1:
                name = None
        out.append(name)
    return out


def _one_run(
    body: BodyShape,
    pieces: Sequence[Edge],
    ancestors: TopTools_IndexedDataMapOfShapeListOfShape,
) -> bool:
    """Whether *pieces* (edges between the same two faces) are ONE boundary run
    cut at vertices: a single open or closed chain, joined only at vertices
    where nothing else meets but a seam (an edge with one face on both sides).
    Two faces that meet along two separate runs (the two ends of a D-shape's
    chord) are not one run, and neither is a chain a third face touches."""
    piece_map = TopTools_IndexedMapOfShape()
    for piece in pieces:
        piece_map.Add(piece.wrapped)
    by_vertex = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(body.wrapped, TopAbs_VERTEX, TopAbs_EDGE, by_vertex)
    links: dict[int, set[int]] = {i: set() for i in range(len(pieces))}
    for piece_index, piece in enumerate(pieces):
        for vertex in piece.vertices():
            if not by_vertex.Contains(vertex.wrapped):
                return False
            touching = [
                edge
                for edge in items_of(by_vertex.FindFromKey(vertex.wrapped))
                if not edge.IsSame(piece.wrapped)
            ]
            for edge in touching:
                if piece_map.Contains(edge):
                    links[piece_index].add(piece_map.FindIndex(edge) - 1)
                elif not _is_seam(edge, ancestors) and any(
                    piece_map.Contains(e) for e in touching
                ):
                    # A third face meets the chain between two pieces.
                    return False
    if any(len(linked) > 2 for linked in links.values()):
        return False
    seen, todo = {0}, [0]
    while todo:
        for nxt in links[todo.pop()] - seen:
            seen.add(nxt)
            todo.append(nxt)
    return len(seen) == len(pieces)


def _is_seam(
    edge: TopoDS_Shape, ancestors: TopTools_IndexedDataMapOfShapeListOfShape
) -> bool:
    if not ancestors.Contains(edge):
        return False
    faces = items_of(ancestors.FindFromKey(edge))
    return len(faces) == 2 and faces[0].IsSame(faces[1])


class ShapeNames:
    """Subshapes of an op's INPUT (edges or faces) by identity, with their
    names, so the history's sources can be named (``IsSame`` decides). Taken
    BEFORE the op runs: an OCCT op may rewrite a shared input subshape in place.
    """

    __slots__ = ("_by_hash",)

    def __init__(
        self, shapes: Sequence[Edge] | Sequence[Face], names: Sequence[str | None]
    ) -> None:
        self._by_hash: dict[int, list[tuple[TopoDS_Shape, str | None]]] = {}
        for shape, name in zip(shapes, names, strict=True):
            raw = shape.wrapped
            self._by_hash.setdefault(hash(raw), []).append((raw, name))

    def name_of(self, shape: Edge | Face) -> str | None:
        """The name of input subshape *shape*, or ``None``."""
        raw = shape.wrapped
        for candidate, name in self._by_hash.get(hash(raw), ()):
            if raw.IsSame(candidate):
                return name
        return None


def generated_names(
    feature_id: uuid.UUID, kind: str, history: OpHistory, sources: ShapeNames
) -> list[tuple[Face, str | None]]:
    """Hook names for faces an op GENERATED from named sources (fillet, chamfer).

    Each produced face is named ``"<feature id>:<kind>:<source name>"``; a face
    generated from an unnamed source is ``None``.
    """
    out: list[tuple[Face, str | None]] = []
    for source, produced in history.generated:
        out.append((produced, named_after(feature_id, kind, sources.name_of(source))))
    return out


def modified_names(
    history: OpHistory, sources: ShapeNames
) -> list[tuple[Face, str | None]]:
    """Hook names for faces an op MODIFIED (draft): the source's own name."""
    return [
        (produced, sources.name_of(source)) for source, produced in history.generated
    ]


def tool_face_names(
    tools: Sequence[BodyShape], generated: NameHook
) -> list[list[str | None]]:
    """The names of a feature's TOOL solids (each aligned with its ``faces()``),
    from the feature's naming hook, so a pattern or mirror that repeats the tools
    can name each copy's faces after the original's. The hook is indexed once
    for all the tools: a Hole of many points has one tool per point, and
    indexing it per tool cost the square of the points."""
    hook = BodyNames.of_pairs(generated)
    now = [_carry(tool, [], hook).face_names(tool) for tool in tools]
    if all(getattr(name, "then", None) is None for _, name in generated):
        return now
    hook = BodyNames.of_pairs((face, then_of(name)) for face, name in generated)
    then = [_carry(tool, [], hook).face_names(tool) for tool in tools]
    return [
        [with_then(a, b) for a, b in zip(ours, theirs, strict=True)]
        for ours, theirs in zip(now, then, strict=True)
    ]


def copied_names(
    feature_id: uuid.UUID,
    label: str,
    source: BodyShape,
    names: Sequence[str | None] | None,
    copy: BodyShape,
) -> list[tuple[Face, str | None]]:
    """Hook names for *copy*, a rigid copy of *source* (a pattern instance, a
    mirror image) whose faces, in explorer order, are named *names*.

    Each face of the copy is ``"<feature id>:<label>:<source face name>"``: the
    instance (``i3``) or the reflection (``m``) plus the face it copies, so
    every copy of a face has a name of its own although pattern copies share
    one ``TShape``. A rigid copy keeps the explorer order face for face; a copy
    that does not (a different face count, or a different surface family at
    some position) gets no names rather than shifted ones.
    """
    if names is None:
        return []
    originals, copies = explore_faces(source), explore_faces(copy)
    if not len(originals) == len(copies) == len(names):
        return []
    out: list[tuple[Face, str | None]] = []
    for original, twin, name in zip(originals, copies, names, strict=True):
        twin_face = Face(TopoDS.Face_s(twin))
        if Face(TopoDS.Face_s(original)).geom_type != twin_face.geom_type:
            return []
        out.append((twin_face, named_after(feature_id, label, name)))
    return out
