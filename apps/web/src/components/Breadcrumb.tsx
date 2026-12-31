/**
 * Where you are: the mark, which leads back to the document's list, and its
 * name. The mode is said to a screen reader; the eye has it from the tools, or
 * from the open command's name among them.
 */
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { LoftMark } from "./LoftMark";

export interface BreadcrumbProps {
  /** Which list this document lives in: where the mark leads. */
  register: "parts" | "assemblies" | "drawings";
  /** The document's name with its menu (`header/DocumentMenu`). */
  children: ReactNode;
  /** What is going on ("Sketch", "Measure", "Fillet"), or nothing. */
  mode?: string | null;
}

const REGISTER = {
  parts: "/" as const,
  assemblies: "/assemblies" as const,
  drawings: "/drawings" as const,
};

export function Breadcrumb({ register, children, mode }: BreadcrumbProps) {
  return (
    <nav
      aria-label="Breadcrumb"
      data-testid="breadcrumb"
      className="flex min-w-0 max-w-[15rem] shrink-0 items-center gap-1"
    >
      <h1 className="flex shrink-0">
        <Link
          to={REGISTER[register]}
          data-testid="home-link"
          aria-label={`Loft — back to ${register}`}
          title={`Back to ${register}`}
          className="flex min-h-target min-w-target items-center justify-center rounded-sm outline-none hover:bg-carbide focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
        >
          <LoftMark />
        </Link>
      </h1>
      {children}
      {mode != null && mode !== "" ? (
        <span data-testid="workspace-mode" className="sr-only">
          {mode}
        </span>
      ) : null}
    </nav>
  );
}
