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
a work budget counted in solves, not seconds (RESEARCH section 9). A sketch too
large for that budget is searched outward from the constraint just added.
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Literal

from geometry.sketch.expression import evaluate_driving_dimensions
from geometry.sketch.fitted_spline import with_fit_names
from geometry.sketch.offset_chain import place_offsets
from geometry.sketch.planegcs_solver import plain_solve
from geometry.sketch.residual import violated_constraints
from geometry.sketch.schemas import (
    AngleConstraint,
    CoincidentConstraint,
    DimensionConstraint,
    EntityPointRef,
    FixedConstraint,
    OffsetConstraint,
    SketchConstraint,
    SketchDefinition,
)

#: How far a nudge moves a length: this much of it, plus this much (mm), times
#: 1 to 2 by position, so no two dimensions move alike and a chain that only
#: adds up by coincidence stops adding up. Far above the solver's 1e-7
#: convergence at any size, and small enough to stay on the drawn solution: a
#: nearly flat 10 / 10 / 19.999 triangle has 1 um to spare, and is valid.
NUDGE_SHARE = 1e-5
NUDGE_MM = 5e-5
#: An angle moves by this share of itself.
NUDGE_ANGLE_SHARE = 1e-3
_GOLDEN = 0.6180339887498949

#: The most work one diagnosis may do, in the units of :func:`solve_cost`: about 7 us
#: each, so 1.4 s at any size. Nothing is solved past it, so a huge sketch is
#: explained less, never opened slower.
DIAGNOSIS_WORK_UNITS = 200_000
#: Past this many entities a trial solve grows with the cube of the size, not
#: the square (measured: 17 / 120 / 1200 ms at 50 / 100 / 200 lines).
_CUBIC_FROM = 50
#: What naming a group takes at the least: the verdict, the bisection, and a
#: handful of members. A sketch too big for this many solves is judged only
#: around its suspects.
_SEARCH_SOLVES = 20
#: Entities taken in round a suspect, smallest first.
_NEIGHBOURHOODS = (12, 24, 48)


#: Text fields of a constraint that are not an entity id.
_NOT_ENTITIES = frozenset(
    {"kind", "name", "expression", "direction", "a_point", "b_point"}
)


def solve_cost(entities: int) -> int:
    """Work of one trial solve on a sketch of this many entities."""
    square = max(entities, 1) ** 2
    return square * max(entities, _CUBIC_FROM) // _CUBIC_FROM


class _OutOfBudgetError(Exception):
    """The next trial solve does not fit in the work left."""


@dataclass
class _Budget:
    left: int = DIAGNOSIS_WORK_UNITS

    def spend(self, entities: int) -> None:
        cost = solve_cost(entities)
        if cost > self.left:
            raise _OutOfBudgetError
        self.left -= cost


@dataclass(frozen=True)
class OverDefinition:
    """What is wrong, and the constraint indices that are wrong together."""

    classification: Literal["redundant", "conflicting"]
    #: Input order. Empty only when nothing could be singled out.
    constraints: list[int]


class _Probe:
    """Trial solves over subsets of one sketch's constraints."""

    def __init__(
        self, sketch: SketchDefinition, values: dict[int, float], budget: _Budget
    ) -> None:
        self.sketch = sketch
        self.values = values
        self.budget = budget

    def around(self, entity_ids: set[str]) -> "_Probe":
        """The same sketch with only these entities; constraints keep their index."""
        entities = [e for e in self.sketch.entities if e.id in entity_ids]
        part = self.sketch.model_copy(update={"entities": entities})
        return _Probe(part, self.values, self.budget)

    def _nudged(self, index: int, direction: float) -> float:
        value = self.values[index]
        if direction == 0.0:
            return value
        if isinstance(self.sketch.constraints[index], AngleConstraint):
            size = value * NUDGE_ANGLE_SHARE
        else:
            size = value * NUDGE_SHARE + NUDGE_MM
        return value + direction * size * (1.0 + (index * _GOLDEN) % 1.0)

    def _solves(
        self, indices: list[int], direction: float
    ) -> tuple[bool, "set[int] | None"]:
        """Whether the subset solves; and, unnudged, planegcs's redundant set."""
        self.budget.spend(len(self.sketch.entities))
        constraints = [self.sketch.constraints[i] for i in indices]
        values = {
            position: self._nudged(index, direction)
            for position, index in enumerate(indices)
            if index in self.values
        }
        subset = self.sketch.model_copy(update={"constraints": constraints})
        system, solved = plain_solve(subset, values, walk=False)
        redundant: set[int] | None = None
        if direction == 0.0:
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
        return all(self._solves(indices, sign)[0] for sign in (1.0, -1.0))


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
        middle = (low + high) // 2
        if holds(subset(rest[:middle])):
            low = middle
        else:
            high = middle
    group = rest[:high]
    named: list[int] = []
    for index in group:
        if index == group[-1] or holds(subset([i for i in group if i != index])):
            named.append(index)
    return named


def _judge(probe: _Probe, active: list[int]) -> OverDefinition | None:
    """The verdict on these constraints, as far as the budget reaches."""
    try:
        if not probe.solvable(active):
            named = _first_group(probe, active, probe.solvable)
            return OverDefinition("conflicting", named) if named else None
        if probe.well_defined(active):
            return None
    except _OutOfBudgetError:
        return None
    try:
        named = _first_group(probe, active, probe.well_defined)
    except _OutOfBudgetError:
        named = []
    return OverDefinition("redundant", named)


def _entity_ids(constraint: SketchConstraint) -> set[str]:
    """The entities a constraint is written on."""
    ids: set[str] = set()
    for name in type(constraint).model_fields:
        value = getattr(constraint, name)
        if isinstance(value, EntityPointRef):
            ids.add(value.entity)
            sharp = getattr(value, "sharp", None)
            if sharp is not None:  # a corner's virtual sharp lies on both lines
                ids.add(sharp)
        elif isinstance(value, str) and name not in _NOT_ENTITIES:
            ids.add(value)
    return ids


def _judge_near(
    probe: _Probe, active: list[int], suspect: int
) -> OverDefinition | None:
    """Judge the entities round one constraint, a wider ring at a time.

    Leaving constraints out only frees a sketch, so what is over-defined here is
    over-defined in the whole, by the same constraints.
    """
    written_on = {i: _entity_ids(probe.sketch.constraints[i]) for i in active}
    neighbours: dict[str, list[str]] = {}
    for ids in written_on.values():
        for entity_id in ids:
            neighbours.setdefault(entity_id, []).extend(sorted(ids))
    reached = dict.fromkeys(sorted(written_on[suspect]))
    queue = list(reached)
    for limit in _NEIGHBOURHOODS:
        while queue and len(reached) < limit:
            for entity_id in neighbours[queue.pop(0)]:
                if entity_id not in reached and len(reached) < limit:
                    reached[entity_id] = None
                    queue.append(entity_id)
        ring = set(reached)
        inside = [i for i in active if written_on[i] <= ring]
        found = _judge(probe.around(ring), inside)
        if found is not None and found.constraints:
            return found
        if not queue:
            break
    return None


def diagnose_overdefinition(
    sketch: SketchDefinition, suspects: Sequence[int] = ()
) -> OverDefinition | None:
    """Why *sketch* is over-defined, or ``None`` when it is not.

    ``conflicting``: no solution as it stands. ``redundant``: it solves, and
    changing one of the named dimensions on its own will break it. A sketch
    that merely fails to converge, with nothing to blame, is ``None``.

    A sketch too large to solve again and again is judged round its *suspects*
    (what a failed solve blamed) and its last constraint, the one just added.
    ``None`` there means nothing was found near them.
    """
    values = evaluate_driving_dimensions(sketch.constraints)
    entities = sketch.entities
    if any(isinstance(c, OffsetConstraint) for c in sketch.constraints):
        # Offsets are placed, not solved: hold them where they belong.
        entities, _ = place_offsets(entities, sketch.constraints, values)
    whole = with_fit_names(sketch.model_copy(update={"entities": entities}))
    probe = _Probe(whole, values, _Budget())
    active = [
        index
        for index, constraint in enumerate(sketch.constraints)
        if not isinstance(constraint, OffsetConstraint)
        and not (isinstance(constraint, DimensionConstraint) and index not in values)
    ]
    if len(entities) > _NEIGHBOURHOODS[-1]:
        nameable = [i for i in active if _nameable(sketch.constraints[i])]
        blamed = [i for i in suspects if i in set(nameable)]
        for suspect in dict.fromkeys([*blamed[:1], *blamed[-1:], *nameable[-1:]]):
            found = _judge_near(probe, active, suspect)
            if found is not None:
                return found
        if solve_cost(len(entities)) * _SEARCH_SOLVES > probe.budget.left:
            return None
    return _judge(probe, active)
