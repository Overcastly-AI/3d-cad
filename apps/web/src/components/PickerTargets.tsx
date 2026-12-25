/** What the material picker changes: the whole part, or the bodies ticked. */
import { cx } from "@loft/design";
import { useState } from "react";

import type { PickTargets } from "../features/materialPick";

export interface PickerBody {
  id: string;
  label: string;
}

const ROW =
  "flex min-h-target-dense w-full items-center gap-2 rounded-sm px-1.5 text-left font-body text-xs text-mist outline-none hover:bg-carbide focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass";

function Tick({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "h-3 w-3 shrink-0 rounded-sm border",
        on ? "border-brass bg-brass" : "border-etch",
      )}
    />
  );
}

export function PickerTargets({
  bodies,
  targets,
  finding,
  onTargets,
}: {
  bodies: readonly PickerBody[];
  targets: PickTargets;
  /** The body to change is still being asked for. */
  finding: boolean;
  onTargets: (targets: PickTargets) => void;
}) {
  const [open, setOpen] = useState(false);
  const label = (id: string) => bodies.find((body) => body.id === id)?.label;
  const summary =
    bodies.length === 0
      ? "Create a body first"
      : targets === null
        ? bodies.length === 1
          ? "Whole part"
          : `Whole part, ${bodies.length} bodies`
        : targets.length === 0
          ? finding
            ? "the body under the pointer…"
            : "no body yet"
          : targets.length === 1
            ? (label(targets[0] ?? "") ?? "1 body")
            : `${targets.length} bodies`;
  const toggle = (id: string) => {
    const next =
      targets === null
        ? [id]
        : targets.includes(id)
          ? targets.filter((other) => other !== id)
          : [...targets, id];
    onTargets(next);
  };
  return (
    <div className="min-w-0 grow">
      <button
        type="button"
        aria-expanded={open}
        disabled={bodies.length < 2}
        data-testid="picker-targets"
        onClick={() => setOpen(!open)}
        className={cx(ROW, "disabled:hover:bg-transparent")}
      >
        <span className="min-w-0 grow truncate">
          <span className="text-gauge">On </span>
          {summary}
        </span>
        {bodies.length > 1 ? (
          <span className="shrink-0 text-gauge">
            {open ? "Done" : "Choose bodies"}
          </span>
        ) : null}
      </button>
      {open && bodies.length > 1 ? (
        <div
          role="group"
          aria-label="Bodies to change"
          className="mt-1 max-h-[8rem] overflow-y-auto border-l border-hairline pl-1"
        >
          <button
            type="button"
            aria-pressed={targets === null}
            data-testid="appearance-target-all"
            onClick={() => onTargets(null)}
            className={ROW}
          >
            <Tick on={targets === null} />
            Whole part
          </button>
          {bodies.map((body) => (
            <button
              key={body.id}
              type="button"
              aria-pressed={targets?.includes(body.id) ?? false}
              data-testid={`appearance-target-${body.id}`}
              onClick={() => toggle(body.id)}
              className={ROW}
            >
              <Tick on={targets?.includes(body.id) ?? false} />
              <span className="truncate">{body.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
