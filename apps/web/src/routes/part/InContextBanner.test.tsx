/** The way back to the assembly a part is edited in, or belongs to. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as api from "../../api/assemblies";
import { InContextBanner } from "./InContextBanner";
import type { InContextSession } from "./useInContext";

const navigate = vi.fn();
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
const read = vi.spyOn(api, "fetchAssemblyGraph");

const show = (session: InContextSession | null, designId: string | null) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <InContextBanner session={session} designId={designId} features={[]} />
    </QueryClientProvider>,
  );
const back = () =>
  screen.getByRole("button", { name: "Back to the whole design" });

beforeEach(() => vi.resetAllMocks());

describe("InContextBanner", () => {
  it("leads back to the assembly the part is edited in", () => {
    const session = {
      assemblyId: "shown",
      assemblyName: "Gate",
      statuses: [],
      problem: null,
      loading: false,
    } as unknown as InContextSession;
    show(session, "owner");
    expect(
      screen.getByRole("region", { name: "Editing in place" }),
    ).toHaveTextContent("in Gate");
    fireEvent.click(back());
    expect(navigate).toHaveBeenCalledWith({
      to: "/assemblies/$assemblyId",
      params: { assemblyId: "shown" },
    });
    expect(read).not.toHaveBeenCalled();
  });

  it("leads back from an own part opened alone, and is absent for any other", async () => {
    read.mockResolvedValue({ assembly: { name: "Hinge" } } as never);
    const { unmount } = show(null, "owner");
    expect(await screen.findByText("of Hinge")).toBeInTheDocument();
    fireEvent.click(back());
    expect(navigate).toHaveBeenCalledWith({
      to: "/assemblies/$assemblyId",
      params: { assemblyId: "owner" },
    });
    unmount();
    const { container } = show(null, null);
    expect(container).toBeEmptyDOMElement();
  });
});
