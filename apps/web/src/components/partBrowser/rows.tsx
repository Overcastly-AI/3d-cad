/**
 * The kinds of row the part browser lists. Each reads its own eye from the
 * view store, so hiding one body or sketch re-renders one row.
 */
import {
  AxisIcon,
  BodyIcon,
  cx,
  DatumIcon,
  HazardIcon,
  Stamp,
  UsedByIcon,
  VerbGlyph,
} from "@loft/design";
import { memo, type ReactNode } from "react";

import type { FeatureResponse } from "../../api/parts";
import type { PluginManifest } from "../../api/plugins";
import { lumpBadgeLabel, type BodyInfo } from "../../features/bodies";
import { isCustomRow } from "../../features/customFeature";
import { featureTypeLabel } from "../../features/featureLabels";
import { holeThreadDesignation } from "../../features/hole";
import type { WaitingFeature } from "../../features/partBuild";
import { waitingReason } from "../../features/partBuild";
import { isSketch } from "../../features/partBrowser";
import { featureKey } from "../../features/partBrowserStore";
import {
  addsList,
  featureUpdate,
  updateBadgeTitle,
} from "../../features/pluginUpdate";
import {
  bodyKey,
  bodyMode,
  entityIsDrawn,
  originAxisKey,
  originPlaneKey,
  sketchIsDrawn,
  usePartViewStore,
  type OriginAxisName,
  type OriginPlaneName,
} from "../../viewport/partView";
import { customFeatureBadge, ReadOnlyBadge } from "../CustomFeatureNode";
import { BrowserRow, type BrowserRowProps } from "./BrowserRow";

/** What a row says about its build. "ok" says nothing. */
export type RowStatus =
  "ok" | "failed" | "waiting" | "suppressed" | "rolled back";

export const MESH_NOT_SPLIT = "This mesh cannot be split per body";

type RowState = Pick<BrowserRowProps, "tabStop" | "on"> & {
  selected?: boolean;
  lit?: boolean;
  renaming?: boolean;
};

/** Small quiet words at the right of a row. */
function Word({
  children,
  ...rest
}: {
  children: ReactNode;
  title?: string;
  "data-testid"?: string;
}) {
  return (
    <span className="ml-2 shrink-0 text-gauge" {...rest}>
      {children}
    </span>
  );
}

/** The status mark of a feature or a member; nothing when it built. */
function StatusMark({
  status,
  waiting,
  index,
}: {
  status: RowStatus;
  waiting?: WaitingFeature | undefined;
  index?: number;
}) {
  if (status === "failed") {
    return <HazardIcon size={14} className="ml-2 shrink-0 text-flag" />;
  }
  if (status === "suppressed") return <Word>Suppressed</Word>;
  if (status === "waiting") {
    const reason = waiting === undefined ? "Waiting" : waitingReason(waiting);
    return (
      <Word
        title={reason}
        {...(index === undefined
          ? {}
          : { "data-testid": `feature-waiting-${index}` })}
      >
        Waiting
        <span className="sr-only">{reason.slice("Waiting".length)}</span>
      </Word>
    );
  }
  return null;
}

/** A feature's kind in the user's words: the plugin's title, or the type. */
export function kindOf(
  feature: FeatureResponse,
  plugins: readonly PluginManifest[] | undefined,
): string {
  return isCustomRow(feature)
    ? customFeatureBadge(feature, plugins).text
    : featureTypeLabel(feature.feature.type);
}

export const FeatureRow = memo(function FeatureRow({
  feature,
  index,
  nested,
  open,
  users,
  status,
  waiting,
  subject,
  scoped,
  madeFace,
  selected,
  tabStop,
  lit,
  renaming,
  dragging,
  plugins,
  on,
}: RowState & {
  feature: FeatureResponse;
  index: number;
  nested: boolean;
  open: boolean | undefined;
  users: number;
  status: RowStatus;
  waiting: WaitingFeature | undefined;
  /** What a pattern or mirror repeats, for the tooltip. */
  subject: string | null;
  scoped: boolean;
  /** It made the face selected in the 3D view. */
  madeFace: boolean;
  dragging: boolean;
  plugins: readonly PluginManifest[] | undefined;
}) {
  const type = feature.feature.type;
  const drawable = type === "sketch" && status !== "rolled back";
  const drawn = usePartViewStore(
    (state) =>
      !drawable || sketchIsDrawn(state.view, feature.id, state.bodyPresent),
  );
  const custom = isCustomRow(feature) ? feature : null;
  const readOnly =
    custom !== null && customFeatureBadge(custom, plugins).readOnly;
  const update = custom === null ? null : featureUpdate(custom);
  const kind = kindOf(feature, plugins);
  // A thread is not cut in the solid, so nothing else on screen tells an
  // M10x1.5 from the plain bore beside it.
  const thread =
    feature.feature.type === "hole"
      ? holeThreadDesignation(feature.feature.params)
      : null;
  const shared = !nested && isSketch(feature) && users !== 1;
  const usedBy = users === 0 ? "nothing uses it" : `${users} features use it`;
  const said = [
    kind,
    subject === null ? "" : `of ${subject}`,
    shared ? usedBy : "",
    scoped ? "in this command" : "",
    madeFace ? "made the selected face" : "",
    drawable && !drawn ? "hidden" : "",
    status === "ok"
      ? ""
      : waiting === undefined
        ? status
        : waitingReason(waiting).replace("Waiting", "waiting"),
  ];
  return (
    <BrowserRow
      rowKey={featureKey(feature.id)}
      level={nested ? 3 : 2}
      name={feature.name}
      said={said.filter(Boolean).join(", ")}
      title={subject === null ? kind : `${kind} of ${subject}`}
      icon={<VerbGlyph verb={type} size={16} />}
      open={open}
      selected={selected === true}
      marked={scoped || madeFace}
      tabStop={tabStop}
      lit={lit === true}
      bad={status === "failed"}
      dim={nested || status !== "ok" || !drawn}
      struck={status === "suppressed"}
      dragging={dragging}
      view={drawable ? (drawn ? "solid" : "hidden") : undefined}
      renaming={renaming === true}
      on={on}
      testId={`feature-select-${index}`}
      toggleTestId={`feature-unfold-${index}`}
      viewTestId={`sketch-visibility-${feature.id}`}
      renameTestId={`feature-rename-${index}`}
      end={
        <>
          {thread === null ? null : <Word>{thread}</Word>}
          {shared ? (
            <span
              title={usedBy.charAt(0).toUpperCase() + usedBy.slice(1)}
              data-testid={`feature-users-${index}`}
              className="ml-2 flex shrink-0 items-center gap-1 font-data text-2xs text-gauge"
            >
              <UsedByIcon size={14} />
              {users}
            </span>
          ) : null}
          {update !== null && !update.quiet && !scoped ? (
            <span className="ml-2 shrink-0">
              <Stamp
                tone="brass"
                title={updateBadgeTitle(update)}
                aria-label={
                  update.adds.length > 0
                    ? `Out of date: ${update.toVersion} available, adds ${addsList(update.adds)}`
                    : `Out of date: ${update.toVersion} available`
                }
                data-testid={`feature-update-badge-${index}`}
              >
                Update
              </Stamp>
            </span>
          ) : null}
          {scoped ? (
            // The command band's own word for what the open command changes.
            <span className="ml-2 shrink-0">
              <Stamp tone="brass" data-testid={`feature-scoped-${index}`}>
                Scope
              </Stamp>
            </span>
          ) : readOnly && custom !== null ? (
            <span className="ml-2 shrink-0">
              <ReadOnlyBadge row={custom} index={index} />
            </span>
          ) : null}
          <StatusMark status={status} waiting={waiting} index={index} />
        </>
      }
    />
  );
});

/** One member a plugin's feature made: read-only, and it says if it failed. */
export function MemberRow({
  rowKey,
  name,
  type,
  status,
  tabStop,
  on,
}: Pick<RowState, "tabStop" | "on"> & {
  rowKey: string;
  name: string;
  type: string;
  status: RowStatus;
}) {
  const kind = featureTypeLabel(type);
  return (
    <BrowserRow
      rowKey={rowKey}
      level={3}
      name={name}
      said={[kind, status === "ok" ? "" : status].filter(Boolean).join(", ")}
      title={kind}
      icon={<VerbGlyph verb={type} size={16} />}
      tabStop={tabStop}
      bad={status === "failed"}
      dim
      struck={status === "suppressed"}
      on={on}
      testId="feature-member"
      end={<StatusMark status={status} />}
    />
  );
}

export const BodyRow = memo(function BodyRow({
  body,
  lumps,
  material,
  selected = false,
  tabStop,
  lit = false,
  renaming = false,
  on,
}: RowState & {
  body: BodyInfo;
  lumps: number | undefined;
  /** What it is made of, by name. */
  material: string | undefined;
}) {
  const key = bodyKey(body.baseFeatureId);
  // Drawn see-through while a sketch is open, and the row says what is drawn.
  const mode = usePartViewStore((state) =>
    bodyMode(state.view, key, state.sketchOpen),
  );
  const partitioned = usePartViewStore((state) => state.partitioned);
  const badge = lumpBadgeLabel(lumps);
  const at = body.ordinal - 1;
  return (
    <li role="none" data-testid="body-row" data-visibility={mode}>
      <BrowserRow
        rowKey={key}
        level={2}
        name={body.label}
        said={[
          `body made by ${body.name}`,
          material ?? "",
          mode === "solid" ? "" : mode === "ghost" ? "see-through" : "hidden",
        ]
          .filter(Boolean)
          .join(", ")}
        title={`${body.label}, made by ${body.name}`}
        icon={<BodyIcon size={16} />}
        selected={selected}
        tabStop={tabStop}
        lit={lit}
        dim={mode === "hidden"}
        view={mode}
        viewBlocked={partitioned ? undefined : MESH_NOT_SPLIT}
        renaming={renaming}
        on={on}
        testId={`body-select-${at}`}
        nameTestId={`body-name-${at}`}
        viewTestId={`body-visibility-${at}`}
        renameTestId={`body-rename-${at}`}
        end={
          <>
            {badge === null ? null : (
              <span
                data-testid={`body-lumps-${at}`}
                title="A body in several separate pieces"
                className={cx("ml-2 shrink-0 font-data text-2xs text-gauge")}
              >
                {badge}
              </span>
            )}
            {material === undefined ? null : (
              <span
                data-testid={`body-material-${at}`}
                title={material}
                className="ml-2 max-w-[45%] shrink-0 truncate font-body text-2xs text-gauge"
              >
                {material}
              </span>
            )}
          </>
        }
      />
    </li>
  );
});

export type OriginEntity =
  | { kind: "plane"; name: OriginPlaneName }
  | { kind: "axis"; name: OriginAxisName };

export function originKey(entity: OriginEntity): string {
  return entity.kind === "plane"
    ? originPlaneKey(entity.name)
    : originAxisKey(entity.name);
}

export function OriginRow({
  entity,
  tabStop,
  lit = false,
  on,
}: RowState & { entity: OriginEntity }) {
  const key = originKey(entity);
  const drawn = usePartViewStore((state) => entityIsDrawn(state.view, key));
  return (
    <li role="none" data-drawn={drawn || undefined}>
      <BrowserRow
        rowKey={key}
        level={2}
        name={`${entity.name} ${entity.kind}`}
        said={drawn ? "" : "hidden"}
        icon={
          entity.kind === "plane" ? (
            <DatumIcon size={16} />
          ) : (
            <AxisIcon size={16} />
          )
        }
        tabStop={tabStop}
        lit={lit}
        dim={!drawn}
        view={drawn ? "solid" : "hidden"}
        on={on}
        testId={`origin-row-${entity.name}`}
        viewTestId={`origin-${entity.kind}-${entity.name}`}
      />
    </li>
  );
}
