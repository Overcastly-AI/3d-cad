/** What is said of components held on a face. */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type {
  EvaluateAssemblyResult,
  InstanceResponse,
} from "../api/assemblies";
import { lostEdges } from "./inContext";
import { HOLD_REASON_TEXT, heldOn, HoldIssues } from "./componentHolds";
import {
  linkErrorOf,
  publishLinkErrors,
  useLinkErrorStore,
} from "./linkErrors";
import { releasedEdit } from "./saveGraphEdit";

const names = (id: string) => ({ b: "Bracket", p: "Plate" })[id] ?? "?";
const solved = (...holds: object[]) =>
  ({ holds }) as unknown as EvaluateAssemblyResult;
const held = (x: number) =>
  ({
    id: "p",
    hold: {
      face: { instance_id: "b" },
      host_part_id: "bracket",
      place: { position: { x } },
    },
  }) as unknown as InstanceResponse;

describe("HoldIssues", () => {
  it("names a component whose face is gone, and says it stays", () => {
    render(
      <HoldIssues
        nameOf={names}
        evaluation={solved({
          instance_id: "p",
          state: "error",
          reason: "face_gone",
        })}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Plate: The face it was held on is gone. It stays where it last was.",
    );
  });

  it("is quiet while every face is found", () => {
    render(
      <HoldIssues
        nameOf={names}
        evaluation={solved({ instance_id: "p", state: "ok" })}
      />,
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says every reason in words", () => {
    for (const text of Object.values(HOLD_REASON_TEXT))
      expect(text).not.toMatch(/_/);
  });
});

it("names what a component is held on", () => {
  expect(heldOn(held(1), names)).toBe("Bracket");
  expect(heldOn({} as InstanceResponse, names)).toBeNull();
});

it("a place the server moved is no other person's edit", () => {
  const at = (row: InstanceResponse) => ({ doc_version: 1, instances: [row] });
  const edit = releasedEdit("p");
  expect(edit.of(at(held(1)))).toEqual(edit.of(at(held(2))));
  expect(edit.done(at(held(1)))).toBe(false);
  expect(edit.done(at({ id: "p" } as InstanceResponse))).toBe(true);
});

it("says one reason once for all the edges of a sketch", () => {
  const lost = (feature_id: string, reason: string) => ({
    part_id: "p",
    feature_id,
    entity_id: "e",
    state: "error",
    reason,
  });
  const said = lostEdges([
    lost("s", "edge_unresolved"),
    lost("s", "edge_unresolved"),
    lost("s", "edge_ambiguous"),
    lost("t", "edge_unresolved"),
    { ...lost("s", "edge_unresolved"), state: "ok" },
  ] as never);
  expect(said.map((row) => row.many)).toEqual([", 2 edges", "", ""]);
});

it("marks the edges of the open sketch that no longer follow", () => {
  publishLinkErrors([
    {
      feature_id: "s",
      entity_id: "c",
      state: "error",
      reason: "edge_unresolved",
    },
    { feature_id: "s", entity_id: "d", state: "ok" },
  ] as never);
  const { errors } = useLinkErrorStore.getState();
  expect(linkErrorOf(errors, "s", "c")).toMatch(/no longer exists/);
  expect(linkErrorOf(errors, "s", "d")).toBeUndefined();
  expect(linkErrorOf(errors, "t", "c")).toBeUndefined();
  publishLinkErrors([]);
});
