"""The one rule for which characters a document or feature name may hold.

A name is one line of display text that also lands in a STEP ``PRODUCT``, a
body name, a CSV cell and a download filename. These characters break one of
those or let a name pretend to be something else:

* control characters (Unicode ``Cc``): C0 (a tab, a newline, NUL), DEL and
  C1. A newline ends a STEP string early; NUL ends a C string in the kernel.
* the bidirectional formatting characters (``Cf``): an override such as
  U+202E reverses what follows, so ``"invoice\\u202excod.step"`` displays as a
  different name with a different extension.
* the line and paragraph separators U+2028/U+2029, which some editors and
  JavaScript treat as a newline.

New names refuse them (a 422 naming the rule). Names already stored are
CLEANED when read, each such character becoming a space: rewriting them in
place would also mean rewriting the undo history and every named version's
tree, which hold copies.
"""

import unicodedata
from typing import Annotated, Final

from pydantic import AfterValidator, BeforeValidator, StringConstraints

#: The bidirectional formatting characters: ALM, LRM, RLM, the embeddings and
#: overrides (LRE RLE PDF LRO RLO) and the isolates (LRI RLI FSI PDI).
BIDI_CONTROLS: Final = frozenset(
    "\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069"
)

#: LINE SEPARATOR and PARAGRAPH SEPARATOR.
LINE_SEPARATORS: Final = frozenset("\u2028\u2029")

#: What a stored name that cleans down to nothing is shown as.
UNNAMED: Final = "Unnamed"


def is_unsafe_name_char(char: str) -> bool:
    """Whether *char* may not appear in a name (see the module docstring)."""
    return (
        char in BIDI_CONTROLS
        or char in LINE_SEPARATORS
        or unicodedata.category(char) == "Cc"
    )


def has_unsafe_name_chars(text: str) -> bool:
    return any(is_unsafe_name_char(char) for char in text)


def clean_name(text: str) -> str:
    """*text* with every unsafe character replaced by a space.

    A name that was only unsafe characters becomes :data:`UNNAMED`, never an
    empty string a non-empty name type would then refuse.
    """
    if not has_unsafe_name_chars(text):
        return text
    cleaned = "".join(" " if is_unsafe_name_char(char) else char for char in text)
    return cleaned if cleaned.strip() else UNNAMED


def _refuse(text: str) -> str:
    if has_unsafe_name_chars(text):
        raise ValueError(
            "a name may not hold a control character, a line separator or a "
            "bidirectional formatting character"
        )
    return text


def _clean(value: object) -> object:
    return clean_name(value) if isinstance(value, str) else value


#: For a name a user is setting: refuse an unsafe character with a 422.
REFUSE_UNSAFE_NAME_CHARS: Final = AfterValidator(_refuse)

#: For a name read back from storage or a file: clean it instead.
CLEAN_UNSAFE_NAME_CHARS: Final = BeforeValidator(_clean)


# --- the name types that live here (their modules re-export them) -----------
# features.py and drawings.py are at their line ceilings, so these moved here.

#: Upper bound for a user-facing feature name ("Sketch1", "Extrude1").
FEATURE_NAME_MAX_LENGTH: Final = 200

#: Upper bound for a user-facing drawing name ("Bracket — Detail").
DRAWING_NAME_MAX_LENGTH: Final = 200

#: Non-empty (post-strip), bounded feature name, as a user sets it.
FeatureName = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=FEATURE_NAME_MAX_LENGTH
    ),
    REFUSE_UNSAFE_NAME_CHARS,
]

#: A feature name read back (a ``.loft`` tree): cleaned, not refused.
StoredFeatureName = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=FEATURE_NAME_MAX_LENGTH
    ),
    CLEAN_UNSAFE_NAME_CHARS,
]

#: Non-empty (post-strip), bounded drawing name, as a user sets it.
DrawingName = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=DRAWING_NAME_MAX_LENGTH
    ),
    REFUSE_UNSAFE_NAME_CHARS,
]
