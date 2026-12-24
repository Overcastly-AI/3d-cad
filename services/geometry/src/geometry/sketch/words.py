"""Plain words for the sketch vocabulary, for messages."""


def constraint_words(kind: str) -> str:
    """``symmetric_lines`` -> ``symmetric lines``."""
    return kind.replace("_", " ")
