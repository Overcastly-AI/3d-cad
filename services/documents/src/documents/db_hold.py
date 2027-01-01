"""Where a component held on a face is held (:mod:`loft_wire.component_hold`)."""

from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Mapped, mapped_column


class Held:
    """The ``hold`` of an instance: a ``ComponentHold``, or NULL when it is free."""

    hold: Mapped[dict[str, Any] | None] = mapped_column(
        sa.JSON(none_as_null=True).with_variant(
            postgresql.JSONB(none_as_null=True), "postgresql"
        ),
        nullable=True,
        default=None,
    )
