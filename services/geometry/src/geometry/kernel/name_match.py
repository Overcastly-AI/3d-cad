"""Whether a stored face name is one a face answers to today."""

import re

#: The qualifier a split-face piece carries after its base name
#: (:func:`geometry.kernel.naming._split_name`): a digest of its neighbours.
_SPLIT_QUALIFIER = re.compile(r"/[0-9a-f]{32}$")


def base_face_name(name: str) -> str:
    """*name* without its split qualifier: the face a piece was cut from."""
    return _SPLIT_QUALIFIER.sub("", name)


def same_face_base(held: str, name: str) -> bool:
    """Whether a face named *held* is, up to the split qualifier, the face a
    stored *name* designates: it answers to *name* (aliases included), or its
    name or one of its aliases has the same base. A piece's qualifier hashes
    its NEIGHBOURS' names, so an edit that only changes what borders a face (a
    wider slot, a hole added beside it) changes it; the base does not."""
    if answers_to(held, name):
        return True
    stored = base_face_name(name)
    aliases: frozenset[str] = getattr(held, "aliases", frozenset[str]())
    return any(base_face_name(n) == stored for n in (held, *aliases))


def has_former(held: str | None, name: str) -> bool:
    """Whether *held*'s former name is *name*, up to a piece's qualifier."""
    former: str | None = getattr(held, "former", None)
    return former is not None and base_face_name(former) == base_face_name(name)


def answers_to(held: str | None, name: str) -> bool:
    """Whether a face named *held* is the face a stored *name* designates: its
    own name, or one a ``clean`` merged into it (a
    :class:`~geometry.kernel.naming.FaceName`'s aliases; read by attribute
    because naming imports the face matchers, which read this module)."""
    if held is None:
        return False
    return held == name or name in getattr(held, "aliases", frozenset[str]())
