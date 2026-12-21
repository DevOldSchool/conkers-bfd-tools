import { pickupRadius, pickupVolume, collisionSurface } from "./collision.ts";
import type { StudioController } from "../controller/StudioController.ts";
import type { Tab, Asset, Part } from "../types.ts";
import { scrollTile, spin, loadSequences } from "./scenery-motion.ts";
import { sequenceFrame, deformation } from "./liquids.ts";
import { triggerOrientation, triggerSize } from "./volumes.ts";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { transformChanges } from "./scene-edit.tsx";
import { selection, locked } from "./placements.ts";
import * as T from "three";
import { sceneFields } from "../project.ts";
import { modelViewer } from "../desktopViewer.ts";
import {
  radians,
  createPartMesh,
  createSceneTexture,
  createSceneMarker,
  disposeSceneResources,
} from "./sceneGeometry.ts";
import { attachSceneCameraControls } from "./sceneCameraControls.ts";

export function createSceneRenderer(
  canvas: HTMLCanvasElement,
  c: StudioController,
  t: Tab,
  rows: Asset[],
  report: (s: string) => void,
  setSpeed: (v: number) => void,
) {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
  renderer.outputColorSpace = T.LinearSRGBColorSpace;
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(45, 1, 1, 120000);
  // The original viewer works in 8-bit display values. Preserve that color
  // pipeline and specify background/grid colors in the same output space.
  const display = (hex: number) =>
    new T.Color().setHex(hex, T.LinearSRGBColorSpace);
  renderer.setClearColor(display(0x222831));
  const grid = new T.GridHelper(100, 100, display(0x708297), display(0x445262));
  grid.material.transparent = true;
  grid.material.opacity = 0.48;
  grid.material.depthWrite = false;
  grid.renderOrder = -1;
  scene.add(grid);
  const root = new T.Group(),
    entries = new Map<string, T.Object3D>(),
    templates = new Map<string, T.Group>();
  const pickups = new Map<string, T.Mesh>();
  const collisionMeshes = new Map<string, T.Mesh>();
  const surfaceParts = new Map<string, Part[]>();
  const surfaceTemplates = new Map<string, T.Mesh>();
  scene.add(root);
  let closed = false,
    frame = 0,
    missing = 0;
  const motion: {
      obj: T.Object3D;
      spin?: boolean;
      apply: (tick: number) => void;
    }[] = [],
    sequenceMaps = new Map<string, (T.Texture | null)[]>();
  let elapsed = 0,
    last: number | null = null,
    timer = 0;
  function animate(now: number) {
    clearTimeout(timer);
    const visible = motion.some((m) => m.obj.visible && !(t.edit && m.spin));
    const playing = visible && !t.paused && !document.hidden;
    if (playing && last !== null) elapsed += Math.max(0, now - last);
    last = playing ? now : null;
    if (!visible) return;
    const tick = Math.floor((elapsed * 30) / 1000);
    for (const m of motion) if (m.obj.visible) m.apply(tick);
    for (const box of selected.children)
      if (box instanceof T.BoxHelper && box.object?.userData.baseRotation)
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
      uses: { material: T.MeshBasicMaterial; part: Part }[];
      original: Part["original"];
      stamp: string;
    }
  >();
  const cullable = new Set<T.MeshBasicMaterial>();
  // Every clone of a model uses the same material. Replace its texture once,
  // leaving unrelated buffers, draw order, camera and sibling instances intact.
  async function refresh() {
    if (closed) return;
    const updates = [];
    for (const [image, entry] of surfaces) {
      const v = t.surface === "Project" ? c.pictures.get(image) : null;
      const hd =
        t.surface && t.surface !== "Original"
          ? c.cat.data.hdFiles?.["hd/" + image]
          : null;
      const stamp = v?.sha256 || hd || "Original";
      if (entry.stamp === stamp) continue;
      entry.stamp = stamp;
      updates.push(
        (async () => {
          const picture =
            v ||
            (hd && (await modelViewer().texture("hd/" + image))) ||
            entry.original;
          if (closed || entry.stamp !== stamp) return;
          for (const { material, part } of entry.uses) {
            const prev = material.map;
            material.map = createSceneTexture(part, picture);
            if (!!prev !== !!material.map) material.needsUpdate = true;
            prev?.dispose();
          }
        })(),
      );
    }
    await Promise.all(updates);
    draw();
  }
  const selected = new T.Group();
  scene.add(selected);
  const handles = new TransformControls(cam, canvas);
  handles.setSize(0.72);
  scene.add(handles.getHelper());
  handles.addEventListener("change", draw);
  let before: StudioController["project"] | null;
  handles.addEventListener("mouseDown", () => {
    before = c.project;
  });
  handles.addEventListener("mouseUp", () => {
    const object = handles.object;
    if (
      !object ||
      !before ||
      !t.edit ||
      c.tab !== t ||
      object.userData.id !== t.id
    ) {
      sync();
      return;
    }
    const mode = handles.mode;
    const kind = c.row?.kind;
    const key =
      mode === "rotate"
        ? "rotation"
        : mode === "translate"
          ? "position"
          : kind === "trigger"
            ? "dimensions"
            : "scale";
    const next =
      mode === "translate"
        ? object.position.toArray().map(Math.round)
        : mode === "rotate"
          ? [object.rotation.x, object.rotation.y, object.rotation.z].map((n) =>
              Math.round(T.MathUtils.radToDeg(n)),
            )
          : object.scale
              .toArray()
              .map((n) =>
                key === "dimensions" ? Math.round(n) : +n.toFixed(4),
              );
    const changes = transformChanges(c, t, key, next);
    if (changes.length) {
      const expected = before;
      c.run(() => c.edit("Scenes · " + key, changes, expected))?.finally(sync);
    } else sync();
    before = null;
  });

  const controls = attachSceneCameraControls({
    canvas,
    controller: c,
    tab: t,
    camera: cam,
    handles,
    root,
    draw,
    setSpeed,
  });
  function draw() {
    if (closed || frame) return;
    frame = requestAnimationFrame((now) => {
      frame = 0;
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (!w || !h) return;
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
      if (
        canvas.width !== Math.floor(w * renderer.getPixelRatio()) ||
        canvas.height !== Math.floor(h * renderer.getPixelRatio())
      )
        renderer.setSize(w, h, false);
      animate(now);
      const pivot = new T.Vector3(...(t.center || [0, 0, 0])),
        distance = t.distance || 4600;
      controls.move(now, pivot);
      cam.position
        .setFromSphericalCoords(distance, Math.PI / 2 - t.tilt, t.angle)
        .add(pivot);
      cam.lookAt(pivot);
      grid.visible = t.grid !== false;
      const step =
        t.snap || Math.pow(10, Math.floor(Math.log10(distance / 10)));
      grid.scale.setScalar(step);
      grid.position.set(
        Math.round(pivot.x / step) * step,
        0,
        Math.round(pivot.z / step) * step,
      );
      renderer.render(scene, cam);
    });
  }
  function sync() {
    if (closed) return;
    const side = t.faces === "Solid" ? T.DoubleSide : T.FrontSide;
    for (const material of cullable) {
      if (material.side === side) continue;
      material.side = side;
      material.needsUpdate = true;
    }
    disposeSceneResources(selected);
    selected.clear();
    handles.detach();
    const ids = selection(t);

    for (const [id, obj] of entries) {
      if (id === "preview") {
        obj.visible = true;
        continue;
      }
      const source = c.cat.records.get(id);
      if (!source) {
        obj.visible = false;
        continue;
      }
      const r = { ...source, ...(t.original ? {} : c.edited[id]) };
      if (r.kind === "draft")
        obj.children.forEach((o, i) => {
          const member = r.members[i];
          o.position.fromArray(member.position);
          o.rotation.set(
            radians(member.rotation[0]),
            radians(member.rotation[1]),
            radians(member.rotation[2]),
            "YZX",
          );
          o.scale.fromArray(member.scale);
        });

      obj.visible =
        (r.kind === "preview" || !!t.layers[r.kind]) &&
        !(r.kind === "initial" && r.index === 3) &&
        !(t.original && r.kind === "draft") &&
        (r.drawEnabled !== false || !!t.layers.hidden || ids.includes(id));
      obj.position.fromArray(r.position);
      if (r.rotation)
        obj.rotation.set(
          radians(r.rotation[0]),
          radians(r.rotation[1]),
          radians(r.rotation[2]),
          "YZX",
        );
      if (r.spinRate) obj.userData.baseRotation = obj.rotation.clone();
      if (r.scale) obj.scale.fromArray(r.scale);
      const pickup = pickups.get(id);
      if (pickup) {
        pickup.position.copy(obj.position);
        pickup.visible = !!t.layers.collision;
      }
      let surface = collisionMeshes.get(id);
      if (t.layers.surfaces && r.collisionIncluded && !surface) {
        const parts = surfaceParts.get(r.model);
        if (parts) {
          const template =
            surfaceTemplates.get(r.model) ?? collisionSurface(parts);
          surfaceTemplates.set(r.model, template);
          surface = template.clone();
          surface.userData.id = id;
          collisionMeshes.set(id, surface);
          root.add(surface);
        }
      }
      if (surface) {
        surface.visible = !!t.layers.surfaces;
        surface.position.copy(obj.position);
        surface.rotation.copy(obj.rotation);
        surface.scale.copy(obj.scale);
      }
      if (r.kind === "trigger") {
        obj.scale.fromArray(triggerSize(r));
        obj.rotation.copy(triggerOrientation(r));
      }
      if (r.kind === "sphere") obj.scale.setScalar(r.radius);
      if (ids.includes(id) && obj.visible) {
        const box = new T.BoxHelper(obj, id === t.id ? 0xffa057 : 0x6ab9ff);
        box.material.depthTest = false;
        box.renderOrder = 3;
        selected.add(box);
        if (
          id === t.id &&
          ids.length === 1 &&
          t.edit &&
          !t.original &&
          !locked(t, id) &&
          !c.readOnly &&
          sceneFields(r).length
        ) {
          const mode = t.tool || "translate";
          if (
            (mode !== "rotate" || r.rotation) &&
            (mode !== "scale" || r.scale || r.dimensions)
          ) {
            handles.setMode(mode);
            handles.setSpace(t.axis || "world");
            handles.setTranslationSnap(t.snap || 1);
            handles.setRotationSnap(radians(t.snap || 1));
            handles.setScaleSnap(null);
            handles.attach(obj);
          }
        }
      }
    }
    draw();
  }
  function fit(all: boolean) {
    const obj = all ? root : entries.get(t.id) || root;
    const bounds = new T.Box3().setFromObject(obj);
    if (bounds.isEmpty()) return;
    t.center = bounds.getCenter(new T.Vector3()).toArray();
    t.distance = Math.max(120, bounds.getSize(new T.Vector3()).length() * 1.15);
    draw();
  }
  async function prepare() {
    const models = t.previewModel
      ? [t.previewModel]
      : [
          ...new Set(
            rows.flatMap((r) =>
              r.kind === "draft"
                ? r.members.map((m) => m.model)
                : r.model
                  ? [r.model]
                  : [],
            ),
          ),
        ];
    for (let i = 0; i < models.length && !closed; i += 5) {
      // Allocate in stable source order even when cache reads complete out of order.
      const batch = await Promise.all(
        models.slice(i, i + 5).map((key) =>
          c.cat.data.items[key]
            ? modelViewer()
                .mesh(key)
                .catch(() => null)
            : null,
        ),
      );
      if (closed) return;
      for (const m of batch) {
        if (!m) {
          missing++;
          continue;
        }
        const group = new T.Group();
        const source = t.surface === "Project" ? c.modelFor(m) : m;
        const parts = source.joints?.length
          ? modelViewer()
              .bind(source)
              .map(({ p, points }) => ({ ...p, vertices: points }))
          : source.parts;
        if (!t.previewModel) {
          surfaceParts.set(m.id, m.parts);
        }
        const sides = t.previewModel ? null : c.cat.levelFaces[m.id];
        for (const [index, p] of parts.entries()) {
          const alpha = t.previewModel ? null : c.cat.sceneAlpha[m.id]?.[index];
          // A zero-opacity helper must not intercept picking through it.
          if (alpha && !alpha.some(Boolean)) continue;
          const mesh = createPartMesh(p, alpha);
          // The RDP decal pass blends on top of coplanar terrain.
          // Bias only those draws, keeping normal occlusion and picking.
          if (sides && c.cat.levelDecals[m.id]?.[index]) {
            mesh.material.polygonOffset = true;
            // A constant bias alone still stipples on sloping cliffs in WebKit.
            mesh.material.polygonOffsetFactor = -1;
            mesh.material.polygonOffsetUnits = -2;
          }
          if (sides?.[index]) cullable.add(mesh.material);
          Object.assign(mesh.userData, {
            image: p.image,
            texture: p.texture,
            width: p.original?.w,
            height: p.original?.h,
            wrap: p.wrap,
          });
          if (p.image) {
            if (!surfaces.has(p.image))
              surfaces.set(p.image, {
                uses: [],
                original: p.original,
                stamp: "Original",
              });
            surfaces
              .get(p.image)!
              .uses.push({ material: mesh.material, part: p });
          }
          group.add(mesh);
        }
        templates.set(m.id, group);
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
    if (t.previewModel) {
      const preview = templates.get(t.previewModel)?.clone();
      if (preview) {
        preview.traverse((o) => {
          o.userData.id = "preview";
        });
        entries.set("preview", preview);
        root.add(preview);
      }
    }
    for (const r of rows) {
      if (!r.position) continue;
      const radius = pickupRadius(r);
      if (radius !== null) {
        const volume = pickupVolume(radius);
        volume.userData.id = r.id;
        pickups.set(r.id, volume);
        root.add(volume);
      }
      let obj;
      if (r.kind === "draft") {
        obj = new T.Group();
        for (const item of r.members)
          obj.add(templates.get(item.model)?.clone() || new T.Group());
      } else
        obj = r.model ? templates.get(r.model)?.clone() : createSceneMarker(r);
      if (!obj && radius !== null) {
        obj = new T.Group();
      }
      if (!obj) continue;
      const helper =
        r.drawEnabled === false
          ? new T.MeshBasicMaterial({
              color: display(0x76cbb9),
              wireframe: true,
              transparent: true,
              opacity: 0.65,
              depthWrite: false,
              side: T.DoubleSide,
            })
          : null;
      const rotate = !helper && spin(r, obj);
      if (rotate)
        motion.push({
          obj,
          spin: true,
          apply(tick) {
            if (!t.edit) rotate(tick);
          },
        });
      const firstImage = obj.children.find((child) => child.userData.image)
        ?.userData.image;
      obj.traverse((o) => {
        o.userData.id = r.id;
        if (!(o instanceof T.Mesh)) return;
        if (helper) o.material = helper;
        if (helper || r.kind !== "scenery") return;
        const maps = sequenceMaps.get(o.userData.sequenceKey);
        const original = o.material;
        const apply =
          scrollTile(r, o, firstImage) ||
          deformation(r, o, c.cat.pinned[r.model]);
        if (!maps && !apply) return;
        o.material = original.clone();
        motion.push({
          obj,
          apply(tick) {
            // Only the first frame has a model texture override. Use the
            // complete ROM sequence to avoid flashing between resolutions.
            // Respect an explicit project replacement as a static override.
            o.material.map =
              maps &&
              !(t.surface === "Project" && c.pictures.has(o.userData.image))
                ? maps[sequenceFrame(r.textureSequence, tick)]
                : original.map;
            apply?.(tick);
          },
        });
      });
      entries.set(r.id, obj);
      root.add(obj);
    }
    sync();
    if (!t.center) fit(true);
    report(
      t.previewModel
        ? missing
          ? "Model unavailable"
          : "Isolated bind pose · No placement created"
        : entries.size + " records · " + missing + " missing models",
    );
  }
  const resize = new ResizeObserver(draw);
  resize.observe(canvas);
  const ready = prepare().catch(c.fail);
  return {
    ready,
    fit,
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
