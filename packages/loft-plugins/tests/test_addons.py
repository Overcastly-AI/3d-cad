"""Which add-on each built-in tool comes with (ADD-ONS)."""

import pytest
from loft_plugins import REGISTRY, Plugin, PluginRegistry
from loft_plugins.testing import BLOCKS_V1
from loft_wire.plugins import PluginAddon


def test_every_part_tool_is_in_an_add_on_and_the_list_comes_from_the_manifests() -> (
    None
):
    tools: dict[str | None, set[str]] = {}
    for manifest in REGISTRY.catalog().plugins:
        addon = None if manifest.addon is None else manifest.addon.id
        tools.setdefault(addon, set()).add(manifest.id)
    assert tools == {
        # The assembly's Insert fastener is standard.
        None: {"loft.fastener"},
        "cabinets": {"loft.cabinets"},
        "construction": {
            "loft.ceiling",
            "loft.deck",
            "loft.door",
            "loft.floor",
            "loft.foundation",
            "loft.interior_wall",
            "loft.roof",
            "loft.slab",
            "loft.stair",
            "loft.timber_frame",
            "loft.wall",
            "loft.window",
        },
        "twisted_prism": {"loft.twisted_prism"},
    }
    assert [addon.title for addon in REGISTRY.addons()] == [
        "Cabinets",
        "Construction",
        "Twisted prism",
    ]


def test_a_new_add_on_needs_only_its_manifest() -> None:
    plugin = BLOCKS_V1
    blocks = PluginAddon(id="blocks", title="Blocks", description="Rows of blocks.")
    manifest = plugin.manifest.model_copy(update={"addon": blocks})
    registry = PluginRegistry([Plugin(manifest, plugin.expand)])
    assert registry.addons() == [blocks]

    other = manifest.model_copy(
        update={
            "id": "test.other",
            "addon": blocks.model_copy(update={"title": "Bricks"}),
        }
    )
    with pytest.raises(ValueError, match="states add-on 'blocks' differently"):
        registry.register(Plugin(other, plugin.expand))
