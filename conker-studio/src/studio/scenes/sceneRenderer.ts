import {
  draggedScale,
  pickupRadius,
  pickupVolume,
  placementScale,
  collisionSurface,
} from "./collision.ts";
import type { StudioController } from "../controller/StudioController.ts";
import type { Tab, Asset, Part } from "../types.ts";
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
import { modelViewer } from "../desktopViewer.ts";
import {
  radians,
  createPartMesh,
  createSceneTexture,
  createSceneMarker,
  disposeSceneResources,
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
import { attachSceneCameraControls } from "./sceneCameraControls.ts";

/** Leaves some of the scene around a framed node. */
const NODE_MARGIN = 100;

export function createSceneRenderer(
  canvas: HTMLCanvasElement,
  studio: StudioController,
  tab: Tab,
  rows: Asset[],
  report: (message: string) => void,
  setSpeed: (speed: number) => void,
) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(45, 1, 1, 120000);
  // The original viewer works in 8-bit display values. Preserve that color
  // pipeline and specify background/grid colors in the same output space.
  const display = (hex: number) =>
    new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace);
  renderer.setClearColor(display(0x222831));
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
  let closed = false,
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
      uses: { material: THREE.MeshBasicMaterial; part: Part }[];
      original: Part["original"];
      stamp: string;
    }
  >();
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
      if (entry.stamp === stamp) continue;
      entry.stamp = stamp;
      updates.push(
        (async () => {
          const picture =
            projectPicture ||
            (hd && (await modelViewer().texture("hd/" + image))) ||
            entry.original;
          if (closed || entry.stamp !== stamp) return;
          for (const { material, part } of entry.uses) {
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
    paths = new THREE.Group();
  scene.add(selected, paths);
  const handles = new TransformControls(camera, canvas);
  handles.setSize(0.72);
  scene.add(handles.getHelper());
  handles.addEventListener("change", draw);
  let before: StudioController["project"] | null;
  handles.addEventListener("mouseDown", () => {
    before = studio.project;
  });
  handles.addEventListener("mouseUp", () => {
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
  });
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
      renderer.render(scene, camera);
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
    handles.detach();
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
    const target = all ? null : entries.get(tab.id);
    const bounds = new THREE.Box3();
    if (!all && nodeMarkers.has(tab.id)) return fitNode();
    // Hidden layers, such as large trigger zones, must not push the camera out.
    // Nor may characters that wait far away from the level, or nodes, whose size
    // depends on the view.
    const shown = root.children.filter((object) => object.visible),
      level = shown.filter(({ userData }) => {
        const row = studio.catalog.records.get(userData.id);
        return !row?.spawn && !row?.node;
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
        const group = new THREE.Group();
        const source =
          tab.surface === "Project" ? studio.modelFor(model) : model;
        const parts = source.joints?.length
          ? (pose === undefined
              ? modelViewer().bind(source)
              : await modelViewer().startPose(source, pose)
            ).map(({ part, points }) => ({ ...part, vertices: points }))
          : source.parts;
        if (closed) return;
        if (!tab.previewModel) {
          surfaceParts.set(model.id, model.parts);
        }
        const sides = tab.previewModel
          ? null
          : studio.catalog.levelFaces[model.id];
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
            image: part.image,
            texture: part.texture,
            width: part.original?.w,
            height: part.original?.h,
            wrap: part.wrap,
          });
          if (part.image) {
            if (!surfaces.has(part.image))
              surfaces.set(part.image, {
                uses: [],
                original: part.original,
                stamp: "Original",
              });
            surfaces
              .get(part.image)!
              .uses.push({ material: mesh.material, part });
          }
          group.add(mesh);
        }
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
    sync,
    refresh,
    zoom: controls.zoom,
    draw,
    close() {
      closed = true;
      controls.dispose();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
      sequenceMaps.forEach((maps) => maps.forEach((map) => map?.dispose()));
      cancelAnimationFrame(frame);
      resize.disconnect();
      handles.detach();
      scene.remove(handles.getHelper());
      handles.dispose();
      disposeSceneResources(scene);
      templates.forEach(disposeSceneResources);
      renderer.dispose();
    },
  };
}
