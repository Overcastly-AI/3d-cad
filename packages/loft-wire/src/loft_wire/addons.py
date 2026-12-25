"""Add-ons: sets of tools a user turns on in Settings (ADD-ONS).

Which add-ons exist, their names and what is in them come from the plugin
manifests (:class:`loft_wire.plugins.PluginAddon`), never from a list here, so
a new add-on ships with its manifest alone. What is stored is only each user's
choice, on the server, so it follows them to another computer.

Off hides an add-on's commands. It never changes a part: features made with it
open, rebuild, edit and export as before, and nothing here is read on those
paths.
"""

from typing import Final

from pydantic import BaseModel, Field, StrictBool

from loft_wire.plugins import PluginAddon

#: No installed plugin names this add-on (404 on ``PUT``).
ADDON_NOT_FOUND: Final = "addon_not_found"


class AddonSetting(PluginAddon):
    """One add-on and the caller's switch for it."""

    enabled: bool = Field(description="Its commands are offered. Off by default.")
    chosen: bool = Field(
        description="The caller has set this switch, either way. False is the "
        "default, which is when opening a part that uses the add-on offers it."
    )


class AddonsResponse(BaseModel):
    """Every add-on this server has, by name, with the caller's switches."""

    addons: list[AddonSetting]


class AddonUpdate(BaseModel):
    """Turn one add-on on or off for the caller."""

    enabled: StrictBool
