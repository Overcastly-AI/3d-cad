"""The add-ons the built-in plugins belong to (``PluginManifest.addon``).

A plugin joins an add-on by naming it in its manifest; Settings, the toolbar
and the search follow. All are off until a user turns them on.
"""

from typing import Final

from loft_wire.plugins import PluginAddon

CONSTRUCTION: Final = PluginAddon(
    id="construction",
    title="Construction",
    description="Frame a house, shed or deck: walls, floors, roofs, stairs and "
    "foundations.",
)

CABINETS: Final = PluginAddon(
    id="cabinets",
    title="Cabinets",
    description="Runs of base, wall, tall and vanity cabinets in US sizes, with a "
    "panel cut list.",
)

TWISTED_PRISM: Final = PluginAddon(
    id="twisted_prism",
    title="Twisted prism",
    description="Carry a profile straight while it turns about an axis.",
)
