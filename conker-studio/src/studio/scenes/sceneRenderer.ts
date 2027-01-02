import { editedCutscene, loadCutsceneLists } from "./cutsceneEdit.ts";
import {
  draggedScale,
  pickupRadius,
  pickupVolume,
  placementScale,
  collisionSurface,
} from "./collision.ts";
import type { StudioController } from "../controller/StudioController.ts";
import type { Tab, Asset, CutsceneEdit, Part } from "../types.ts";
import type { ViewerModel, ViewerTexture } from "../../viewer/viewerTypes.ts";
import { scrollTile, spin, loadSequences } from "./scenery-motion.ts";
import { sequenceFrame, deformation } from "./liquids.ts";
import {
  triggerDimensions,
  triggerOrientation,
  triggerScale,
  triggerShown,
} from "./volumes.ts";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { transformChanges } from "./sceneEdit.ts";
import { selection, locked } from "./placements.ts";
import * as THREE from "three";
import { sceneFields } from "../project.ts";
import { modelViewer, readViewerBytes } from "../desktopViewer.ts";
import {
  radians,
  createPartMesh,
  createSceneTexture,
  createSceneMarker,
  disposeSceneResources,
  REPEAT,
} from "./sceneGeometry.ts";
import {
  addedLater,
  characterShown,
  drawnPosition,
  shapeKey,
} from "./characters.ts";
import { characterPath } from "./characterPaths.ts";
import { neighborNodes, nodeUse } from "./navigation.ts";
import {
  areaCircle,
  graphLines,
  nodeColor,
  nodeMarker,
  nodeScale,
  pathLine,
  pointNumber,
} from "./scenePaths.ts";
import { offAtStart } from "./sceneRecords.ts";
import { attachSceneCameraControls } from "./sceneCameraControls.ts";
import {
  cameraAt,
  objectSwitches,
  showsEveryone,
  trackKind,
  trackOf,
  type CutsceneTrack,
} from "./cutscene.ts";
import {
  isFixed,
  movedRecord,
  objectAt,
  objectRecord,
} from "./cutsceneActors.ts";
import {
  applyChange,
  changesBefore,
  type ObjectChange,
} from "./earlierEvents.ts";
import {
  isLevelHidden,
  skyAt,
  skyChangesBefore,
  skyRows,
  type SkyChanges,
} from "./cutsceneSky.ts";
import { createCaptionOverlay } from "./captionOverlay.ts";
import { createGameLetters } from "./gameLetters.ts";
import { createLiquidRibbons } from "./liquidRibbons.ts";
import { createFadeOverlay } from "./fadeOverlay.ts";
import { createSkyOverlay } from "./skyOverlay.ts";
import { bubblePictures, createSubtitleOverlay } from "./subtitleOverlay.ts";
import {
  createCutsceneStage,
  type Body,
  type SolidMesh,
} from "./cutsceneStage.ts";
import {
  createCutsceneOverlay,
  insetArea,
  lookThrough,
  pictureArea,
  type CutsceneFrame,
  type PointDrag,
  type TrackPick,
} from "./cutsceneOverlay.ts";
import { FARTHEST } from "./cutsceneCameras.ts";
import { fadeAt } from "./cutsceneFades.ts";

/** Leaves some of the scene around a framed node. */
const NODE_MARGIN = 100;
/** What the game itself draws. The rest are Studio's markers. */
const GAME_LAYERS = ["initial", "scenery", "placement", "character", "draft"];

interface SurfaceUse {
  material: THREE.MeshBasicMaterial;
  part: Pick<Part, "wrap"> & { isSmooth?: boolean };
  /** What it shows. A cutscene adds some uses later. */
  stamp: string;
}

/** Whether two frames show the same cutscene with the same edits. */
const isSamePlay = (a: CutsceneFrame | null, b: CutsceneFrame | null) =>
  a?.id === b?.id && a?.edits === b?.edits;

export function createSceneRenderer(
  canvas: HTMLCanvasElement,
  studio: StudioController,
  tab: Tab,
  rows: Asset[],
  report: (message: string) => void,
  setSpeed: (speed: number) => void,
  /** Told which track of a cutscene is clicked. Records are chosen without it. */
  pickTrack?: (picked: TrackPick | null) => void,
) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
  });
  // The game draws the parts of a model in their stored order, and of two on the
  // same surface, such as an eye and its lid, the last one shows. By default the
  // order of their materials decides, which is the order that pictures load in.
  renderer.setOpaqueSort(
    (a, b) =>
      a.groupOrder - b.groupOrder ||
      a.renderOrder - b.renderOrder ||
      a.id - b.id,
  );
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(45, 1, 1, 120000),
    lens = camera.clone(),
    cameras = createCutsceneOverlay();
  const letters = createGameLetters(studio, bubblePictures, () => draw()),
    subtitles = createSubtitleOverlay(letters),
    captions = createCaptionOverlay(letters),
    fades = createFadeOverlay();
  let cutsceneFrame: CutsceneFrame | null = null,
    skyBefore: SkyChanges | undefined;
  // The original viewer works in 8-bit display values. Preserve that color
  // pipeline and specify background/grid colors in the same output space.
  const display = (hex: number) =>
    new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace);
  const background = display(0x222831);
  renderer.setClearColor(background);
  const grid = new THREE.GridHelper(
    100,
    100,
    display(0x708297),
    display(0x445262),
  );
  grid.material.transparent = true;
  grid.material.opacity = 0.48;
  grid.material.depthWrite = false;
  grid.renderOrder = -1;
  scene.add(grid);
  const root = new THREE.Group(),
    entries = new Map<string, THREE.Object3D>(),
    templates = new Map<string, THREE.Group>();
  const pickups = new Map<string, THREE.Mesh>();
  const nodeMarkers = new Map<string, ReturnType<typeof nodeMarker>>();
  const collisionMeshes = new Map<string, THREE.Mesh>();
  const surfaceParts = new Map<string, Part[]>();
  const surfaceTemplates = new Map<string, THREE.Mesh>();
  scene.add(root);
  let staging: symbol | null = null,
    closed = false,
    frame = 0,
    missing = 0;
  const motion: {
      object: THREE.Object3D;
      spin?: boolean;
      apply: (tick: number) => void;
    }[] = [],
    sequenceMaps = new Map<string, (THREE.Texture | null)[]>();
  let elapsed = 0,
    last: number | null = null,
    timer = 0;
  function animate(now: number) {
    clearTimeout(timer);
    const visible = motion.some(
      (item) => item.object.visible && !(tab.edit && item.spin),
    );
    const playing = visible && !tab.paused && !document.hidden;
    if (playing && last !== null) elapsed += Math.max(0, now - last);
    last = playing ? now : null;
    if (!visible) return;
    const tick = Math.floor((elapsed * 30) / 1000);
    for (const item of motion) if (item.object.visible) item.apply(tick);
    for (const box of selected.children)
      if (box instanceof THREE.BoxHelper && box.object?.userData.baseRotation)
        box.update();
    if (playing)
      timer = window.setTimeout(
        draw,
        Math.max(0, ((tick + 1) * 1000) / 30 - elapsed - 8),
      );
  }
  function visibility() {
    last = null;
    draw();
  }
  document.addEventListener("visibilitychange", visibility);
  const surfaces = new Map<
    string,
    {
      uses: SurfaceUse[];
      original: Part["original"];
    }
  >();
  function addSurface(
    image: string,
    original: Part["original"],
    use: Omit<SurfaceUse, "stamp">,
  ) {
    if (!surfaces.has(image)) surfaces.set(image, { uses: [], original });
    surfaces.get(image)!.uses.push({ ...use, stamp: "Original" });
  }
  /** Makes a material for a picture, which the project can have edited. */
  const pictureMaterial =
    (wrap: number[]) =>
    async (
      image: string,
      create: (original: ViewerTexture) => THREE.MeshBasicMaterial,
    ) => {
      const original = await modelViewer().texture(image);
      if (!original || closed) return null;
      const material = create(original),
        part = { wrap, isSmooth: true };
      material.map = createSceneTexture(part, original);
      addSurface(image, original, { material, part });
      return material;
    };
  const sky = createSkyOverlay(
      pictureMaterial([]),
      () => void refresh().catch(studio.fail),
    ),
    ribbons = createLiquidRibbons(pictureMaterial([REPEAT, REPEAT]));
  scene.add(ribbons.group);
  const cullable = new Set<THREE.MeshBasicMaterial>();
  // Every clone of a model uses the same material. Replace its texture once,
  // leaving unrelated buffers, draw order, camera and sibling instances intact.
  async function refresh() {
    if (closed) return;
    const updates = [];
    for (const [image, entry] of surfaces) {
      const projectPicture =
        tab.surface === "Project" ? studio.previewPictures.get(image) : null;
      const hd =
        tab.surface && tab.surface !== "Original"
          ? studio.catalog.data.hdFiles?.["hd/" + image]
          : null;
      const stamp = projectPicture?.sha256 || hd || "Original";
      const stale = entry.uses.filter((use) => use.stamp !== stamp);
      if (!stale.length) continue;
      for (const use of stale) use.stamp = stamp;
      updates.push(
        (async () => {
          const picture =
            projectPicture ||
            (hd && (await modelViewer().texture("hd/" + image))) ||
            entry.original;
          if (closed) return;
          for (const use of stale) {
            if (use.stamp !== stamp) continue;
            const { material, part } = use;
            const previousMap = material.map;
            material.map = createSceneTexture(part, picture);
            if (!!previousMap !== !!material.map) material.needsUpdate = true;
            previousMap?.dispose();
          }
        })(),
      );
    }
    await Promise.all(updates);
    draw();
  }
  const selected = new THREE.Group(),
    /** Boxes around what the chosen tracks of a cutscene move. */
    marked = new THREE.Group(),
    paths = new THREE.Group();
  scene.add(selected, marked, paths, cameras.group);
  /** The picture of a camera covers the handles behind it. */
  function guardInset(event: PointerEvent) {
    if (handles.dragging) return;
    handles.enabled = !isOnInset(event);
    // Else a press there still counts as one on what was last pointed at.
    if (!handles.enabled) handles.axis = null;
  }
  // Before the handles add their own listeners.
  canvas.addEventListener("pointermove", guardInset);
  canvas.addEventListener("pointerdown", guardInset);
  const handles = new TransformControls(camera, canvas);
  handles.setSize(0.72);
  scene.add(handles.getHelper());
  handles.addEventListener("change", draw);
  /** What the handles hold to move a point of a camera's path. */
  const grip = new THREE.Object3D(),
    isGripped = () => handles.object === grip,
    /** What the game can use. */
    gripPlace = () =>
      grip.position
        .toArray()
        .map((value) =>
          THREE.MathUtils.clamp(Math.round(value), -FARTHEST, FARTHEST),
        ) as [number, number, number];
  /** The drag of a point, until it is dropped or cancelled. */
  let drag: PointDrag | null = null;
  scene.add(grip);
  handles.addEventListener("objectChange", () => {
    if (isGripped()) drag?.show(gripPlace());
  });
  /** Takes the handles off. A drag that is under way ends without a change. */
  function letGo() {
    const cancelled = drag;
    drag = null;
    handles.detach();
    if (!cancelled) return;
    // They only end a drag themselves when the button is released.
    handles.dragging = false;
    cancelled.show(null);
  }
  /** Puts the handles on the chosen point, or takes them off. */
  function holdPoint() {
    const { cutscene, chosenCamera, chosenPoint, dragPoint, through } =
        cutsceneFrame ?? {},
      place =
        dragPoint && !through
          ? cutscene?.tracks[chosenCamera ?? -1]?.points[chosenPoint ?? -1]
          : undefined;
    if (!place) {
      if (isGripped()) letGo();
      return;
    }
    if (drag) return;
    grip.position.set(place[0], place[1], place[2]);
    if (isGripped()) return;
    handles.setMode("translate");
    handles.setSpace("world");
    handles.setTranslationSnap(1);
    handles.attach(grip);
  }
  function cancelGrip(event: KeyboardEvent) {
    if (event.key !== "Escape" || !drag) return;
    event.stopPropagation();
    letGo();
    holdPoint();
    draw();
  }
  window.addEventListener("keydown", cancelGrip, true);
  let before: StudioController["project"] | null;
  handles.addEventListener("mouseDown", () => {
    if (isGripped()) {
      drag = cutsceneFrame?.dragPoint ?? null;
      drag?.grab();
    }
    before = studio.project;
  });
  handles.addEventListener("mouseUp", () => {
    if (isGripped()) {
      const dropped = drag;
      drag = null;
      dropped?.drop(gripPlace());
      return;
    }
    const object = handles.object;
    if (
      !object ||
      !before ||
      !tab.edit ||
      studio.tab !== tab ||
      object.userData.id !== tab.id
    ) {
      sync();
      return;
    }
    const mode = handles.mode;
    const row = studio.row;
    const key =
      mode === "rotate"
        ? "rotation"
        : mode === "translate"
          ? "position"
          : row?.kind === "trigger"
            ? "dimensions"
            : "scale";
    const next =
      mode === "translate"
        ? object.position.toArray().map(Math.round)
        : mode === "rotate"
          ? [object.rotation.x, object.rotation.y, object.rotation.z].map(
              (angle) => Math.round(THREE.MathUtils.radToDeg(angle)),
            )
          : row?.kind === "trigger"
            ? triggerDimensions(
                { ...row, ...studio.edited[row.id] },
                object.scale.toArray(),
              ).map(Math.round)
            : draggedScale(
                { ...row!, ...studio.edited[object.userData.id] },
                object.scale.toArray(),
              ).map((value) => +value.toFixed(4));
    const changes = transformChanges(studio, tab, key, next);
    if (changes.length) {
      const expected = before;
      studio
        .run(() => studio.edit("Scenes · " + key, changes, expected))
        ?.finally(sync);
    } else sync();
    before = null;
  });

  const controls = attachSceneCameraControls({
    canvas,
    controller: studio,
    tab,
    camera,
    handles,
    root,
    draw,
    setSpeed,
    isFrozen: () => !!cutsceneFrame?.through,
    pick:
      pickTrack &&
      ((event) => {
        if (!isOnInset(event)) pickTrack(trackAt(event));
      }),
  });
  const facePictures = new Map<
      string,
      Promise<THREE.MeshBasicMaterial | null>
    >(),
    bodies = new Map<string, Promise<Body | null>>(),
    stage = createCutsceneStage(studio, root, (model) => {
      if (!bodies.has(model)) bodies.set(model, castBody(model));
      return bodies.get(model)!;
    });
  /** The stored characters that a moving figure stands in for. */
  const replaced = new Map<string, THREE.Object3D>();
  /** What the open cutscene moves, by the ID of its record. */
  const moved = new Map<string, CutsceneTrack>();
  /** What each track of the open cutscene moves. */
  const movedBy = new Map<number, THREE.Object3D>();
  /** What the game changed before the open cutscene, by the ID of a record. */
  const changed = new Map<string, ObjectChange>();
  /** The objects that the game finds by their number. */
  const named = new Set<string>();

  async function castBody(id: string) {
    const model = await modelViewer()
      .mesh(id)
      .catch(() => null);
    if (!model || closed) return null;
    const { group, source } = await createTemplate(model);
    templates.set("cast:" + id, group);
    return { model: source, template: group, material: facePicture };
  }
  /** Shared by every figure, and drawn as edited like any other surface. */
  function facePicture(mesh: SolidMesh, image: string) {
    if (image === mesh.userData.image) return Promise.resolve(mesh.material);
    const key = mesh.material.uuid + ":" + image;
    if (!facePictures.has(key))
      facePictures.set(
        key,
        (async () => {
          const original = await modelViewer()
            .texture(image)
            .catch(() => null);
          if (!original || closed) return null;
          const { wrap } = mesh.userData,
            material = mesh.material.clone();
          material.map = createSceneTexture({ wrap }, original);
          addSurface(image, original, { material, part: { wrap } });
          return material;
        })(),
      );
    return facePictures.get(key)!;
  }
  function clearStage() {
    staging = null;
    skyBefore = undefined;
    studio.stagedCutscene = null;
    stage.close();
    ribbons.clear();
    for (const [id, object] of replaced) entries.set(id, object);
    replaced.clear();
    moved.clear();
    movedBy.clear();
    changed.clear();
    markTracks();
  }
  function markTracks() {
    disposeSceneResources(marked);
    marked.clear();
    for (const track of cutsceneFrame?.chosen ?? []) {
      const object = movedBy.get(track);
      if (!object) continue;
      const box = new THREE.BoxHelper(object, 0xffa057);
      box.material.depthTest = false;
      box.renderOrder = 3;
      marked.add(box);
    }
  }
  /** Whether a click is on the picture of the chosen camera. */
  function isOnInset({ clientX, clientY }: MouseEvent) {
    const { left, bottom, width, height } = canvas.getBoundingClientRect(),
      area = cutsceneFrame && insetOf(cutsceneFrame, width, height);
    if (!area) return false;
    const [x, y, wide, high] = area,
      across = clientX - left - x,
      up = bottom - clientY - y;
    return across >= 0 && across <= wide && up >= 0 && up <= high;
  }
  /** The track that moves what is drawn at a click. */
  function trackAt(event: MouseEvent): TrackPick | null {
    if (!cutsceneFrame) return null;
    const { through } = cutsceneFrame,
      { left, top, width, height } = canvas.getBoundingClientRect(),
      [x, y, wide, high] = through
        ? pictureArea(width, height)
        : [0, 0, width, height],
      pointer = new THREE.Vector2(
        ((event.clientX - left - x) / wide) * 2 - 1,
        1 - ((event.clientY - top - y) / high) * 2,
      ),
      ray = new THREE.Raycaster();
    if (Math.abs(pointer.x) > 1 || Math.abs(pointer.y) > 1) return null;
    ray.setFromCamera(pointer, through ? lens : camera);
    // Cameras are drawn over everything, so a click finds them first.
    const picked = cameras.pick(ray);
    if (picked !== undefined) return picked;
    const absent = new Set(through ? outOfShot(cutsceneFrame) : []),
      hit = ray
        .intersectObjects(
          root.children.filter(
            (object) =>
              object.visible &&
              !absent.has(object) &&
              studio.catalog.records.get(object.userData.id)?.kind !==
                "trigger",
          ),
        )
        .find(({ object }) => object instanceof THREE.Mesh)?.object.userData;
    const track = hit?.track ?? moved.get(hit?.id)?.index;
    return track === undefined ? null : { track };
  }
  async function setStage(wanted: CutsceneFrame) {
    const { id, cutscene } = wanted;
    clearStage();
    // The same cutscene can be asked for again before this is done.
    const own = (staging = Symbol());
    // Bodies are cloned and entries replaced, so the scene has to be there.
    await ready;
    const script = studio.catalog.get(id),
      read = async (script: Asset) =>
        editedCutscene(
          script,
          await loadCutsceneLists(script, readViewerBytes),
          studio.edited[script.id] as CutsceneEdit | undefined,
        );
    const [before, sky] = await Promise.all([
      changesBefore(studio.catalog, script, read),
      skyChangesBefore(studio.catalog.records, script, read),
    ]).catch((error) => {
      console.warn("Earlier events unavailable", id, error);
      return [new Map<number, ObjectChange>(), undefined] as const;
    });
    if (staging !== own) return;
    skyBefore = sky;
    for (const { selector } of rows) {
      const row = objectRecord(rows, selector);
      if (row) named.add(row.id);
    }
    for (const [selector, change] of before) {
      const row = objectRecord(rows, selector);
      if (row) changed.set(row.id, change);
    }
    for (const track of cutscene.tracks) {
      const row =
        trackOf(cutscene, track.kind, track.subject) === track &&
        movedRecord(rows, track);
      if (!row) continue;
      moved.set(row.id, track);
      const object = entries.get(row.id);
      if (object) movedBy.set(track.index, object);
    }
    markTracks();
    sync();
    await ribbons.open(cutscene, rows);
    if (staging !== own) return;
    if (!(await stage.open(id, cutscene, rows[0]?.scene)) || staging !== own)
      return;
    for (const { id: actor, object, parts } of stage.objects()) {
      const track = trackOf(cutscene, trackKind.actor, actor);
      if (track) {
        movedBy.set(track.index, object);
        for (const group of [object, ...parts])
          group.traverse((part) => {
            part.userData.track = track.index;
          });
      }
      const row = rows.find(
          ({ id, spawn }) => spawn?.id === actor && moved.has(id),
        ),
        stored = row && entries.get(row.id);
      if (!row || !stored) continue;
      for (const group of [object, ...parts])
        group.traverse((part) => {
          part.userData.id = row.id;
        });
      stored.visible = false;
      replaced.set(row.id, stored);
      entries.set(row.id, object);
    }
    markTracks();
    await refresh();
    if (staging !== own) return;
    sync();
    studio.stagedCutscene = id;
  }
  /** Whether the game shows an object. Undefined if nothing says so. */
  function shownBy(
    row: Asset,
    switches: ReturnType<typeof objectSwitches>,
  ): boolean | undefined {
    if (!named.has(row.id)) return undefined;
    // The game shows what a cutscene moves, even if it was hidden.
    return (
      switches.get(row.selector) ??
      (moved.has(row.id) || changed.get(row.id)?.shown)
    );
  }
  /** Puts what the cutscene moves in its place and hides what it leaves out. */
  function playCutscene({ cutscene, time, through }: CutsceneFrame) {
    const ids = selection(tab),
      switches = objectSwitches(cutscene, time),
      everyone = showsEveryone(cutscene, time);
    stage.pose(time, !!tab.layers.character);
    ribbons.pose(time);
    for (const [id, object] of entries) {
      const source = studio.catalog.records.get(id),
        track = moved.get(id),
        chosen = ids.includes(id) && !through;
      if (!source || replaced.has(id)) continue;
      const row: Asset = Object.assign(
        { ...source },
        tab.original ? null : studio.edited[id],
      );
      if (row.spawn && (track || !everyone))
        object.visible = object.userData.inLayers && chosen;
      if (row.spawn) continue;
      const change = changed.get(id),
        shown = shownBy(row, switches) ?? true,
        state = track
          ? objectAt(track, row, time)
          : change && !isFixed(row)
            ? {
                position: applyChange(row.position, change.position),
                rotation: applyChange(row.rotation, change.rotation),
                scale: applyChange(row.scale, change.scale),
              }
            : null;
      if (!track && !change && shown) continue;
      object.visible = object.userData.inLayers && (shown || chosen);
      const pickup = pickups.get(id),
        surface = collisionMeshes.get(id);
      if (pickup) pickup.visible = !!tab.layers.collision && shown;
      if (surface) surface.visible = !!tab.layers.surfaces && shown;
      if (!state) continue;
      object.position.set(...state.position);
      object.rotation.set(
        ...(state.rotation.map(radians) as [number, number, number]),
        "YZX",
      );
      object.scale.fromArray(placementScale({ ...row, scale: state.scale }));
      pickup?.position.copy(object.position);
      surface?.position.copy(object.position);
      surface?.rotation.copy(object.rotation);
      surface?.scale.copy(object.scale);
    }
    for (const box of [...selected.children, ...marked.children])
      if (box instanceof THREE.BoxHelper) {
        box.visible = box.object.visible;
        box.update();
      }
  }
  /**
   * What must not show through a cutscene's camera: Studio's own markers, and
   * characters and objects that the game does not show at that time.
   */
  function outOfShot({ cutscene, time }: CutsceneFrame) {
    const switches = objectSwitches(cutscene, time),
      noLevel = isLevelHidden(cutscene, time);
    const objects = [...entries].flatMap(([id, object]) => {
      const row = studio.catalog.records.get(id);
      if (!row) return [];
      const absent =
        !GAME_LAYERS.includes(row.kind) ||
        row.drawEnabled === false ||
        (noLevel && row.kind === "initial") ||
        (row.spawn
          ? !replaced.has(id) && (!row.model || addedLater(row))
          : !!row.model && !(shownBy(row, switches) ?? !offAtStart(row)));
      return absent ? [object] : [];
    });
    return [
      grid,
      selected,
      paths,
      cameras.group,
      handles.getHelper(),
      ...pickups.values(),
      ...collisionMeshes.values(),
      ...objects,
    ];
  }
  /** Draws what a camera of the cutscene sees on a part of the canvas. */
  function renderPicture(
    frame: CutsceneFrame,
    track: number,
    area: readonly [x: number, y: number, width: number, height: number],
  ) {
    const shot = cameraAt(frame.cutscene, track, frame.time);
    if (!shot) return false;
    lookThrough(lens, shot);
    const hidden = outOfShot(frame).filter((object) => object.visible);
    for (const box of marked.children)
      if (box instanceof THREE.BoxHelper && hidden.includes(box.object))
        hidden.push(box);
    for (const object of hidden) object.visible = false;
    renderer.setScissorTest(true);
    renderer.setScissor(...area);
    renderer.setViewport(...area);
    renderer.autoClear = false;
    const script = studio.catalog.get(frame.id);
    sky.draw(
      renderer,
      skyAt(script, frame.cutscene, frame.time, skyBefore),
      skyRows(script, shot),
      shot,
      lens,
      area[3],
    );
    renderer.render(scene, lens);
    renderer.autoClear = true;
    renderer.setClearColor(background);
    for (const object of hidden) object.visible = true;
    return true;
  }
  function useWholeCanvas(width: number, height: number) {
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, width, height);
  }
  function renderThroughCamera(width: number, height: number) {
    if (!cutsceneFrame?.through) return false;
    const { live, time, subtitles: bubbles, chosenSubtitle } = cutsceneFrame,
      area = pictureArea(width, height);
    renderer.setClearColor(0x000000);
    renderer.clear();
    renderer.setClearColor(background);
    if (!renderPicture(cutsceneFrame, live, area)) return false;
    subtitles.draw(renderer, bubbles, chosenSubtitle, time, area);
    fades.draw(renderer, fadeAt(cutsceneFrame.cutscene, time));
    captions.draw(renderer, cutsceneFrame.captions, time, area);
    useWholeCanvas(width, height);
    return true;
  }
  /** Where the picture of the chosen camera goes, in the view from outside. */
  function insetOf(
    { cutscene, chosenCamera, through, time }: CutsceneFrame,
    width: number,
    height: number,
  ) {
    return chosenCamera !== null &&
      !through &&
      cameraAt(cutscene, chosenCamera, time)
      ? insetArea(width, height)
      : null;
  }
  function renderInset(width: number, height: number) {
    const area = cutsceneFrame && insetOf(cutsceneFrame, width, height);
    if (!cutsceneFrame || !area) return;
    const [x, y, wide, high] = area;
    // A frame, so that it stands out from the scene behind it.
    renderer.setScissorTest(true);
    renderer.setScissor(x - 2, y - 2, wide + 4, high + 4);
    renderer.setClearColor(display(0xffa057));
    renderer.clear();
    renderer.setClearColor(background);
    renderPicture(cutsceneFrame, cutsceneFrame.chosenCamera!, area);
    useWholeCanvas(width, height);
  }
  function draw() {
    if (closed || frame) return;
    frame = requestAnimationFrame((now) => {
      frame = 0;
      const width = canvas.clientWidth,
        height = canvas.clientHeight;
      if (!width || !height) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      if (
        canvas.width !== Math.floor(width * renderer.getPixelRatio()) ||
        canvas.height !== Math.floor(height * renderer.getPixelRatio())
      )
        renderer.setSize(width, height, false);
      animate(now);
      const pivot = new THREE.Vector3(...(tab.center || [0, 0, 0])),
        distance = tab.distance || 4600;
      controls.move(now, pivot);
      camera.position
        .setFromSphericalCoords(distance, Math.PI / 2 - tab.tilt, tab.angle)
        .add(pivot);
      camera.lookAt(pivot);
      grid.visible = tab.grid !== false;
      const step =
        tab.snap || Math.pow(10, Math.floor(Math.log10(distance / 10)));
      grid.scale.setScalar(step);
      grid.position.set(
        Math.round(pivot.x / step) * step,
        0,
        Math.round(pivot.z / step) * step,
      );
      if (tab.layers.node)
        for (const marker of nodeMarkers.values())
          marker.scale.setScalar(
            nodeScale(camera.position.distanceTo(marker.position)),
          );
      if (cutsceneFrame) playCutscene(cutsceneFrame);
      cameras.draw(cutsceneFrame, camera.position);
      if (renderThroughCamera(width, height)) return;
      renderer.render(scene, camera);
      renderInset(width, height);
    });
  }
  function sync() {
    if (closed) return;
    const side = tab.faces === "Solid" ? THREE.DoubleSide : THREE.FrontSide;
    for (const material of cullable) {
      if (material.side === side) continue;
      material.side = side;
      material.needsUpdate = true;
    }
    disposeSceneResources(selected);
    selected.clear();
    letGo();
    const ids = selection(tab);

    for (const [id, sceneObject] of entries) {
      if (id === "preview") {
        sceneObject.visible = true;
        continue;
      }
      const source = studio.catalog.records.get(id);
      if (!source) {
        sceneObject.visible = false;
        continue;
      }
      const row = { ...source, ...(tab.original ? {} : studio.edited[id]) };
      if (row.kind === "draft")
        sceneObject.children.forEach((object, i) => {
          const member = row.members[i];
          object.position.fromArray(member.position);
          object.rotation.set(
            radians(member.rotation[0]),
            radians(member.rotation[1]),
            radians(member.rotation[2]),
            "YZX",
          );
          object.scale.fromArray(member.scale);
        });

      sceneObject.visible =
        (row.kind === "trigger"
          ? triggerShown(row, tab, ids)
          : row.kind === "character"
            ? characterShown(row, tab, ids)
            : row.kind === "preview" || !!tab.layers[row.kind]) &&
        !(row.kind === "initial" && row.index === 3) &&
        !(tab.original && row.kind === "draft") &&
        (row.drawEnabled !== false || !!tab.layers.hidden || ids.includes(id));
      sceneObject.userData.inLayers = sceneObject.visible;
      sceneObject.position.fromArray(
        row.spawn ? drawnPosition(row) : row.position,
      );
      if (row.rotation)
        sceneObject.rotation.set(
          radians(row.rotation[0]),
          radians(row.rotation[1]),
          radians(row.rotation[2]),
          "YZX",
        );
      if (row.spinRate)
        sceneObject.userData.baseRotation = sceneObject.rotation.clone();
      // A marker for a character without a body keeps its own size.
      if (row.scale && !(row.spawn && !row.model))
        sceneObject.scale.fromArray(placementScale(row));
      const pickup = pickups.get(id);
      if (pickup) {
        pickup.position.copy(sceneObject.position);
        pickup.visible = !!tab.layers.collision;
      }
      let surface = collisionMeshes.get(id);
      if (tab.layers.surfaces && row.collisionIncluded && !surface) {
        const parts = surfaceParts.get(row.model);
        if (parts) {
          const template =
            surfaceTemplates.get(row.model) ?? collisionSurface(parts);
          surfaceTemplates.set(row.model, template);
          surface = template.clone();
          surface.userData.id = id;
          collisionMeshes.set(id, surface);
          root.add(surface);
        }
      }
      if (surface) {
        surface.visible = !!tab.layers.surfaces;
        surface.position.copy(sceneObject.position);
        surface.rotation.copy(sceneObject.rotation);
        surface.scale.copy(sceneObject.scale);
      }
      if (row.kind === "trigger") {
        sceneObject.scale.fromArray(triggerScale(row));
        sceneObject.rotation.copy(triggerOrientation(row));
        // Hide the fill but keep drawing the outline, which is a child.
        if (
          sceneObject instanceof THREE.Mesh &&
          sceneObject.material instanceof THREE.Material
        )
          sceneObject.material.visible = ids.includes(id);
      }
      if (row.kind === "sphere") sceneObject.scale.setScalar(row.radius);
      const marker = nodeMarkers.get(id);
      marker?.material.color.set(nodeColor(useOf(source), ids.includes(id)));
      // A node changes size with the view, so its color marks it, not a box.
      if (ids.includes(id) && sceneObject.visible && !marker) {
        const box = new THREE.BoxHelper(
          sceneObject,
          id === tab.id ? 0xffa057 : 0x6ab9ff,
        );
        box.material.depthTest = false;
        box.renderOrder = 3;
        selected.add(box);
        if (
          id === tab.id &&
          ids.length === 1 &&
          tab.edit &&
          !tab.original &&
          !locked(tab, id) &&
          !studio.readOnly &&
          sceneFields(row).length
        ) {
          const mode = tab.tool || "translate";
          if (
            (mode !== "rotate" || row.rotation) &&
            (mode !== "scale" || row.scale || row.dimensions)
          ) {
            handles.setMode(mode);
            handles.setSpace(tab.axis || "world");
            handles.setTranslationSnap(tab.snap || 1);
            handles.setRotationSnap(radians(tab.snap || 1));
            handles.setScaleSnap(null);
            handles.attach(sceneObject);
          }
        }
      }
    }
    drawPaths(ids);
    holdPoint();
    draw();
  }
  /** The path of each selected character shows even while the layer is off. */
  function drawPaths(ids: string[]) {
    disposeSceneResources(paths);
    paths.clear();
    if (tab.previewModel) return;
    for (const row of rows) {
      const path = characterPath(row);
      if (!path) continue;
      const active = ids.includes(row.id),
        hidden = addedLater(row) && !tab.layers.laterCharacters;
      if (!active && (!tab.layers.path || hidden)) continue;
      paths.add(pathLine(path.points, active));
      if (row.id !== tab.id) continue;
      if (path.area?.radius)
        paths.add(areaCircle(path.area.center, path.area.radius));
      path.points.forEach((point, i) => paths.add(pointNumber(i, point)));
    }
    const nodes = rows.filter((row) => row.node);
    if (tab.layers.node)
      for (const line of graphLines(nodes, ids, useOf)) paths.add(line);
  }
  const useOf = (row: Asset) =>
    nodeUse(row, (id) => studio.catalog.records.get(id)?.node?.group);
  /** Moves the camera to the selected character and its whole path. */
  function fitPath() {
    const target = entries.get(tab.id),
      path = characterPath(studio.catalog.get(tab.id));
    if (!path) return;
    const bounds = new THREE.Box3();
    if (target) bounds.expandByObject(target);
    for (const [x, y, z] of path.points)
      bounds.expandByPoint(new THREE.Vector3(x, y, z));
    fitBounds(bounds);
  }
  /** Moves the camera to the selected node and the ones it leads to. */
  function fitNode() {
    const row = studio.catalog.get(tab.id),
      bounds = new THREE.Box3();
    for (const id of [row.id, ...neighborNodes(row).map(({ id }) => id)]) {
      const position = studio.catalog.records.get(id)?.position;
      if (position) bounds.expandByPoint(new THREE.Vector3(...position));
    }
    fitBounds(bounds.expandByScalar(NODE_MARGIN));
  }
  function fit(all: boolean) {
    if (!all && cutsceneFrame) return fitCutscene(cutsceneFrame);
    const target = all ? null : entries.get(tab.id);
    const bounds = new THREE.Box3();
    if (!all && nodeMarkers.has(tab.id)) return fitNode();
    // Hidden layers, such as large trigger zones, must not push the camera out.
    // Nor may characters that wait far away from the level, or nodes, whose size
    // depends on the view.
    const actors = new Set<THREE.Object3D>(
        stage.objects().flatMap(({ object, parts }) => [object, ...parts]),
      ),
      shown = root.children.filter((object) => object.visible),
      level = shown.filter((object) => {
        const row = studio.catalog.records.get(object.userData.id);
        return !row?.spawn && !row?.node && !actors.has(object);
      });
    const framed = target ? [target] : level.length ? level : shown;
    for (const object of framed) bounds.expandByObject(object);
    fitBounds(bounds);
  }
  function fitBounds(bounds: THREE.Box3) {
    if (bounds.isEmpty()) return;
    tab.center = bounds.getCenter(new THREE.Vector3()).toArray();
    tab.distance = Math.max(
      120,
      bounds.getSize(new THREE.Vector3()).length() * 1.15,
    );
    draw();
  }
  function showCutscene(frame: CutsceneFrame | null) {
    // The renderer that takes its place gets the frame too.
    if (closed) return;
    const before = cutsceneFrame;
    cutsceneFrame = frame;
    if (!isSamePlay(before, frame)) {
      if (frame) setStage(frame).catch(studio.fail);
      else clearStage();
    }
    // What the cutscene moved or hid goes back before the next frame.
    if (!isSamePlay(before, frame) || before?.through !== frame?.through)
      sync();
    else {
      holdPoint();
      draw();
    }
    if (before?.chosen.join() !== frame?.chosen.join()) markTracks();
  }
  /** Moves the view to what is chosen, or else to all the cameras. */
  function fitCutscene({ cutscene, chosen }: CutsceneFrame) {
    const bounds = new THREE.Box3(),
      objects = chosen.flatMap((track) => movedBy.get(track) ?? []);
    for (const object of objects)
      if (object.visible) bounds.expandByObject(object);
    if (bounds.isEmpty()) bounds.copy(cameras.bounds(cutscene, chosen));
    if (bounds.isEmpty()) bounds.copy(cameras.bounds(cutscene));
    fitBounds(bounds);
  }
  /** The meshes of a model, which every record that uses it clones. */
  async function createTemplate(model: ViewerModel, pose?: string) {
    const group = new THREE.Group();
    const source = tab.surface === "Project" ? studio.modelFor(model) : model;
    const parts = source.joints?.length
      ? (pose === undefined
          ? modelViewer().bind(source)
          : await modelViewer().startPose(source, pose)
        ).map(({ part, points }) => ({ ...part, vertices: points }))
      : source.parts;
    if (!tab.previewModel) {
      surfaceParts.set(model.id, model.parts);
    }
    const sides = tab.previewModel ? null : studio.catalog.levelFaces[model.id];
    for (const [index, part] of parts.entries()) {
      const alpha = tab.previewModel
        ? null
        : studio.catalog.sceneAlpha[model.id]?.[index];
      // A zero-opacity helper must not intercept picking through it.
      if (alpha && !alpha.some(Boolean)) continue;
      const mesh = createPartMesh(part, alpha);
      // The RDP decal pass blends on top of coplanar terrain.
      // Bias only those draws, keeping normal occlusion and picking.
      if (sides && studio.catalog.levelDecals[model.id]?.[index]) {
        mesh.material.polygonOffset = true;
        // A constant bias alone still stipples on sloping cliffs in WebKit.
        mesh.material.polygonOffsetFactor = -1;
        mesh.material.polygonOffsetUnits = -2;
      }
      if (sides?.[index]) cullable.add(mesh.material);
      Object.assign(mesh.userData, {
        part: index,
        image: part.image,
        texture: part.texture,
        width: part.original?.w,
        height: part.original?.h,
        wrap: part.wrap,
      });
      if (part.image) {
        addSurface(part.image, part.original, {
          material: mesh.material,
          part,
        });
      }
      group.add(mesh);
    }
    return { group, source };
  }
  async function prepare() {
    const shapes = new Map<string, { model: string; pose?: string }>();
    if (tab.previewModel)
      shapes.set(tab.previewModel, { model: tab.previewModel });
    else
      for (const row of rows) {
        if (row.kind === "draft")
          for (const { model } of row.members) shapes.set(model, { model });
        else if (row.model)
          shapes.set(shapeKey(row), { model: row.model, pose: row.startPose });
      }
    const wanted = [...shapes];
    for (let i = 0; i < wanted.length && !closed; i += 5) {
      // Allocate in stable source order even when cache reads complete out of order.
      const batch = await Promise.all(
        wanted.slice(i, i + 5).map(([, { model }]) =>
          studio.catalog.data.items[model]
            ? modelViewer()
                .mesh(model)
                .catch(() => null)
            : null,
        ),
      );
      if (closed) return;
      for (const [offset, model] of batch.entries()) {
        const [shape, { pose }] = wanted[i + offset];
        if (!model) {
          missing++;
          continue;
        }
        const { group } = await createTemplate(model, pose);
        if (closed) return;
        templates.set(shape, group);
      }
    }
    await loadSequences(
      rows,
      templates,
      modelViewer().texture,
      createSceneTexture,
      sequenceMaps,
      () => closed,
    );
    if (closed) return;
    await refresh();
    if (closed) return;
    if (tab.previewModel) {
      const preview = templates.get(tab.previewModel)?.clone();
      if (preview) {
        preview.traverse((object) => {
          object.userData.id = "preview";
        });
        entries.set("preview", preview);
        root.add(preview);
      }
    }
    for (const row of rows) {
      if (!row.position) continue;
      const radius = pickupRadius(row);
      if (radius !== null) {
        const volume = pickupVolume(radius);
        volume.userData.id = row.id;
        pickups.set(row.id, volume);
        root.add(volume);
      }
      let sceneObject;
      if (row.kind === "draft") {
        sceneObject = new THREE.Group();
        for (const item of row.members)
          sceneObject.add(
            templates.get(item.model)?.clone() || new THREE.Group(),
          );
      } else
        sceneObject = row.model
          ? templates.get(shapeKey(row))?.clone()
          : row.node
            ? nodeMarker(useOf(row))
            : createSceneMarker(row);
      if (!sceneObject && radius !== null) {
        sceneObject = new THREE.Group();
      }
      if (!sceneObject) continue;
      const helper =
        row.drawEnabled === false
          ? new THREE.MeshBasicMaterial({
              color: display(0x76cbb9),
              wireframe: true,
              transparent: true,
              opacity: 0.65,
              depthWrite: false,
              side: THREE.DoubleSide,
            })
          : null;
      const rotate = !helper && spin(row, sceneObject);
      if (rotate)
        motion.push({
          object: sceneObject,
          spin: true,
          apply(tick) {
            if (!tab.edit) rotate(tick);
          },
        });
      const firstImage = sceneObject.children.find(
        (child) => child.userData.image,
      )?.userData.image;
      sceneObject.traverse((object) => {
        object.userData.id = row.id;
        if (!(object instanceof THREE.Mesh)) return;
        if (helper) object.material = helper;
        if (helper || row.kind !== "scenery") return;
        const maps = sequenceMaps.get(object.userData.sequenceKey);
        const original = object.material;
        const apply =
          scrollTile(row, object, firstImage) ||
          deformation(row, object, studio.catalog.pinned[row.model]);
        if (!maps && !apply) return;
        object.material = original.clone();
        motion.push({
          object: sceneObject,
          apply(tick) {
            // Only the first frame has a model texture override. Use the
            // complete ROM sequence to avoid flashing between resolutions.
            // Respect an explicit project replacement as a static override.
            object.material.map =
              maps &&
              !(
                tab.surface === "Project" &&
                studio.previewPictures.has(object.userData.image)
              )
                ? maps[sequenceFrame(row.textureSequence, tick)]
                : original.map;
            apply?.(tick);
          },
        });
      });
      if (row.node)
        nodeMarkers.set(row.id, sceneObject as ReturnType<typeof nodeMarker>);
      entries.set(row.id, sceneObject);
      root.add(sceneObject);
    }
    sync();
    if (!tab.center) fit(true);
    report(
      tab.previewModel
        ? missing
          ? "Model unavailable"
          : "Isolated bind pose · No placement created"
        : entries.size + " records · " + missing + " missing models",
    );
  }
  const resize = new ResizeObserver(draw);
  resize.observe(canvas);
  const ready = prepare().catch(studio.fail);
  return {
    ready,
    fit,
    fitPath,
    showCutscene,
    sync,
    refresh,
    zoom: controls.zoom,
    draw,
    close() {
      closed = true;
      staging = null;
      studio.stagedCutscene = null;
      stage.close();
      ribbons.clear();
      subtitles.close();
      captions.close();
      fades.close();
      sky.close();
      controls.dispose();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
      sequenceMaps.forEach((maps) => maps.forEach((map) => map?.dispose()));
      cancelAnimationFrame(frame);
      resize.disconnect();
      handles.detach();
      scene.remove(handles.getHelper());
      window.removeEventListener("keydown", cancelGrip, true);
      canvas.removeEventListener("pointermove", guardInset);
      canvas.removeEventListener("pointerdown", guardInset);
      handles.dispose();
      disposeSceneResources(scene);
      templates.forEach(disposeSceneResources);
      for (const { uses } of surfaces.values())
        for (const { material } of uses) {
          material.map?.dispose();
          material.dispose();
        }
      renderer.dispose();
    },
  };
}
