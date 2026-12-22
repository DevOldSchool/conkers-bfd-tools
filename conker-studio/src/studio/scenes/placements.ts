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
const round = (vector: number[]) => vector.map((value) => Math.round(value));
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export const placementKey = (scene: number) =>
  "draft:" + scene + ":" + crypto.randomUUID();
export const isDraft = (id: unknown) =>
  typeof id === "string" && id.startsWith("draft:");
export function transformMember(group: Pose, item: Member) {
  const rotation = quaternion(group.rotation);
  const point = new Vector3(...item.position)
    .applyQuaternion(rotation)
    .add(new Vector3(...group.position));
  const euler = new Euler().setFromQuaternion(
    rotation.multiply(quaternion(item.rotation)),
    "YZX",
  );
  return {
    ...item,
    position: round(point.toArray()),
    rotation: round([euler.x, euler.y, euler.z].map(MathUtils.radToDeg)),
  };
}
export function draftRecord(id: string, draft: Draft) {
  return {
    kind: "draft",
    id,
    space: 3,
    label: "Draft group · " + draft.members.length + " · " + id.slice(-6),
    ...draft,
    world: draft.members.map((member) => transformMember(draft, member)),
  };
}
const validVec = (vector: number[], test: (value: number) => boolean) =>
  Array.isArray(vector) && vector.length === 3 && vector.every(test);
export function validateDraft(
  catalog: Catalog,
  id: string,
  value: import("../types.ts").Edit | null,
) {
  const parts = id.split(":");
  requireThat(
    parts.length === 3 &&
      parts[0] === "draft" &&
      uuid.test(parts[2]) &&
      catalog.records.has("scene:" + parts[1]),
    "Invalid placement ID",
  );
  if (value === null) return;
  requireThat(
    Object.keys(value).every((key) =>
      ["scene", "members", "position", "rotation"].includes(key),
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
  function pose(value: Pose) {
    for (const key of ["position", "rotation"] as const)
      requireThat(
        validVec(
          value[key],
          (component) =>
            Number.isInteger(component) &&
            component >= -32768 &&
            component <= 32767,
        ),
        "Position or rotation exceeds signed 16-bit range",
        "OUT_OF_RANGE",
        key,
      );
  }
  pose(value);
  for (const item of value.members) {
    requireThat(
      Object.keys(item).every((key) =>
        ["id", "model", "position", "rotation", "scale"].includes(key),
      ) &&
        uuid.test(item.id) &&
        !ids.has(item.id),
      "Missing or duplicate member ID",
      "CONFLICT",
    );
    ids.add(item.id);
    const row = catalog.get("model:" + item.model);
    requireThat(
      typeof item.model === "string" &&
        row.kind === "model" &&
        (/^03-/.test(item.model) ||
          item.model.startsWith(
            "04-" + String(value.scene).padStart(4, "0") + "-",
          )),
      "Use a prop from bank 03 or this scene’s scenery",
      "UNSUPPORTED",
    );
    requireThat(
      validVec(
        item.scale,
        (component) =>
          Number.isFinite(component) && component > 0 && component <= 1000,
      ),
      "Invalid member scale",
      "OUT_OF_RANGE",
      "scale",
    );
    pose(item);
    pose(transformMember(value, item));
  }
}
export function draftFromRows(
  catalog: Catalog,
  edits: Project["edits"],
  scene: number,
  records: (Pick<Asset, "kind"> & Partial<Asset>)[],
  point: number[],
) {
  const rows = records.map((record) => ({
    ...record,
    ...(record.id ? edits[record.id] : undefined),
  }));
  requireThat(
    rows.length &&
      rows.every(
        (record) =>
          record.kind === "model" ||
          (record.scene === scene &&
            ["placement", "scenery", "initial", "draft"].includes(record.kind)),
      ),
    "Select compatible models, scenery or placements",
    "UNSUPPORTED",
  );
  const targets = rows.flatMap<
    Partial<Member> & { kind?: string; key?: string }
  >((record) =>
    record.kind === "draft"
      ? record.members!.map((member) => transformMember(record as Pose, member))
      : [{ ...record, model: record.model }],
  );
  const anchor = targets[0]?.position || identity();
  const draft = {
    scene,
    position: round(point),
    rotation: identity(),
    members: targets.map((target) => ({
      id: crypto.randomUUID(),
      model: target.kind === "model" ? target.key! : target.model!,
      position: round(
        (target.position || anchor).map(
          (coordinate, axis) => coordinate - anchor[axis],
        ),
      ),
      rotation: target.rotation?.slice() || identity(),
      scale: target.scale?.slice() || [1, 1, 1],
    })),
  };
  const key = placementKey(scene);
  validateDraft(catalog, key, draft);
  return { target: key, value: draft };
}
export function validatePlacements(catalog: Catalog, edits: Project["edits"]) {
  const ids = new Set<string>(),
    capacity = new Map<number, number>();
  for (const [id, edit] of Object.entries(edits))
    if (isDraft(id)) {
      requireThat(edit.members, "Missing draft members");
      validateDraft(catalog, id, edit);
      for (const member of edit.members) {
        requireThat(!ids.has(member.id), "Duplicate member ID", "CONFLICT");
        ids.add(member.id);
      }
      const count =
        (capacity.get(edit.scene) ??
          catalog
            .refs("scene:" + edit.scene)
            .outgoing.filter((edge) => edge.to.startsWith("placement:"))
            .length) + edit.members.length;
      requireThat(
        count <= 4096,
        "Scene reference range exhausted",
        "OUT_OF_RANGE",
      );
      capacity.set(edit.scene, count);
    }
}
export function selection(tab: Tab) {
  return [...new Set([tab.id, ...(tab.selection || [])])];
}
export function locked(tab: Tab, id: string) {
  return tab.locks?.includes(id);
}
export function toggleSelection(
  studio: import("../controller/StudioController.ts").StudioController,
  id: string,
  multi: boolean,
) {
  const tab = studio.tab;
  if (!multi) {
    tab.selection = [];
    return studio.go(id);
  }
  if (id === tab.id) return;
  const set = new Set(tab.selection || []);
  if (set.has(id)) set.delete(id);
  else set.add(id);
  studio.set({ selection: [...set] });
}
export function previewPlacement(
  studio: import("../controller/StudioController.ts").StudioController,
  records: Asset[],
  offset = false,
) {
  const tab = studio.tab,
    grid = tab.snap || 1;
  requireThat(
    studio.space === 3 && tab.edit && !studio.readOnly && !locked(tab, tab.id),
    "Enter Edit and unlock the target first",
    "DENIED",
  );
  const origin =
    offset && records[0]?.position
      ? studio.edited[records[0].id]?.position || records[0].position
      : tab.center || identity();
  const point = origin.map(
    (coordinate, axis) =>
      Math.round(coordinate / grid) * grid + (offset && axis === 0 ? grid : 0),
  );
  const draft = draftFromRows(
    studio.catalog,
    studio.edited,
    studio.row!.scene,
    records,
    point,
  );
  studio.place = { ...draft, expected: studio.project, tab };
  studio.open("placement");
}
