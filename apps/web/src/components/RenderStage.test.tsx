import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type { Picture } from "../viewport/render/usePicture";
import RenderStage from "./RenderStage";

const stop = vi.fn();
const base: Picture = {
  phase: "rendering",
  warming: false,
  samples: 0,
  wanted: 250,
  seconds: 0,
  error: null,
  stop,
  goOn: vi.fn(),
  png: vi.fn(),
};
let picture = base;
vi.mock("../viewport/render/usePicture", () => ({
  usePicture: () => picture,
}));

const stage = () => (
  <QueryClientProvider client={new QueryClient()}>
    <RenderStage onClose={vi.fn()} />
  </QueryClientProvider>
);
beforeEach(() => {
  picture = base;
});

it("says that the first start takes a while, and times the first pass", () => {
  picture = { ...base, phase: "preparing", warming: true };
  const { rerender } = render(stage());
  const status = screen.getByTestId("render-status");
  expect(status).toHaveTextContent("first start can take a minute or more");
  picture = { ...base, samples: 0.5, seconds: 6 };
  rerender(stage());
  expect(status).toHaveTextContent("Pass 1 of 250, timing the first one");
  picture = { ...base, samples: 1, seconds: 0.2 };
  rerender(stage());
  expect(status).toHaveTextContent("Pass 2 of 250, less than a minute left");
  expect(screen.queryByTestId("render-slow")).toBeNull();
});

it("asks once whether to go on when a draft takes over five minutes", () => {
  picture = { ...base, samples: 2, seconds: 26 };
  const { rerender } = render(stage());
  expect(screen.getByTestId("render-slow")).toHaveTextContent(
    "A draft at this size takes about 7 minutes, and this one about 54 minutes.",
  );
  fireEvent.click(screen.getByTestId("render-stop"));
  expect(stop).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Go on" }));
  expect(screen.queryByTestId("render-slow")).toBeNull();
  picture = { ...picture, samples: 3, seconds: 39 };
  rerender(stage());
  expect(screen.queryByTestId("render-slow")).toBeNull();
});
