/**
 * RENDER: the view on screen, made into a picture in its place, as Fusion's
 * in-canvas render does. The view is held while it is made. Nothing is stored
 * with the part. Its progress and buttons stand in the Output drawer.
 */
import { Button, Kbd } from "@loft/design";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { downloadBlob } from "../api/exportPart";
import { isOutputChord } from "../features/output";
import { useModalLayer } from "../lib/modalGate";
import { useGraphics } from "../viewport/looks/displayStyle";
import {
  duration,
  pictureName,
  type PictureSize,
  SAMPLES,
  slowDraft,
  timeLeft,
} from "../viewport/render/picture";
import { CANNOT } from "../viewport/render/pathTracer";
import { useRenderOpen } from "../viewport/render/renderOpen";
import { usePicture } from "../viewport/render/usePicture";
import { PictureControls } from "./PictureControls";

/** The open document's name, as the page has it. */
function useDocumentName(): string | undefined {
  const queries = useQueryClient();
  const [, kind, id] = window.location.pathname.split("/");
  const key = kind === "assemblies" ? "assembly" : "part";
  return queries.getQueryData<{ name?: string }>([key, id])?.name;
}

export default function RenderStage({ onClose }: { onClose: () => void }) {
  const { size, quality, background, slot } = useRenderOpen();
  const [saveError, setSaveError] = useState<string | null>(null);
  /** The size whose long wait was accepted. */
  const [patient, setPatient] = useState<PictureSize | null>(null);
  const host = useRef<HTMLDivElement>(null);
  /** The drawer: its Export stays in use beside the picture. */
  const drawer = useRef<HTMLElement>(null);
  const picture = usePicture(host, { size, quality, background });
  const software = useGraphics((state) => state.limit === "software");
  const name = useDocumentName();
  const { phase, samples, wanted } = picture;
  const running = phase === "rendering";

  useEffect(() => {
    drawer.current = slot?.closest("aside") ?? null;
  }, [slot]);
  // The view is held, so no shortcut may change the model behind the picture.
  useModalLayer("render", drawer, (event, inside) => {
    if (event.key === "Escape") {
      event.preventDefault();
      if (running) picture.stop();
      else onClose();
    } else if (isOutputChord(event)) {
      event.preventDefault();
    } else if (!inside && event.key !== "Tab") {
      event.preventDefault();
      slot?.focus();
    }
  });

  const save = async () => {
    setSaveError(null);
    try {
      downloadBlob(await picture.png(), pictureName(name));
    } catch (failure) {
      setSaveError(
        failure instanceof Error
          ? failure.message
          : "The picture could not be saved.",
      );
    }
  };

  const whole = Math.min(Math.floor(samples), wanted);
  const left = timeLeft(samples, wanted, picture.seconds);
  const said = picture.outdated
    ? "The model has changed since this picture"
    : phase === "preparing"
      ? picture.step === "model"
        ? "Waiting for the model to finish rebuilding"
        : picture.step === "card"
          ? "Getting the graphics card ready. The first start can take a minute or more"
          : "Getting the model ready"
      : phase === "failed"
        ? null
        : phase === "done"
          ? "Finished"
          : phase === "stopped"
            ? `Stopped at pass ${whole} of ${wanted}`
            : [
                `Pass ${Math.min(whole + 1, wanted)} of ${wanted}`,
                left ?? "timing the first one",
              ].join(", ");
  const draft =
    running && patient !== size ? slowDraft(samples, picture.seconds) : null;
  const slow =
    draft === null
      ? null
      : [
          software
            ? "This browser has no graphics card to use, so pictures are slow here."
            : "Pictures are slow on this computer.",
          `A draft at this size takes ${duration(draft)}${
            quality === "draft"
              ? "."
              : `, and this one ${duration((draft / SAMPLES.draft) * wanted)}.`
          }`,
          "Go on, or stop and save what there is.",
        ].join(" ");
  const alert = picture.error ?? saveError;
  const percent = Math.min(100, (samples / wanted) * 100);

  return (
    <div
      data-testid="render-stage"
      data-phase={phase}
      data-samples={whole}
      data-seconds={picture.seconds.toFixed(2)}
      className={`absolute inset-0 z-panel ${size === "screen" ? "" : "bg-carbide/85"}`}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        ref={host}
        data-testid="render-picture"
        role="img"
        aria-label="The rendered picture"
        className="absolute inset-0 flex items-center justify-center [&>canvas]:h-full [&>canvas]:w-full [&>canvas]:object-contain"
      />
      <PictureControls>
        <div
          role="progressbar"
          aria-label="Picture progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
          className="h-1 bg-carbide"
        >
          <div className="h-full bg-brass" style={{ width: `${percent}%` }} />
        </div>
        {said === null && alert === null ? null : (
          <p
            role={
              alert !== null ? "alert" : picture.outdated ? "status" : undefined
            }
            data-testid="render-status"
            className={`mt-2 font-body text-xs ${alert !== null ? "text-flag" : picture.outdated ? "text-brass" : "text-mist"}`}
          >
            {alert ?? said}
          </p>
        )}
        <p className="mt-0.5 font-body text-xs text-gauge">
          The view is held until you close the picture.
        </p>
        {slow === null ? null : (
          <div
            role="status"
            data-testid="render-slow"
            className="mt-2 border border-dashed border-etch px-2.5 py-2"
          >
            <p className="font-body text-xs text-mist">{slow}</p>
            <Button
              size="dense"
              data-testid="render-go-on"
              className="mt-1.5"
              onClick={() => {
                setPatient(size);
                slot?.focus();
              }}
            >
              Go on
            </Button>
          </div>
        )}
        <div className="mt-2.5 flex flex-wrap gap-2 [&>button]:min-h-target [&>button]:grow">
          {running ? (
            <Button data-testid="render-stop" onClick={picture.stop}>
              Stop
              <Kbd>Esc</Kbd>
            </Button>
          ) : picture.outdated ? (
            <Button data-testid="render-again" onClick={picture.again}>
              Render again
            </Button>
          ) : phase === "failed" && picture.error !== CANNOT ? (
            <Button data-testid="render-retry" onClick={picture.again}>
              Try again
            </Button>
          ) : phase === "stopped" ? (
            <Button data-testid="render-continue" onClick={picture.goOn}>
              Continue
            </Button>
          ) : null}
          <Button
            data-testid="render-save"
            className="text-mist"
            disabled={
              phase === "failed" || phase === "preparing" || samples < 1
            }
            onClick={() => void save()}
          >
            Save as PNG
          </Button>
          <Button data-testid="render-close" onClick={onClose}>
            Close
          </Button>
        </div>
      </PictureControls>
    </div>
  );
}
