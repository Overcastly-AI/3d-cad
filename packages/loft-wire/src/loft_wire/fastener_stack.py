"""A bolted stack: a screw with its washers and nut (FASTENER-STACKS, RESEARCH §38).

SolidWorks' Smart Fasteners and its Toolbox name them by where they go: the
*top stack* under the head and the *bottom stack* on the far side. Here a stack
is not a component of its own. Its members are ordinary instances, each held by
its own rigid joint, and each of those joints says which stack it belongs to
and what it is there (:class:`~loft_wire.fastener_member.FastenerMember`). A
joint without one is a lone fastener, or any other joint, exactly as before
stacks existed.

Every member is jointed to a plate and not to the member beside it, standing
off by the washer between them. Deleting the washer, or resizing it, then never
sets the screw loose.
"""

from collections.abc import Iterator
from typing import Self

from pydantic import BaseModel, Field, model_validator

from loft_wire.fastener_member import FastenerRole
from loft_wire.fasteners import FastenerKind, FastenerSpec, height_above_seat

#: The roles seated where the hole comes out, not on the picked face.
FAR_ROLES: frozenset[FastenerRole] = frozenset({"nut_washer", "nut"})

_KINDS: dict[FastenerRole, FastenerKind] = {
    "head_washer": "plain_washer",
    "nut_washer": "plain_washer",
    "nut": "hex_nut",
}


class FastenerStack(BaseModel):
    """What goes with a screw or bolt, always in its size."""

    head_washer: bool = Field(
        default=False, description="A plain washer (ISO 7089) under the head"
    )
    nut: bool = Field(
        default=False, description="A hex nut (ISO 4032) where the hole comes out"
    )
    nut_washer: bool = Field(
        default=False, description="A plain washer (ISO 7089) under the nut"
    )

    @model_validator(mode="after")
    def _a_nut_washer_has_a_nut(self) -> Self:
        if self.nut_washer and not self.nut:
            raise ValueError("a washer on the far side needs a nut to hold it")
        return self


class StackMember(BaseModel):
    """One fastener of a stack, and how far its seat stands off the plate."""

    role: FastenerRole
    fastener: FastenerSpec
    offset_mm: float


def stack_members(
    fastener: FastenerSpec, stack: FastenerStack
) -> Iterator[StackMember]:
    """The members of *stack* on the screw *fastener*, the screw first."""
    washer = height_above_seat("plain_washer", fastener.size)

    def member(role: FastenerRole, offset: float) -> StackMember:
        spec = FastenerSpec(kind=_KINDS[role], size=fastener.size)
        return StackMember(role=role, fastener=spec, offset_mm=offset)

    yield StackMember(
        role="screw",
        fastener=fastener,
        offset_mm=washer if stack.head_washer else 0.0,
    )
    if stack.head_washer:
        yield member("head_washer", 0.0)
    if stack.nut_washer:
        yield member("nut_washer", 0.0)
    if stack.nut:
        yield member("nut", washer if stack.nut_washer else 0.0)
