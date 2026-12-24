"""Which bodies an incomplete part would have, had nothing failed (RESEARCH §38).

A feature that names no body works on the ACTIVE one, and a pick goes to the body
that owns it. After a failure either may be a different body from the one in the
sound part: the failed feature would have started it, made it active, or used it
up as a Combine's tool. So from the first failure on, the evaluator follows the
sound part's body set alongside the real one (:mod:`geometry.features.failures`
advances it over every feature, built or not), and a feature whose body could
differ waits. A wait that was not needed is a nuisance; a wrong body is wrong
geometry.
"""

import uuid
from collections.abc import Mapping
from dataclasses import dataclass, field

from loft_wire.features import FeatureError

#: The code of a feature not built because one it depends on failed. It rides on
#: a ``skipped`` result; ``upstream_feature_id`` is the feature that FAILED.
WAITING = "waiting_for_feature"


def waiting_for(root: uuid.UUID, why: str) -> FeatureError:
    return FeatureError(
        code=WAITING,
        message=f"{why} Fix that feature first.",
        upstream_feature_id=root,
    )


@dataclass(frozen=True)
class IntactBodies:
    """The sound part's bodies, told apart from the real ones. Immutable: forks
    of the evaluation state share it."""

    #: The sound part's active body, meaningful while :attr:`known`.
    active: uuid.UUID | None
    #: The failed feature to name when the active body is not the sound one.
    root: uuid.UUID
    known: bool = True
    #: Bodies failed features would have started.
    missing: frozenset[uuid.UUID] = frozenset()
    #: Bodies still here that a failed Combine would have used up, each with the
    #: failed feature to name.
    consumed: Mapping[uuid.UUID, uuid.UUID] = field(
        default_factory=dict[uuid.UUID, uuid.UUID]
    )
    #: A failed feature might have started more bodies than one (a profile of
    #: several regions), whose ids only building it would tell.
    more: bool = False

    def several(self, bodies: Mapping[uuid.UUID, object]) -> bool:
        """Whether the sound part could have more than one body here."""
        here = sum(body_id not in self.consumed for body_id in bodies)
        return self.more or here + len(self.missing) > 1

    def same_bodies(self) -> bool:
        return not (self.missing or self.consumed or self.more)
