import type {
  Asset,
  Member,
  Pose,
  Project,
  Draft,
  Tab,
  Catalog,
} from "../types.ts";
import { Euler, Quaternion, Vector3, MathUtils } from "three";
import { requireThat } from "../catalog.ts";

// Draft placements are editor objects. They reference verified source models,
// never allocate native indices or fabricate a game-side parent or callback.
const identity = () => [0, 0, 0];
const quaternion = (angles: number[]) =>
  new Quaternion().setFromEuler(
    new Euler(
      ...(angles.map(MathUtils.degToRad) as [number, number, number]),
      "YZX",
    ),
  );
const round = (v: number[]) => v.map((n) => Math.round(n));
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export const placementKey = (scene: number) =>
  "draft:" + scene + ":" + crypto.randomUUID();
export const isDraft = (id: unknown) =>
  typeof id === "string" && id.startsWith("draft:");
export function transformMember(group: Pose, item: Member) {
  const q = quaternion(group.rotation);
  const point = new Vector3(...item.position)
    .applyQuaternion(q)
    .add(new Vector3(...group.position));
  const rot = new Euler().setFromQuaternion(
    q.multiply(quaternion(item.rotation)),
    "YZX",
  );
  return {
    ...item,
    position: round(point.toArray()),
    rotation: round([rot.x, rot.y, rot.z].map(MathUtils.radToDeg)),
  };
}
export function draftRecord(id: string, draft: Draft) {
  return {
    kind: "draft",
    id,
    space: 3,
    label: "Draft group · " + draft.members.length + " · " + id.slice(-6),
    ...draft,
    world: draft.members.map((m) => transformMember(draft, m)),
  };
}
const validVec = (v: number[], test: (n: number) => boolean) =>
  Array.isArray(v) && v.length === 3 && v.every(test);
export function validateDraft(
  cat: Catalog,
  id: string,
  value: import("../types.ts").Edit | null,
) {
  const parts = id.split(":");
  requireThat(
    parts.length === 3 &&
      parts[0] === "draft" &&
      uuid.test(parts[2]) &&
      cat.records.has("scene:" + parts[1]),
    "Invalid placement ID",
  );
  if (value === null) return;
  requireThat(
    Object.keys(value).every((k) =>
      ["scene", "members", "position", "rotation"].includes(k),
    ) &&
      Number.isInteger(value.scene) &&
      String(value.scene) === parts[1],
    "Wrong scene or unsupported group field",
  );
  requireThat(
    value.members &&
      Array.isArray(value.members) &&
      value.members.length > 0 &&
      value.members.length <= 8,
    "Groups support one to eight members",
    "OUT_OF_RANGE",
    "members",
  );
  const ids = new Set<string>();
  function pose(v: Pose) {
    for (const key of ["position", "rotation"] as const)
      requireThat(
        validVec(
          v[key],
          (n) => Number.isInteger(n) && n >= -32768 && n <= 32767,
        ),
        "Position or rotation exceeds signed 16-bit range",
        "OUT_OF_RANGE",
        key,
      );
  }
  pose(value);
  for (const item of value.members) {
    requireThat(
      Object.keys(item).every((k) =>
        ["id", "model", "position", "rotation", "scale"].includes(k),
      ) &&
        uuid.test(item.id) &&
        !ids.has(item.id),
      "Missing or duplicate member ID",
      "CONFLICT",
    );
    ids.add(item.id);
    const r = cat.get("model:" + item.model);
    requireThat(
      typeof item.model === "string" &&
        r.kind === "model" &&
        (/^03-/.test(item.model) ||
          item.model.startsWith(
            "04-" + String(value.scene).padStart(4, "0") + "-",
          )),
      "Use a prop from bank 03 or this scene’s scenery",
      "UNSUPPORTED",
    );
    requireThat(
      validVec(item.scale, (n) => Number.isFinite(n) && n > 0 && n <= 1000),
      "Invalid member scale",
      "OUT_OF_RANGE",
      "scale",
    );
    pose(item);
    pose(transformMember(value, item));
  }
}
export function draftFromRows(
  cat: Catalog,
  edits: Project["edits"],
  scene: number,
  records: (Pick<Asset, "kind"> & Partial<Asset>)[],
  point: number[],
) {
  const rows = records.map((r) => ({
    ...r,
    ...(r.id ? edits[r.id] : undefined),
  }));
  requireThat(
    rows.length &&
      rows.every(
        (r) =>
          r.kind === "model" ||
          (r.scene === scene &&
            ["placement", "scenery", "initial", "draft"].includes(r.kind)),
      ),
    "Select compatible models, scenery or placements",
    "UNSUPPORTED",
  );
  const targets = rows.flatMap<
    Partial<Member> & { kind?: string; key?: string }
  >((r) =>
    r.kind === "draft"
      ? r.members!.map((m) => transformMember(r as Pose, m))
      : [{ ...r, model: r.model }],
  );
  const anchor = targets[0]?.position || identity();
  const draft = {
    scene,
    position: round(point),
    rotation: identity(),
    members: targets.map((r) => ({
      id: crypto.randomUUID(),
      model: r.kind === "model" ? r.key! : r.model!,
      position: round((r.position || anchor).map((n, i) => n - anchor[i])),
      rotation: r.rotation?.slice() || identity(),
      scale: r.scale?.slice() || [1, 1, 1],
    })),
  };
  const key = placementKey(scene);
  validateDraft(cat, key, draft);
  return { target: key, value: draft };
}
export function validatePlacements(cat: Catalog, edits: Project["edits"]) {
  const ids = new Set<string>(),
    capacity = new Map<number, number>();
  for (const [id, v] of Object.entries(edits))
    if (isDraft(id)) {
      requireThat(v.members, "Missing draft members");
      validateDraft(cat, id, v);
      for (const m of v.members) {
        requireThat(!ids.has(m.id), "Duplicate member ID", "CONFLICT");
        ids.add(m.id);
      }
      const n =
        (capacity.get(v.scene) ??
          cat
            .refs("scene:" + v.scene)
            .outgoing.filter((e) => e.to.startsWith("placement:")).length) +
        v.members.length;
      requireThat(n <= 4096, "Scene reference range exhausted", "OUT_OF_RANGE");
      capacity.set(v.scene, n);
    }
}
export function selection(t: Tab) {
  return [...new Set([t.id, ...(t.selection || [])])];
}
export function locked(t: Tab, id: string) {
  return t.locks?.includes(id);
}
export function toggleSelection(
  c: import("../controller/StudioController.ts").StudioController,
  id: string,
  multi: boolean,
) {
  const t = c.tab;
  if (!multi) {
    t.selection = [];
    return c.go(id);
  }
  if (id === t.id) return;
  const set = new Set(t.selection || []);
  if (set.has(id)) set.delete(id);
  else set.add(id);
  c.set({ selection: [...set] });
}
export function previewPlacement(
  c: import("../controller/StudioController.ts").StudioController,
  records: Asset[],
  offset = false,
) {
  const t = c.tab,
    grid = t.snap || 1;
  requireThat(
    c.space === 3 && t.edit && !c.readOnly && !locked(t, t.id),
    "Enter Edit and unlock the target first",
    "DENIED",
  );
  const origin =
    offset && records[0]?.position
      ? c.edited[records[0].id]?.position || records[0].position
      : t.center || identity();
  const point = origin.map(
    (n, i) => Math.round(n / grid) * grid + (offset && i === 0 ? grid : 0),
  );
  const tx = draftFromRows(c.cat, c.edited, c.row!.scene, records, point);
  c.place = { ...tx, expected: c.project, tab: t };
  c.open("placement");
}
