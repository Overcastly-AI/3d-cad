/**
 * The part workspace's left rail: the browser panel, its search box, the
 * failure pinned above it, and the menus of the rows that are not features
 * (a feature's menu is the timeline's too, so `FeatureMenu` is mounted by the
 * page). Everything a collapsed panel must not lose lives here, not in the
 * tree, which unmounts with it.
 */
import { useCallback, useEffect, useMemo, useState } from "react";

import type { FeatureResponse } from "../../api/parts";
import { AddonOffer } from "../../components/AddonOffer";
import { ChromeRail } from "../../components/ChromeRail";
import { FloatingPanel } from "../../components/FloatingPanel";
import {
  BuildFailure,
  useHeldFailure,
} from "../../components/partBrowser/BuildFailure";
import { BrowserSearch } from "../../components/partBrowser/BrowserSearch";
import { PartBrowser } from "../../components/partBrowser/PartBrowser";
import {
  originKey,
  type OriginEntity,
} from "../../components/partBrowser/rows";
import { RightClickMenu } from "../../components/RightClickMenu";
import type { MenuPlace } from "../../components/useMenuPress";
import type { BodyInfo } from "../../features/bodies";
import { isCustomRow } from "../../features/customFeature";
import { solveSummary, type BuildFeatureRef } from "../../features/partBuild";
import type { PickKind } from "../../features/materialPick";
import { featureRows, FILTER_LABEL } from "../../features/partBrowser";
import { rowOf } from "../../features/partSubject";
import {
  featureKey,
  groupKey,
  usePartBrowserStore,
  type BrowserGroup,
} from "../../features/partBrowserStore";
import { barSlotIndex } from "../../features/rollback";
import { usePrefetchIntent } from "../../features/prefetch";
import { useGlobalKeys } from "../../lib/modalGate";
import type { SketchPlaneSpec } from "../../sketch/plane";
import {
  bodyKey,
  usePartViewStore,
  type PartBodyView,
} from "../../viewport/partView";
import { bodyMenu, groupMenu, originMenu } from "./browserMenus";
import type { EditorRepick } from "./useEditorRepick";
import type { EditorSeat } from "./useEditorSeat";
import type { FeatureCatalog } from "./useFeatureCatalog";
import type { Appearances } from "./useAppearances";
import type { MaterialControls } from "./useMaterialControls";
import { useBodyRenames } from "./useBodyRenames";
import type { PartDocument } from "./usePartDocument";
import { usePluginCatalog } from "./usePluginCatalog";
import type { TreeActions } from "./useTreeActions";
import type { ViewportState } from "./useViewportState";
import type { PartMenu } from "./viewportMenu";

/** An open menu that is not a feature's. */
interface RowMenu {
  /** The row it is about, lit while it is open. */
  key: string;
  about:
    | { is: "body"; id: string }
    | { is: "origin"; entity: OriginEntity }
    | { is: "group"; group: BrowserGroup };
  at: MenuPlace;
}

export function PartBrowserRail({
  partDocument,
  viewportState,
  editorSeat,
  editorOpen,
  treeActions,
  editorRepick,
  featureCatalog,
  selectFeature,
  faceMakerId,
  pickFeature,
  startSketchOn,
  openCombine,
  openPicker,
  materialPanel,
}: {
  partDocument: Pick<
    PartDocument,
    "tree" | "evaluation" | "partId" | "part" | "queryClient" | "mode"
  >;
  viewportState: Pick<ViewportState, "build">;
  editorSeat: Pick<
    EditorSeat,
    "selectedFeatureId" | "setSelectedFeatureId" | "scopedFeatureIds"
  >;
  /** A feature's editor is open in the rail above the browser. */
  editorOpen: boolean;
  treeActions: Pick<
    TreeActions,
    | "keepAsOneBody"
    | "disjointRecovering"
    | "treeMenu"
    | "openTreeMenu"
    | "renamingId"
    | "commitRename"
    | "setRenamingId"
    | "reorderTree"
    | "setTreeActionError"
    | "requestDeleteFeature"
    | "deleteFeatureFromKey"
    | "updatePlugins"
    | "updatingPlugins"
    | "skippedUpdates"
    | "setSkippedUpdates"
  >;
  editorRepick: Pick<
    EditorRepick,
    "repickFace" | "repickEdges" | "dismissedMovedEdges" | "dismissMovedEdge"
  >;
  featureCatalog: Pick<FeatureCatalog, "bodies" | "lumpsByFeature">;
  /** Open a feature's editor. */
  selectFeature: (feature: FeatureResponse) => void;
  /** The feature that made the selected face. */
  faceMakerId: string | null;
  /** Select it only. */
  pickFeature: (feature: FeatureResponse) => void;
  startSketchOn: (plane: SketchPlaneSpec) => void;
  openCombine: () => void;
  openPicker: Appearances["openOn"];
  materialPanel: Pick<MaterialControls, "materialControls">;
}) {
  const { tree, evaluation, part, mode } = partDocument;
  const { build } = viewportState;
  const { selectedFeatureId, setSelectedFeatureId, scopedFeatureIds } =
    editorSeat;
  const { bodies, lumpsByFeature } = featureCatalog;
  const { renamingId, setRenamingId, treeMenu } = treeActions;
  const { catalog: plugins } = usePluginCatalog();
  const { renameBody, renameError } = useBodyRenames(partDocument);
  const [renamingBody, setRenamingBody] = useState<string | null>(null);
  const [menu, setMenu] = useState<RowMenu | null>(null);
  const sketching = mode !== "off";
  const partName = part.data?.name ?? "";
  const loaded = tree.data;
  const features = useMemo(() => loaded?.features ?? [], [loaded]);

  // Selecting a feature says that everything before it is settled, so the
  // worker rebuilds that much while the user reads (docs/PERF.md PERF-1b).
  usePrefetchIntent(
    loaded !== undefined && selectedFeatureId !== null
      ? {
          partId: loaded.part_id,
          featureId: selectedFeatureId,
          kind: "feature_edit",
        }
      : null,
  );

  // What is hidden belongs to one part, and so does what is folded.
  const subject = loaded?.part_id ?? null;
  const setSubject = usePartViewStore((state) => state.setSubject);
  const setBodies = usePartViewStore((state) => state.setBodies);
  const setPart = usePartBrowserStore((state) => state.setPart);
  useEffect(() => {
    if (subject === null) return;
    setSubject(subject);
    setPart(subject);
  }, [subject, setSubject, setPart]);
  // The scene's list of bodies, with the piece counts that let it split one
  // mesh into bodies (`viewport/bodyPartition.ts`).
  const bodyViews = useMemo<PartBodyView[]>(
    () =>
      bodies.map((body) => ({
        key: bodyKey(body.baseFeatureId),
        label: body.label,
        lumps: lumpsByFeature.get(body.baseFeatureId) ?? 1,
      })),
    [bodies, lumpsByFeature],
  );
  useEffect(() => {
    if (subject !== null) setBodies(bodyViews);
  }, [subject, bodyViews, setBodies]);

  const usersOf = usePartBrowserStore((state) => state.usersOf);
  const usersOfName = features.find((f) => f.id === usersOf)?.name ?? null;

  const renamingKey =
    renamingId !== null ? featureKey(renamingId) : renamingBody;
  const rename = useCallback(
    (key: string) => {
      const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(8)];
      setRenamingId(kind === "feature" ? id : null);
      setRenamingBody(kind === "feature" ? null : key);
      if (kind === "feature") setSelectedFeatureId(id);
    },
    [setRenamingId, setSelectedFeatureId],
  );
  // F2 on the selected feature, from the 3D view or the timeline too.
  useGlobalKeys(
    "rename the selected feature",
    selectedFeatureId !== null && !editorOpen && !sketching
      ? (event) => {
          if (event.key !== "F2") return;
          event.preventDefault();
          rename(featureKey(selectedFeatureId));
        }
      : null,
  );

  const selectBody = (body: BodyInfo) => {
    const feature = rowOf(body.baseFeatureId, features);
    if (feature === undefined) return;
    pickFeature(feature);
    usePartBrowserStore.getState().pickBody({
      key: bodyKey(body.baseFeatureId),
      featureId: feature.id,
    });
  };
  const editBody = (body: BodyInfo) => {
    const feature = rowOf(body.baseFeatureId, features);
    if (feature !== undefined) selectFeature(feature);
  };

  const held = useHeldFailure(build, subject);
  const rows = useMemo(
    () =>
      featureRows(
        features,
        barSlotIndex(features, loaded?.rollback_feature_id ?? null),
      ),
    [features, loaded],
  );
  const goTo = (failure: BuildFeatureRef) => {
    const row = rows.find((r) => r.feature.id === failure.id);
    if (row === undefined) return;
    const browser = usePartBrowserStore.getState();
    browser.clearSearch();
    browser.setOpen(groupKey("features"), true);
    if (row.ownerId !== null) browser.setOpen(featureKey(row.ownerId), true);
    browser.pickBody(null);
    pickFeature(row.feature);
    browser.requestFocus(featureKey(failure.id));
  };

  /** Opens the picker on one body, as the 3D view's menu does. */
  const pickOn = (kind: PickKind) => (body: BodyInfo) =>
    openPicker(kind, { bodies: [body.baseFeatureId] });
  const allBodies = bodies.map((body) => body.baseFeatureId);
  const { rows: materialRows, library } = materialPanel.materialControls;
  const materialNames = useMemo(() => {
    const names = new Map<string, string>(
      library.map((one) => [one.key, one.name]),
    );
    return new Map(
      materialRows.flatMap(({ baseFeatureId, material }) => {
        const name = material === null ? undefined : names.get(material);
        return name === undefined ? [] : [[baseFeatureId, name] as const];
      }),
    );
  }, [materialRows, library]);

  const close = useCallback(() => setMenu(null), []);
  /** The open menu's rows as they are now, or null once its row is gone. */
  const menuOf = ({
    about,
  }: RowMenu): (PartMenu & { testId: string }) | null => {
    if (about.is === "origin") {
      return {
        testId: "origin-context-menu",
        ...originMenu(about.entity, {
          sketching,
          sketchOn: (on) => {
            if (on.kind === "plane")
              startSketchOn({ kind: "origin", base: on.name });
          },
        }),
      };
    }
    if (about.is === "group") {
      const folding = rows.filter(
        (row) => row.sketches.length > 0 || isCustomRow(row.feature),
      );
      return {
        testId: "group-context-menu",
        ...groupMenu(
          about.group,
          folding.map((row) => row.feature),
          {
            openMaterial: () => openPicker("material", { bodies: allBodies }),
            openAppearance: () =>
              openPicker("appearance", { bodies: allBodies }),
          },
        ),
      };
    }
    const body = bodies.find((b) => b.baseFeatureId === about.id);
    if (body === undefined) return null;
    return {
      testId: "body-context-menu",
      ...bodyMenu(body, {
        madeBy: rowOf(body.baseFeatureId, features),
        sketching,
        rename: (b) => rename(bodyKey(b.baseFeatureId)),
        edit: selectFeature,
        openMaterial: pickOn("material"),
        openAppearance: pickOn("appearance"),
        openCombine,
      }),
    };
  };

  return (
    <>
      <ChromeRail side="left">
        <FloatingPanel
          side="left"
          title="Browser"
          id="tree"
          contentScrollsItself
          header={
            <>
              <PartSearch partName={partName} usersOfName={usersOfName} />
              <AddonOffer features={features} plugins={plugins} />
              {held === null ? null : (
                <BuildFailure build={held} compact={editorOpen} onGoTo={goTo} />
              )}
            </>
          }
          whenCollapsed={(expand) =>
            held === null ? null : (
              <BuildFailure
                build={held}
                compact={editorOpen}
                onGoTo={(failure) => {
                  expand();
                  goTo(failure);
                }}
              />
            )
          }
        >
          <PartBrowser
            partName={partName}
            tree={loaded}
            treeError={tree.error}
            evaluation={evaluation.data}
            build={build}
            bodies={bodies}
            lumpsByFeature={lumpsByFeature}
            materialNames={materialNames}
            selectedFeatureId={selectedFeatureId}
            faceMakerId={faceMakerId}
            scopedFeatureIds={scopedFeatureIds ?? undefined}
            plugins={plugins}
            repairs={{
              onKeepAsOneBody: treeActions.keepAsOneBody,
              recoveringDisjoint: treeActions.disjointRecovering,
              onRepickFace: editorRepick.repickFace,
              onRepickEdges: editorRepick.repickEdges,
              dismissedWarnings: editorRepick.dismissedMovedEdges,
              onDismissWarning: editorRepick.dismissMovedEdge,
            }}
            onSelectFeature={pickFeature}
            onEditFeature={selectFeature}
            // With nothing open the key deletes at once (Undo brings it back);
            // over an open command it asks first, as the menu does.
            onDeleteFeature={
              editorOpen || sketching
                ? treeActions.requestDeleteFeature
                : treeActions.deleteFeatureFromKey
            }
            onSelectBody={selectBody}
            onEditBody={editBody}
            onFeatureMenu={treeActions.openTreeMenu}
            onBodyMenu={(body, at) =>
              setMenu({
                key: bodyKey(body.baseFeatureId),
                about: { is: "body", id: body.baseFeatureId },
                at,
              })
            }
            onOriginMenu={(entity, at) =>
              setMenu({
                key: originKey(entity),
                about: { is: "origin", entity },
                at,
              })
            }
            onGroupMenu={(group, at) =>
              setMenu({
                key: groupKey(group),
                about: { is: "group", group },
                at,
              })
            }
            menuKey={
              treeMenu !== null
                ? featureKey(treeMenu.featureId)
                : (menu?.key ?? null)
            }
            renamingKey={renamingKey}
            onRename={rename}
            onCancelRename={() => {
              setRenamingId(null);
              setRenamingBody(null);
            }}
            onRenameFeature={treeActions.commitRename}
            onRenameBody={(body, name, shown) => {
              if (name.trim() !== shown) renameBody(body, name, shown);
            }}
            renameError={renameError}
            onReorder={treeActions.reorderTree}
            onNotMoved={treeActions.setTreeActionError}
            onUpdatePlugins={treeActions.updatePlugins}
            updatingPlugins={treeActions.updatingPlugins}
            skippedUpdates={treeActions.skippedUpdates}
            onDismissSkippedUpdates={() => treeActions.setSkippedUpdates([])}
          />
        </FloatingPanel>
        {/* Said, not shown: the mark on the row and the pinned failure are what
            a sighted reader needs, and "Solved" on a solved part is noise. */}
        <span className="sr-only" data-testid="eval-status" aria-live="polite">
          {solveSummary(build)}
        </span>
      </ChromeRail>
      {menu === null ? null : (
        <OpenRowMenu menu={menu} menuOf={menuOf} onClose={close} />
      )}
    </>
  );
}

function PartSearch({
  partName,
  usersOfName,
}: {
  partName: string;
  /** Set while only one feature and what uses it is listed. */
  usersOfName: string | null;
}) {
  const query = usePartBrowserStore((state) => state.query);
  const filter = usePartBrowserStore((state) => state.filter);
  const setQuery = usePartBrowserStore((state) => state.setQuery);
  const setFilter = usePartBrowserStore((state) => state.setFilter);
  const clearSearch = usePartBrowserStore((state) => state.clearSearch);
  return (
    <BrowserSearch
      name={partName}
      query={query}
      onQuery={setQuery}
      filters={FILTER_LABEL}
      filter={usersOfName === null ? filter : null}
      showing={
        usersOfName !== null
          ? `What uses ${usersOfName}`
          : filter === "all"
            ? null
            : FILTER_LABEL[filter]
      }
      onFilter={setFilter}
      onShowAll={clearSearch}
    />
  );
}

/** Its rows follow what is shown and hidden, and the part, while it is open. */
function OpenRowMenu({
  menu,
  menuOf,
  onClose,
}: {
  menu: RowMenu;
  menuOf: (menu: RowMenu) => (PartMenu & { testId: string }) | null;
  onClose: () => void;
}) {
  usePartViewStore();
  const rows = menuOf(menu);
  const gone = rows === null;
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);
  if (rows === null) return null;
  return (
    <RightClickMenu
      {...menu.at}
      heading={rows.heading}
      aria-label={rows.heading?.label ?? "Actions"}
      data-testid={rows.testId}
      sections={rows.sections}
      onClose={onClose}
    />
  );
}
