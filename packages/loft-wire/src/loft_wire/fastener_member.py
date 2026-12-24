"""Which stack a joint holds a fastener of (:mod:`loft_wire.fastener_stack`)."""

import uuid
from typing import Literal

from pydantic import BaseModel, Field

#: What a member of a stack is there. `head_washer` lies under the screw's head
#: and `nut_washer` under the nut.
FastenerRole = Literal["screw", "head_washer", "nut_washer", "nut"]


class FastenerMember(BaseModel):
    """Marks a joint as holding one member of a bolted stack."""

    stack_id: uuid.UUID = Field(description="The same for every member of one stack")
    role: FastenerRole
