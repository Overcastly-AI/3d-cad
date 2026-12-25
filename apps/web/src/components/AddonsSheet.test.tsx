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
import { AddonOffer } from "./AddonOffer";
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
      "The add-on could not be changed.",
    );
    expect(cabinets).toHaveAttribute("aria-checked", "false");
  });

  it("says so when the list cannot be loaded", async () => {
    fetchAddons.mockRejectedValue(
      new Error("The add-ons could not be loaded."),
    );
    show(<AddonsSheet />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The add-ons could not be loaded.",
    );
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
});
