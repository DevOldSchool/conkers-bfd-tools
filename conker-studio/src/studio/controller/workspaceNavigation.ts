import type { Tab, Asset } from "../types.ts";
import type {
  StudioController,
  NavigationRequest,
} from "./StudioController.ts";
import {
  builderSpace,
  cutsceneSpace,
  isCutscene,
  scriptSpace,
} from "../catalog.ts";
import { modelViewer } from "../desktopViewer.ts";

export function createWorkspaceNavigation(studio: StudioController) {
  let nextTabId = 0;
  const history = {
    back: [] as Tab[],
    forward: [] as Tab[],
    closed: [] as Tab[],
  };
  const createTab = (space: number, id: string): Tab => ({
    uid: ++nextTabId,
    space,
    id,
    query: "",
    scroll: 0,
    listLimit: 70,
    // Going back restores only the fields a tab had.
    isCutsceneListOpen: false,
    cutsceneTime: undefined,
    cutsceneView: "Camera",
    timelineRow: null,
    cameraPoint: null,
    inspector: "Properties",
    layers: {
      initial: true,
      scenery: true,
      placement: true,
      character: true,
      // Half the scenes with characters have no others.
      laterCharacters: true,
      // A selected character's path always shows.
      path: false,
      node: false,
      hidden: false,
      // Trigger volumes cover most of a scene.
      trigger: false,
      disabledTriggers: false,
      // A cutscene shows what the game draws, without what Studio adds.
      collision: space !== cutsceneSpace,
      surfaces: false,
      sphere: false,
      spawn: space !== cutsceneSpace,
      camera: false,
      draft: true,
    },
    zoom: 1,
    angle: 0.62,
    tilt: 0.6,
    config: "Release",
    channel: "RGBA",
    layer: "Compare",
    time: 0,
  });
  function captureTab() {
    if (studio.space === 0) studio.tab.model = modelViewer().snapshot();
    studio.tab.scroll =
      document.querySelector(".asset-library")?.scrollTop ?? studio.tab.scroll;
    return { ...studio.tab, layers: { ...studio.tab.layers } };
  }
  async function previewModel(model: string) {
    const targetTab = studio.active[3],
      record = studio.catalog.get("model:" + model);
    await navigate({ space: 3 });
    if (studio.tab !== targetTab) return;
    const { center, distance, angle, tilt, surface } = targetTab;
    studio.set({
      previewCamera: targetTab.previewCamera || {
        center,
        distance,
        angle,
        tilt,
        surface,
      },
      previewModel: record.key,
      edit: false,
      surface: studio.project || studio.previewPictures.size ? "Project" : "HD",
      center: null,
      distance: null,
      angle: 0.35,
      tilt: 0.25,
    });
  }
  function endModelPreview(targetTab = studio.tab) {
    const saved = targetTab.previewCamera || {};
    Object.assign(targetTab, saved, {
      previewModel: null,
      previewCamera: null,
    });
    if (
      !studio.project &&
      !studio.previewPictures.size &&
      targetTab.surface === "Project"
    )
      targetTab.surface = "Original";
    studio.update();
  }
  function resolveDestinationTab(
    space: number,
    destinationId: string | undefined,
    { tab, duplicate, restore }: NavigationRequest,
  ) {
    const activeTab = studio.active[space];
    let targetTab: Tab | undefined =
      tab ||
      studio.tabs[space].find(
        (tab) => destinationId && tab.id === destinationId,
      ) ||
      activeTab;
    if (duplicate) {
      targetTab = {
        ...activeTab,
        uid: ++nextTabId,
        layers: { ...activeTab.layers },
        edit: false,
        temp: null,
      };
      studio.tabs[space].push(targetTab);
    }
    if (restore) {
      targetTab = studio.tabs[space].find((tab) => tab.uid === restore.uid);
      if (!targetTab) {
        targetTab = { ...restore };
        studio.tabs[space].push(targetTab);
      }
      Object.assign(targetTab, restore, { edit: false });
      if (space === builderSpace && !studio.project?.configs[targetTab.config])
        targetTab.config = "Release";
    }
    return targetTab;
  }
  function resetTabForAsset(
    space: number,
    targetTab: Tab,
    previous: Tab,
    row: Asset,
    destinationId: string,
  ) {
    targetTab.compare = null;
    if (
      targetTab.layer === "Temporary" ||
      (targetTab.layer === "Edit" &&
        !studio.textureDrafts.drafts.has(destinationId))
    )
      targetTab.layer = "Compare";
    targetTab.selection = [];
    if (
      row.space === 3 &&
      studio.catalog.records.get(targetTab.id)?.scene !== row.scene
    )
      Object.assign(targetTab, {
        edit: false,
        center: null,
        bookmark: null,
        selection: [],
      });
    if (space === cutsceneSpace) {
      const previousScene = studio.catalog.records.get(targetTab.id)?.scene;
      if (previousScene !== row.scene)
        Object.assign(targetTab, { center: null, bookmark: null });
      Object.assign(targetTab, {
        cutsceneTime: undefined,
        cutsceneView: "Camera",
        timelineRow: null,
        cameraPoint: null,
        zoom: 1,
      });
    }
    // Selection within a library keeps its scroll and expanded page count.
    // Reset only when navigating into a different set of results.
    if (
      space !== previous.space ||
      (row.space === 3 &&
        row.scene !== studio.catalog.records.get(targetTab.id)?.scene)
    )
      Object.assign(targetTab, { scroll: 0, listLimit: 70 });
    if (row.space === 1 && previous.space !== row.space)
      Object.assign(targetTab, { category: "", status: "" });
    if (row.space === 2 && previous.space !== row.space)
      targetTab.kind = undefined;
    if (row.space === scriptSpace && previous.space !== space)
      Object.assign(targetTab, { kind: undefined, category: "", query: "" });
    Object.assign(targetTab, {
      id: destinationId,
      temp: null,
      audioTemp: null,
      audioLayer: null,
      nativeEvent: undefined,
      timing: undefined,
      time: 0,
      range: null,
      model: null,
      focus: null,
    });
    // One script list covers every scene, so choosing from it keeps the filter.
    if (
      row.space !== scriptSpace &&
      row.scene !== studio.catalog.records.get(previous.id)?.scene
    )
      targetTab.query = "";
  }
  async function navigate({
    space: requested,
    id,
    tab,
    duplicate = false,
    part,
    time,
    timeline,
    nativeEvent,
    restore,
    history: recordHistory = true,
  }: NavigationRequest = {}) {
    if (studio.panel)
      return studio.mainNavigate({
        space: requested,
        id,
        time,
        part,
        timeline,
      });
    if (studio.restoring) return;
    let row = id ? studio.catalog.get(id) : null;
    if (row?.kind === "handler") {
      studio.traceID = row.id;
      studio.open("logic");
      return;
    }
    if (row?.kind === "motion")
      row = studio.catalog.get(studio.catalog.refs(row.id).incoming[0].from);
    // A cutscene is a script, which has a workspace of its own.
    const space =
      row && !(requested === cutsceneSpace && isCutscene(row))
        ? row.space
        : (requested ?? studio.space);
    const destinationId =
      row?.kind === "route" ? "model:" + row.model : row?.id;
    if (
      restore &&
      !studio.catalog.records.has(restore.id) &&
      restore.space !== builderSpace
    ) {
      showMissingSelection(restore);
      return;
    }
    const previous = captureTab();
    if (recordHistory) {
      history.back.push(previous);
      if (history.back.length > 80) history.back.shift();
      history.forward = [];
    }
    studio.modal = null;
    modelViewer().stop();
    studio.stopAudio?.();
    const targetTab = resolveDestinationTab(space, destinationId, {
      tab,
      duplicate,
      restore,
    });
    if (destinationId && space === 3 && targetTab.previewModel)
      endModelPreview(targetTab);
    if (row && destinationId && destinationId !== targetTab.id)
      resetTabForAsset(space, targetTab, previous, row, destinationId);
    if (
      row?.space === 3 &&
      row.scene !== studio.catalog.records.get(previous.id)?.scene &&
      previous.space === 3
    ) {
      targetTab.center = null;
      targetTab.bookmark = null;
    }
    if (row?.space === 3 && row.kind !== "scene" && row.kind !== "group")
      targetTab.layers[row.kind] = true;
    if (
      nativeEvent &&
      row?.playbacks?.some(
        (playback) =>
          playback.lines.length &&
          playback.script + "." + playback.event === nativeEvent,
      )
    )
      targetTab.nativeEvent = nativeEvent;
    if (time != null) targetTab.time = time;
    if (timeline) {
      targetTab.cutsceneTime = timeline.time;
      if (timeline.row)
        Object.assign(targetTab, {
          timelineRow: timeline.row,
          cameraPoint: null,
        });
    }
    studio.space = space;
    studio.active[space] = targetTab;
    document.body.dataset.space = String(space);
    studio.update();
    if (space === 0) {
      studio.restoring = true;
      try {
        if (targetTab.model && (previous.uid !== targetTab.uid || restore))
          await modelViewer().restore(targetTab.model);
        if (destinationId && row)
          await modelViewer().open(
            destinationId.slice(6),
            row.kind === "route" ? row : null,
            part,
            time,
          );
      } finally {
        studio.restoring = false;
        studio.modelChanged();
        modelViewer().draw();
      }
    }
  }
  function navigateHistory(direction: "back" | "forward") {
    const historyStack = direction === "back" ? history.back : history.forward;
    // Navigation ignores requests while a model loads. Keep the entry.
    if (!historyStack.length || studio.restoring) return;
    const entry = historyStack.at(-1)!;
    if (entry.space !== builderSpace && !studio.catalog.records.has(entry.id)) {
      showMissingSelection(entry, direction);
      return;
    }
    const restore = historyStack.pop()!;
    (direction === "back" ? history.forward : history.back).push(captureTab());
    return studio.run(() =>
      navigate({ space: restore.space, restore, history: false }),
    );
  }
  function showMissingSelection(
    entry: Tab,
    direction?: "back" | "forward" | "closed",
  ) {
    studio.missingSelection = { entry, direction };
    studio.open("missing");
  }
  function reopenClosedTab() {
    const entry = history.closed.at(-1);
    if (!entry || studio.restoring) return;
    if (entry.space !== builderSpace && !studio.catalog.records.has(entry.id)) {
      showMissingSelection(entry, "closed");
      return;
    }
    history.closed.pop();
    return navigate({ space: entry.space, restore: entry });
  }
  function moveTab(uid: number, index: number) {
    const tabs = studio.tabs[studio.space],
      currentIndex = tabs.findIndex((targetTab) => targetTab.uid === uid);
    if (
      currentIndex < 0 ||
      index < 0 ||
      index >= tabs.length ||
      currentIndex === index
    )
      return;
    tabs.splice(index, 0, tabs.splice(currentIndex, 1)[0]);
    studio.update();
  }
  function closeTab() {
    const group = studio.tabs[studio.space];
    if (group.length < 2 || studio.restoring) return;
    history.closed.push(captureTab());
    if (history.closed.length > 10) history.closed.shift();
    group.splice(group.indexOf(studio.tab), 1);
    return studio.run(() => navigate({ tab: group.at(-1), history: false }));
  }

  return {
    history,
    createTab,
    navigate,
    captureTab,
    navigateHistory,
    reopenClosedTab,
    moveTab,
    closeTab,
    previewModel,
    endModelPreview,
  };
}
