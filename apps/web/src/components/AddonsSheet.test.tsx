/**
 * The add-on switches (ADD-ONS): listed from the server, flipped at once,
 * put back with the reason when the server refuses; and the one line a part
 * offers, whose either answer ends it.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as api from "../api/addons";
import type { FeatureResponse } from "../api/parts";
import { TWISTED_PRISM } from "../test/pluginFixture";
import { useAddonFailure, useAddons } from "../settings/useAddons";
import { AddonOffer } from "./AddonOffer";
import { AddonSearchLine } from "./AddonSearchLine";
import { AddonsSheet } from "./AddonsSheet";

vi.mock("../api/addons", () => ({ fetchAddons: vi.fn(), setAddon: vi.fn() }));
const fetchAddons = vi.mocked(api.fetchAddons);
const setAddon = vi.mocked(api.setAddon);

const PRISM = {
  id: "twisted_prism",
  title: "Twisted prism",
  description: "Carry a profile straight while it turns about an axis.",
  enabled: false,
  chosen: false,
};
const CABINETS = { ...PRISM, id: "cabinets", title: "Cabinets" };

function show(node: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

beforeEach(() => {
  useAddonFailure.setState({ text: null });
  fetchAddons.mockReset().mockResolvedValue([CABINETS, PRISM]);
  setAddon.mockReset().mockResolvedValue([]);
});

describe("AddonsSheet", () => {
  it("lists each add-on with its line, and turns one on by itself", async () => {
    show(<AddonsSheet />);
    const cabinets = await screen.findByRole("switch", { name: "Cabinets" });
    expect(cabinets).toHaveAttribute("aria-checked", "false");
    expect(cabinets).toHaveAccessibleDescription(CABINETS.description);
    fireEvent.click(cabinets);
    await waitFor(() =>
      expect(cabinets).toHaveAttribute("aria-checked", "true"),
    );
    expect(setAddon).toHaveBeenCalledWith("cabinets", true);
    expect(
      screen.getByRole("switch", { name: "Twisted prism" }),
    ).toHaveAttribute("aria-checked", "false");
  });

  it("puts the switch back and says why when the save fails", async () => {
    setAddon.mockRejectedValue(new Error("The add-on could not be changed."));
    show(<AddonsSheet />);
    const cabinets = await screen.findByRole("switch", { name: "Cabinets" });
    fireEvent.click(cabinets);
    expect(await screen.findByTestId("addons-save-error")).toHaveTextContent(
      "Cabinets could not be turned on. Try again.",
    );
    expect(cabinets).toHaveAttribute("aria-checked", "false");
  });

  it("says so when the list cannot be loaded, and loads it on Try again", async () => {
    fetchAddons.mockRejectedValueOnce(new Error("down"));
    show(<AddonsSheet />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Add-ons couldn't be loaded.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("switch", { name: "Cabinets" }),
    ).toBeInTheDocument();
  });
});

describe("AddonOffer", () => {
  const row = {
    id: "f1",
    feature: {
      type: "custom",
      version: 1,
      params: { plugin_id: "loft.twisted_prism" },
    },
  } as unknown as FeatureResponse;
  const offer = <AddonOffer features={[row]} plugins={[TWISTED_PRISM]} />;

  it.each([
    ["Turn on Twisted prism", true],
    ["Leave Twisted prism off", false],
  ])("%s answers it for good", async (name, enabled) => {
    show(offer);
    fireEvent.click(await screen.findByRole("button", { name }));
    await waitFor(() =>
      expect(screen.queryByTestId("addon-offer")).not.toBeInTheDocument(),
    );
    expect(setAddon).toHaveBeenCalledExactlyOnceWith("twisted_prism", enabled);
  });

  it("does not ask someone who has the switch set", async () => {
    fetchAddons.mockResolvedValue([{ ...PRISM, chosen: true }]);
    show(offer);
    await waitFor(() => expect(fetchAddons).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.queryByTestId("addon-offer")).not.toBeInTheDocument();
  });

  const using = (plugin_id: string) =>
    ({
      id: plugin_id,
      feature: { type: "custom", version: 1, params: { plugin_id } },
    }) as unknown as FeatureResponse;
  const WALL = {
    ...TWISTED_PRISM,
    id: "loft.wall",
    title: "Wall",
    addon: { id: "construction", title: "Construction", description: "" },
  };
  const CABINET = { ...WALL, id: "loft.cabinets", addon: CABINETS };
  const CONSTRUCTION = { ...PRISM, id: "construction", title: "Construction" };
  const three = (
    <>
      <AddonOffer
        features={[WALL, CABINET, TWISTED_PRISM].map((p) => using(p.id))}
        plugins={[WALL, CABINET, TWISTED_PRISM]}
      />
      <div role="tree">
        <div role="treeitem" tabIndex={0}>
          Origin
        </div>
      </div>
    </>
  );

  it("names three add-ons as a list, and hands the keyboard to the tree", async () => {
    fetchAddons.mockResolvedValue([CABINETS, CONSTRUCTION, PRISM]);
    show(three);
    const turnOn = await screen.findByRole("button", {
      name: "Turn on Cabinets, Construction and Twisted prism",
    });
    turnOn.focus();
    fireEvent.click(turnOn);
    await waitFor(() => expect(setAddon).toHaveBeenCalledTimes(3));
    expect(screen.queryByTestId("addon-offer")).toBeNull();
    expect(screen.getByRole("treeitem")).toHaveFocus();
  });

  it("says which one was not saved, and offers that one again", async () => {
    fetchAddons.mockResolvedValue([CABINETS, CONSTRUCTION, PRISM]);
    setAddon.mockImplementation(async (id) => {
      if (id === "construction") throw new Error("down");
      return [];
    });
    show(three);
    fireEvent.click(await screen.findByTestId("addon-offer-accept"));
    expect(await screen.findByTestId("addon-save-failed")).toHaveTextContent(
      "Construction could not be turned on. Try again.",
    );
    expect(screen.getByTestId("addon-offer")).toHaveTextContent(
      "This part uses Construction tools.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByTestId("addon-save-failed")).toBeNull();
  });

  it("says the add-ons did not load, and brings them on Try again", async () => {
    fetchAddons.mockRejectedValueOnce(new Error("down"));
    show(offer);
    expect(await screen.findByTestId("addons-load-failed")).toHaveTextContent(
      "Add-ons couldn't be loaded.",
    );
    fireEvent.click(screen.getByTestId("addons-retry"));
    expect(await screen.findByTestId("addon-offer")).toBeInTheDocument();
    expect(screen.queryByTestId("addons-load-failed")).toBeNull();
  });
});

describe("AddonSearchLine", () => {
  const CONSTRUCTION = { ...PRISM, id: "construction", title: "Construction" };
  function Search({ query }: { query: string }) {
    return (
      <div role="dialog">
        <input aria-label="Search commands" />
        <AddonSearchLine
          query={query}
          plugins={[TWISTED_PRISM]}
          addons={useAddons()}
        />
      </div>
    );
  }

  it("finds House set, turns it on, and says where it is", async () => {
    fetchAddons.mockResolvedValue([CONSTRUCTION]);
    show(<Search query="house" />);
    const turnOn = await screen.findByRole("button", { name: "Turn on" });
    expect(screen.getByRole("status")).toHaveTextContent(
      "House set is in the Construction add-on.",
    );
    fireEvent.click(turnOn);
    expect(screen.getByRole("textbox")).toHaveFocus();
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "House set is on the empty sheet of a part's drawing.",
      ),
    );
  });

  it("puts the switch back and says why when the save fails", async () => {
    setAddon.mockRejectedValue(new Error("down"));
    show(<Search query="twisted" />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Twisted prism could not be turned on. Try again.",
    );
    expect(screen.getByRole("button", { name: "Turn on" })).toBeEnabled();
  });

  it("does not stay silent when the add-ons did not load", async () => {
    fetchAddons.mockRejectedValueOnce(new Error("down"));
    show(<Search query="twisted" />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Add-ons couldn't be loaded.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("button", { name: "Turn on" }),
    ).toBeInTheDocument();
  });
});
