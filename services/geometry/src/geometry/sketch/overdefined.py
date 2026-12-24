"""Is a sketch over-defined, and by which constraints? (SKETCH-OVERDEFINE)

SolidWorks and Fusion 360 say so the moment a dimension would over-define a
sketch, and offer to make it driven. Two questions, both answered with trial
solves, never by changing how a sketch solves:

* **Over-defined.** planegcs's own diagnosis misses a redundancy that is only
  geometric: a line dimensioned 10 across a gap that is already exactly 10 is,
  to its rank test, independent (the line may still tilt), so the sketch reads
  "fully defined" and fails on the next edit. So the driving dimensions are
  nudged a little, each by its own amount, one way and then the other. A
  properly defined sketch has a solution next door; an over-defined one does
  not, because its dimensions only agreed by coincidence.
* **Which ones.** Constraints are taken in the order they were made up to the
  first that cannot be added, and each earlier one is kept in the answer when
  the group works without it. Deleting any constraint named, or making a named
  dimension driven, therefore really does resolve that group.

Everything is a pure function of the definition: fixed nudges, input order and
a work budget counted in solves, not seconds (RESEARCH section 9).
"""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from geometry.sketch.expression import evaluate_driving_dimensions
from geometry.sketch.fitted_spline import with_fit_names
from geometry.sketch.offset_chain import place_offsets
from geometry.sketch.planegcs_solver import plain_solve, violated_constraints
from geometry.sketch.schemas import (
    CoincidentConstraint,
    DimensionConstraint,
    FixedConstraint,
    OffsetConstraint,
    SketchConstraint,
    SketchDefinition,
)

#: Relative size of a nudge; dimension ``i`` moves by 1 to 2 times this, so no
#: two dimensions move alike and a chain that only adds up by coincidence stops
#: adding up. Small enough to stay on the drawn solution, and far above the
#: solver's 1e-7 convergence.
NUDGE = 1e-3
_GOLDEN = 0.6180339887498949

#: Work for one diagnosis, in entity-squared units (a trial solve costs about
#: E**2, see ``SETTLE_WORK_UNITS``). Past it the search stops and reports what
#: planegcs named, so a huge sketch is slower to explain, never slow to open.
DIAGNOSIS_WORK_UNITS = 400_000


@dataclass(frozen=True)
class OverDefinition:
    """What is wrong, and the constraint indices that are wrong together."""

    classification: Literal["redundant", "conflicting"]
    #: Input order. Empty only when nothing could be singled out.
    constraints: list[int]


class _Probe:
    """Trial solves over subsets of one sketch's constraints."""

    def __init__(self, sketch: SketchDefinition) -> None:
        self.values = evaluate_driving_dimensions(sketch.constraints)
        entities = sketch.entities
        if any(isinstance(c, OffsetConstraint) for c in sketch.constraints):
            # Offsets are placed, not solved: hold them where they belong.
            entities, _ = place_offsets(entities, sketch.constraints, self.values)
        self.sketch = with_fit_names(sketch.model_copy(update={"entities": entities}))
        size = max(len(entities), 1)
        self.solves_left = max(DIAGNOSIS_WORK_UNITS // (size * size), 8)

    def _solves(
        self, indices: list[int], nudge: float
    ) -> tuple[bool, "set[int] | None"]:
        """Whether the subset solves; and, unnudged, planegcs's redundant set."""
        self.solves_left -= 1
        constraints = [self.sketch.constraints[i] for i in indices]
        values = {
            position: self.values[index]
            * (1.0 + nudge * (1.0 + (index * _GOLDEN) % 1.0))
            for position, index in enumerate(indices)
            if index in self.values
        }
        subset = self.sketch.model_copy(update={"constraints": constraints})
        system, solved = plain_solve(subset, values)
        redundant: set[int] | None = None
        if nudge == 0.0:
            diagnosis = system.gcs.diagnose()
            if diagnosis.conflicting:
                return False, None
            redundant = {
                indices[system.tag_to_index[tag]]
                for tag in diagnosis.redundant
                if tag in system.tag_to_index
            }
        if not solved:
            return False, redundant
        entities = system.read_back()
        bad = violated_constraints(subset, entities, values, system.angle_frames)
        return not bad, redundant

    def solvable(self, indices: list[int]) -> bool:
        return self._solves(indices, 0.0)[0]

    def well_defined(self, indices: list[int]) -> bool:
        """Solves, repeats nothing, and still solves with every size nudged."""
        solved, redundant = self._solves(indices, 0.0)
        if not solved or any(
            # A pin the sketcher added to hold the origin or an axis can repeat
            # another; the user neither made it nor can remove it.
            not isinstance(self.sketch.constraints[i], FixedConstraint)
            for i in redundant or ()
        ):
            return False
        return all(self._solves(indices, sign * NUDGE)[0] for sign in (1.0, -1.0))


def _nameable(constraint: SketchConstraint) -> bool:
    """Joins and pins hold the sketch together; naming them helps nobody."""
    return not isinstance(constraint, CoincidentConstraint | FixedConstraint)


def _first_group(
    probe: _Probe, active: list[int], holds: Callable[[list[int]], bool]
) -> list[int]:
    """The first constraints, in input order, that cannot hold together."""
    # Joins and pins first: a sketch that comes apart is not a smaller sketch.
    glue = [i for i in active if not _nameable(probe.sketch.constraints[i])]
    rest = [i for i in active if _nameable(probe.sketch.constraints[i])]

    def subset(names: list[int]) -> list[int]:
        return sorted([*glue, *names])

    low, high = 0, len(rest)  # rest[:high] fails; rest[:low] holds
    if not holds(subset([])):
        return []
    while high - low > 1:
        if probe.solves_left <= 0:
            return []
        middle = (low + high) // 2
        if holds(subset(rest[:middle])):
            low = middle
        else:
            high = middle
    group = rest[:high]
    named: list[int] = []
    for index in group:
        if probe.solves_left <= 0:
            return []
        if index == group[-1] or holds(subset([i for i in group if i != index])):
            named.append(index)
    return named


def diagnose_overdefinition(sketch: SketchDefinition) -> OverDefinition | None:
    """Why *sketch* is over-defined, or ``None`` when it is not.

    ``conflicting``: no solution as it stands. ``redundant``: it solves, and
    changing one of the named dimensions on its own will break it. A sketch
    that merely fails to converge, with nothing to blame, is ``None``.
    """
    probe = _Probe(sketch)
    active = [
        index
        for index, constraint in enumerate(sketch.constraints)
        if not isinstance(constraint, OffsetConstraint)
        and not (
            isinstance(constraint, DimensionConstraint) and index not in probe.values
        )
    ]
    if probe.solvable(active):
        if probe.well_defined(active):
            return None
        return OverDefinition(
            "redundant", _first_group(probe, active, probe.well_defined)
        )
    named = _first_group(probe, active, probe.solvable)
    return OverDefinition("conflicting", named) if named else None
