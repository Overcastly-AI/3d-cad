/** Which tools an add-on's switch offers, and when a part asks (ADD-ONS). */
import { describe, expect, it } from "vitest";

import type { AddonSetting } from "../api/addons";
import type { FeatureResponse } from "../api/parts";
import type { PluginManifest } from "../api/plugins";
import { TWISTED_PRISM } from "../test/pluginFixture";
import {
  addonsToOffer,
  addonsUsed,
  offeredPlugins,
  toolBehindAddon,
} from "./addons";

const tool = (
  id: string,
  title: string,
  addon: string | null,
): PluginManifest => ({
  ...TWISTED_PRISM,
  id,
  title,
  addon: addon === null ? null : { id: addon, title: addon, description: "" },
});
const WALL = tool("loft.wall", "Wall", "construction");
const OLD_WALL = { ...WALL, version: "0.9.0", latest: false };
const CABINETS = tool("loft.cabinets", "Cabinets", "cabinets");
const GEAR = tool("acme.gear", "Gear", null);
const CATALOG = [WALL, OLD_WALL, CABINETS, GEAR];

const setting = (
  id: string,
  enabled: boolean,
  chosen = enabled,
): AddonSetting => ({ id, title: id, description: "", enabled, chosen });

const custom = (plugin_id: string) =>
  ({
    id: plugin_id,
    feature: { type: "custom", version: 1, params: { plugin_id } },
  }) as unknown as FeatureResponse;

describe("offeredPlugins", () => {
  it("offers standard tools and those of the add-ons that are on", () => {
    expect(
      offeredPlugins(CATALOG, [
        setting("construction", true),
        setting("cabinets", false),
      ]),
    ).toEqual([WALL, OLD_WALL, GEAR]);
  });

  it("offers only standard tools until the switches are known", () => {
    expect(offeredPlugins(CATALOG, undefined)).toEqual([GEAR]);
    expect(offeredPlugins(undefined, [])).toBeUndefined();
  });
});

describe("addonsToOffer", () => {
  const features = [custom("loft.wall"), custom("acme.gear")];

  it("finds the add-ons of a part's features", () => {
    expect([...addonsUsed(features, CATALOG)]).toEqual(["construction"]);
  });

  it("offers one that was never switched, and never again after an answer", () => {
    const never = setting("construction", false);
    expect(
      addonsToOffer(features, CATALOG, [never, setting("cabinets", false)]),
    ).toEqual([never]);
    for (const enabled of [true, false]) {
      const answered = setting("construction", enabled, true);
      expect(addonsToOffer(features, CATALOG, [answered])).toEqual([]);
    }
    expect(addonsToOffer(features, CATALOG, undefined)).toEqual([]);
  });
});

describe("toolBehindAddon", () => {
  const off = setting("construction", false);

  it("names the add-on of a tool asked for by name", () => {
    expect(toolBehindAddon(" wal", CATALOG, [off])).toEqual({
      tool: "Wall",
      addon: off,
    });
  });

  it("says nothing for a tool that is on, a stray match or two letters", () => {
    const on = setting("construction", true);
    expect(toolBehindAddon("wall", CATALOG, [on])).toBeNull();
    expect(toolBehindAddon("gear", CATALOG, [off])).toBeNull();
    expect(toolBehindAddon("all", CATALOG, [off])).toBeNull();
    expect(toolBehindAddon("wa", CATALOG, [off])).toBeNull();
  });
});
