/**
 * Render's own code, loaded the first time it is asked for: most sessions never
 * make a picture. When it can't be had (no connection, or a newer Loft on the
 * server than in this tab) that is said here, over the view, and the page with
 * the user's work in it stays as it is.
 */
import { Button } from "@loft/design";
import {
  Component,
  type ComponentType,
  lazy,
  type ReactNode,
  Suspense,
  useState,
} from "react";

interface Stage {
  default: ComponentType<{ onClose: () => void }>;
}

/** Browsers may keep the answer to a failed import, so a second one asks for
 * the same file under another name; the error says which file it was. */
export async function loadStage(
  attempt: number,
  first: () => Promise<Stage> = () => import("./RenderStage"),
  again: (url: string) => Promise<Stage> = (url) =>
    import(/* @vite-ignore */ url) as Promise<Stage>,
): Promise<Stage> {
  try {
    return await first();
  } catch (failure) {
    const url = /https?:\/\/[^\s'"]+/.exec(String(failure))?.[0];
    if (attempt === 0 || url === undefined) throw failure;
    const fresh = new URL(url);
    fresh.searchParams.set("retry", String(attempt));
    return again(fresh.href);
  }
}

class Guard extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(failure: unknown) {
    console.error(failure);
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function Note({ children }: { children: ReactNode }) {
  return (
    <div
      role="dialog"
      aria-label="Render"
      className="absolute bottom-3 left-1/2 z-panel flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 border border-hairline bg-anvil p-2 shadow-float"
    >
      {children}
    </div>
  );
}

/** Kept: a file that came at the second try is still refused by its first name. */
let loaded: Stage | null = null;
const stageOf = (attempt: number) =>
  lazy(async () => (loaded ??= await loadStage(attempt)));

export function RenderLoader({ onClose }: { onClose: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const [Stage, setStage] = useState(() => stageOf(0));
  const close = (
    <Button data-testid="render-load-close" onClick={onClose}>
      Close
    </Button>
  );
  const retry = () => {
    setAttempt(attempt + 1);
    setStage(() => stageOf(attempt + 1));
  };
  return (
    <Guard
      key={attempt}
      fallback={
        <Note>
          <p
            role="alert"
            data-testid="render-load-error"
            className="max-w-md font-body text-xs text-flag"
          >
            Render could not be opened. Your work is not affected. Check the
            connection and try again; if it still fails, save your work and
            reload the page.
          </p>
          <Button data-testid="render-load-retry" onClick={retry}>
            Try again
          </Button>
          {close}
        </Note>
      }
    >
      <Suspense
        fallback={
          <Note>
            <p role="status" className="font-body text-xs text-gauge">
              Opening Render
            </p>
            {close}
          </Note>
        }
      >
        <Stage onClose={onClose} />
      </Suspense>
    </Guard>
  );
}
