"""Why a rib or web is refused: the codes, and what the user reads."""

from typing import Literal

RibErrorCode = Literal[
    "rib_line_closed",
    "rib_line_unsupported",
    "rib_ends_open",
    "rib_misses_body",
    "rib_no_room",
    "rib_opening",
    "rib_too_many_lines",
    "rib_line_contact",
    "rib_draft_too_steep",
]


class RibError(ValueError):
    """The rib cannot be built as asked; :attr:`code` is the feature error."""

    def __init__(self, code: RibErrorCode, message: str) -> None:
        super().__init__(message)
        self.code: RibErrorCode = code


ENDS_OPEN = (
    "An end of the rib never meets a wall: the line runs past the body, or its "
    "extension leaves through an opening. End the line inside the body, or on "
    "the face it should meet; if the rib grows away from the body, flip its "
    "direction."
)
PAST = (
    "An end of the rib never meets a wall: the line, or its extension, runs past "
    "the body. End the line inside the body, and draw it lower than the walls."
)
#: The most lines and arcs one rib takes. A 40-line lattice builds and joins in
#: about 12 s of CPU and a 50-line one in 27, on a plain tray; the gateway gives
#: the whole part 90 s.
MAX_RIB_LINES = 40
TOO_MANY = (
    f"The sketch has {{count}} lines, and one rib takes at most {MAX_RIB_LINES}. "
    "Split them over two sketches and two ribs, or pattern a smaller rib."
)
#: Past this draft (degrees) a dense web's feet all run into each other, and 40
#: lines take a minute; this many take about 12 s, as 40 do at 3 degrees.
STEEP_DRAFT = 10.0
MAX_STEEP_LINES = 25
TOO_MANY_STEEP = (
    f"The sketch has {{count}} lines, and a web with more than {STEEP_DRAFT:g} "
    f"degrees of draft takes at most {MAX_STEEP_LINES}. Use a smaller draft, or "
    "split the lines over two sketches and two webs."
)
OPENING = (
    "The rib would run out of the body through an opening: a hole in the floor "
    "under it, or a window in a wall it grows to. Make the opening after the "
    "rib, move the line clear of it, or use a fixed depth above it."
)
PARTLY = (
    "A line ends on the very corner or tip of another web, so only part of its "
    "width lands there. Move its end along the other line, or on past it."
)
NARROW = (
    "A line ends on something narrower than the rib, such as a thin boss, so the "
    "rib would run on past it. Draw the line past it, or make the rib thinner."
)
TOUCHES_BOSS = (
    "The rib only touches a round boss along a line, which is not a solid joint. "
    "Move the line so that they overlap, or so that they stand clear."
)
TOUCHES_WALL = (
    "The rib only touches the body along an edge, which is not a solid joint: "
    "often a corner drawn on a wall, with the thickness on its inside. Run the "
    "lines into the wall, or put the thickness on both sides."
)
LINE_CONTACT = (
    "Two of the rib's lines would touch along an edge only, which is not a "
    "solid joint. Move one so that they overlap, or change the thickness's side."
)
MISSES = (
    "Part of the rib finds no body to land on in the direction it grows. Flip "
    "the direction, move the line over the body, or use a fixed depth."
)
INSIDE = (
    "The line lies inside the body, so the rib would add nothing. Draw it where "
    "the rib's outer edge should be."
)
TOO_SHORT = (
    "A line is too short for the web's thickness: it lies wholly inside the "
    "corner or the web it joins. Make it longer, or the web thinner."
)
CLOSED = (
    "A rib is grown from open lines, and this sketch has a closed one. Delete a "
    "side of it, or extrude the closed profile instead."
)
DRAFT_VANISHES = (
    "With this draft the rib has no thickness left at its line: it is "
    "{depth:.4g} mm deep and {base:.4g} mm thick at its base. Use a draft under "
    "{most:.3g} degrees, a base thicker than {least:.4g} mm, or measure the "
    "thickness at the top."
)
DRAFT_THINS_OUT = (
    "With this draft the rib thins out to nothing where its line runs on to a "
    "wall, above the line's highest point. Draw the line all the way to the "
    "wall, or use a smaller draft or a thicker rib."
)
DRAFT_FOLDS = (
    "With this draft the web's foot is wider than an arc or a short line in its "
    "sketch has room for, so its inside would fold over itself. Use a smaller "
    "draft, a thinner web, a larger radius or a longer line."
)
DRAFT_OPENING = (
    "The rib would run out of the body: through a hole or a window, or past the "
    "edge of what it lands on, since its draft makes it wider toward its foot. "
    "Use a smaller draft, make the rib thinner, or move the line."
)
DRAFT_ROUND = (
    "A line ends on something the rib's foot is wider than, because of the "
    "draft, so the rib would run on past it lower down. Use a smaller draft, or "
    "draw the line past it."
)
DRAFT_WIDER = (
    " The draft makes the rib wider toward its foot, so a smaller draft may help."
)
