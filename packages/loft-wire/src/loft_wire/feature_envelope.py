"""The envelope every feature type shares (split out of
:mod:`loft_wire.features`, FILE-SIZE-RATCHET; re-exported there unchanged), so a
feature type can live in its own module."""

from typing import Any, Self, cast

from pydantic import BaseModel, Field, model_validator

from loft_wire.feature_expressions import (
    EXPRESSIONS_FIELD,
    FeatureExpressions,
    check_expressions,
)


def drop_schema_default(schema: dict[str, Any]) -> None:
    """Strip the ``default`` key from a field's generated JSON schema.

    ``openapi-typescript`` (default ``default-non-nullable``) makes any property
    that advertises a ``default`` NON-optional in the generated TS type — so a
    defaulted field would force EVERY existing feature literal in the web app to
    supply it, defeating the "additive-optional, backward-compatible" contract.
    Dropping the schema ``default`` (the python default still applies on
    validation) makes such a field OPTIONAL in the client, so existing callers
    that omit it keep compiling and the server fills the default in. The
    ``description`` still documents the absent-reads-<default> behaviour. Shared
    (CLAUDE.md DRY) by the envelope's ``suppressed`` flag and the mirror's
    ``scope``.
    """
    schema.pop("default", None)


class FeatureEnvelopeBase(BaseModel):
    """Envelope fields EVERY feature type carries besides its typed ``params``.

    ``suppressed`` is the persisted feature-suppress flag (BACKLOG "Feature
    suppress"; docs/design/feature-tree.md §4.3a): when ``True`` a tree rebuild
    SKIPS this feature — the body is built from the non-suppressed prefix and
    each later non-suppressed feature evaluates off the last non-suppressed
    body. It lives on the ENVELOPE, not inside ``params``, because it is
    orthogonal to every feature type (a rebuild flag, not a modeling parameter):
    it does NOT change ``BODY_AFFECTING_FEATURE_TYPES``, never forces a
    ``param_version`` bump, and defaults ``False`` so every existing tree/golden
    validates and evaluates byte-identically. Documents stores it in its own
    column beside ``params`` and passes it back through
    :meth:`FeatureTypeRegistry.load`; ``expressions`` (PART-PARAMETERS) is
    stored and read back the same way, and is left out of a dump while null.

    ``suppressed`` is a normal, always-serialized field. It is NOT hidden
    behind a model serializer — a ``@model_serializer`` on this base perturbs
    pydantic's schema generation for the per-type discriminated ``params``
    unions (they collapse to an untyped ``Params``), which would break the
    generated ts-client. The generated CLIENT type is kept OPTIONAL
    (``suppressed?: boolean``) purely by dropping the JSON-schema ``default``
    (:func:`drop_schema_default`), so existing web callers that omit it still
    compile.
    """

    suppressed: bool = Field(
        default=False,
        description=(
            "Feature suppress flag: when True a tree rebuild SKIPS this feature "
            "and downstream features rebuild off the last non-suppressed body "
            "(BACKLOG feature suppress). Additive-optional — absent reads False, "
            "no param_version bump."
        ),
        json_schema_extra=drop_schema_default,
    )
    expressions: FeatureExpressions = EXPRESSIONS_FIELD

    @model_validator(mode="after")
    def _expressions_hit_numbers(self) -> Self:
        if self.expressions is not None:
            params = cast(BaseModel, getattr(self, "params"))  # noqa: B009
            check_expressions(params.model_dump(mode="json"), self.expressions)
        return self
