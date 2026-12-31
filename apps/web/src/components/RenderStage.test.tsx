import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { CANNOT } from "../viewport/render/pathTracer";
import type { Picture } from "../viewport/render/usePicture";
import { useRenderOpen } from "../viewport/render/renderOpen";
import { RenderSection } from "./RenderSection";
import RenderStage from "./RenderStage";

const stop = vi.fn();
const again = vi.fn();
const base: Picture = {
  phase: "rendering",
  step: "surfaces",
  outdated: false,
  samples: 0,
  wanted: 250,
  seconds: 0,
  error: null,
  stop,
  goOn: vi.fn(),
  again,
  png: vi.fn(),
};
let picture = base;
vi.mock("../viewport/render/usePicture", () => ({
  usePicture: () => picture,
}));

const stage = () => (
  <QueryClientProvider client={new QueryClient()}>
    <RenderSection />
    <RenderStage onClose={vi.fn()} />
  </QueryClientProvider>
);
beforeEach(() => {
  picture = base;
  useRenderOpen.setState({ open: true });
});

it("says that the first start takes a while, and times the first pass", () => {
  picture = { ...base, phase: "preparing", step: "card" };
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

it("says what it waits for, and offers to try again when that failed", () => {
  picture = { ...base, phase: "preparing", step: "model" };
  const { rerender } = render(stage());
  expect(screen.getByTestId("render-status")).toHaveTextContent(
    "Waiting for the model to finish rebuilding",
  );
  picture = {
    ...base,
    phase: "failed",
    error: "The model could not be rebuilt.",
  };
  rerender(stage());
  again.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(again).toHaveBeenCalledOnce();
  picture = { ...base, phase: "failed", error: CANNOT };
  rerender(stage());
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

it("keeps a picture the model has moved on from, and says so", () => {
  picture = { ...base, phase: "done", samples: 250, outdated: true };
  render(stage());
  expect(screen.getByTestId("render-status")).toHaveTextContent(
    "The model has changed since this picture",
  );
  expect(screen.getByTestId("render-save")).toBeEnabled();
  again.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "Render again" }));
  expect(again).toHaveBeenCalledOnce();
});
