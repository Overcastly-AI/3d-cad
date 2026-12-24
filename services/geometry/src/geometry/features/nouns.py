"""What a message calls each feature type (the web's ``featureLabels.ts`` words)."""

_NOUNS: dict[str, str] = {
    "datum": "plane",
    "sketch_3d": "3D sketch",
    "boolean": "combine",
    "sheet_metal_base_flange": "base flange",
    "sheet_metal_edge_flange": "edge flange",
    "sheet_metal_hem": "hem",
    "sheet_metal_corner_relief": "corner relief",
}


def feature_noun(feature_type: str) -> str:
    """``sheet_metal_hem`` -> ``hem``; a plain word (``extrude``) is itself."""
    return _NOUNS.get(feature_type, feature_type)


def a_feature(feature_type: str) -> str:
    """The noun with its article, to start a sentence: ``An edge flange``."""
    noun = feature_noun(feature_type)
    return f"{'An' if noun[0] in 'aeiou' else 'A'} {noun}"
