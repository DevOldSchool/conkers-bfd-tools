import type {
  Catalog,
  Project,
  Review,
  Asset,
  Config,
  Edit,
  Change,
  Transaction,
  HistoryEntry,
  CutsceneEdit,
  ScriptEdit,
} from "./types.ts";
import { validateMesh } from "./models/mesh.ts";
import { checkAudio, hasAudio } from "./audio/audio-edits.ts";
import {
  isDraft,
  validateDraft,
  validatePlacements,
} from "./scenes/placements.ts";
import { requireThat } from "./catalog.ts";
import { digest, unbase64, validateTexture } from "./pack/pack.ts";
import { checkCutsceneEdit } from "./scenes/cutsceneEdit.ts";
import { checkScriptEdit } from "./scripts/eventProgram.ts";
import { isScript } from "./scripts/scriptPatch.ts";
import { overrideKeys } from "./textures/textureKeys.ts";
const same = (left: unknown, right: unknown) =>
  left === right || JSON.stringify(left) === JSON.stringify(right);
// Project values are immutable across revisions. Skip unmodified blobs when
// computing dirty state or reporting the changes since the last save.
export function pendingChanges(saved: Project, current: Project) {
  if (saved === current) return [];
  const changed = [];
  if (
    !same(saved.packs, current.packs) ||
    !same(saved.disabledPacks, current.disabledPacks)
  )
    changed.push("packs");
  for (const [field, prefix] of [
    ["edits", ""],
    ["reviews", "review:"],
    ["configs", "config:"],
  ] as const) {
    const before = saved[field] || {},
      after = current[field] || {};
    if (before === after) continue;
    for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (!same(before[id], after[id])) changed.push(prefix + id);
    }
  }
  return changed;
}
const plain = (value: unknown) =>
  value && Object.getPrototypeOf(value) === Object.prototype;
function checkKeys(value: object, allowed: string[]) {
  requireThat(
    plain(value) && Object.keys(value).every((key) => allowed.includes(key)),
    "Unexpected project fields. Original preserved.",
    "INVALID_INPUT",
  );
}
/** Holds script edits by default. They cannot go in a texture pack. */
export const scriptProfile = "Scripts";
export const profile = (target = "rtz"): Config => ({
  version: "1.0.0",
  target,
  dependencies: [],
  inputs: [],
});
export function createProject(catalog: Catalog, name: string): Project {
  requireThat(name?.trim() && name.length <= 100, "Enter a project name");
  return {
    format: 1,
    id: crypto.randomUUID(),
    name: name.trim(),
    source: catalog.source,
    packs: [...catalog.layers.defaultOrder],
    disabledPacks: [],
    revision: 0,
    reviews: {},
    edits: {},
    authors: {},
    configs: { Release: profile(), Playtest: profile() },
  };
}
export const copyProject = (project: Project) => ({
  ...structuredClone(project),
  id: crypto.randomUUID(),
  name: project.name.slice(0, 93) + " copy",
  revision: 0,
});
export function sceneFields(
  row: Pick<Asset, "kind" | "verified">,
): (keyof import("./types.ts").Transform)[] {
  if (row.kind === "draft") return ["position", "rotation"];
  if (!row.verified) return [];
  if (["placement", "scenery"].includes(row.kind))
    return ["position", "rotation", "scale"];
  if (row.kind === "trigger") return ["position", "dimensions"];
  return [];
}
type TransformField = keyof import("./types.ts").Transform;
/** Says which numbers a transform field takes, or null if the value is fine. */
export function transformProblem(
  key: TransformField,
  value: number,
): string | null {
  if (key === "scale") {
    return Number.isFinite(value) && value > 0 && value <= 1000
      ? null
      : "Enter a number above 0, up to 1,000.";
  }

  const min = key === "dimensions" ? 1 : -32768;
  return Number.isInteger(value) && value >= min && value <= 32767
    ? null
    : `Enter a whole number from ${min.toLocaleString("en")} to 32,767.`;
}
export function checkFields(row: Asset, value: object) {
  const allowed = sceneFields(row);
  requireThat(
    allowed.length && plain(value) && Object.keys(value).length,
    "Unsupported record",
    "UNSUPPORTED",
    row.id,
  );
  for (const [key, vector] of Object.entries(value)) {
    requireThat(
      allowed.some((field) => field === key) &&
        Array.isArray(vector) &&
        vector.length === 3,
      "Unsupported field " + key,
      "INVALID_INPUT",
      key,
    );
    for (const [i, value] of vector.entries()) {
      const problem = transformProblem(key as TransformField, value);
      requireThat(
        !problem,
        `${row.id} ${key} ${"XYZ"[i]} is out of range. ${problem}`,
        "OUT_OF_RANGE",
        key + "." + i,
      );
    }
  }
}
function checkPacks(packs: string[], disabled: string[] = []) {
  requireThat(
    [packs, disabled].every(
      (hashes) =>
        Array.isArray(hashes) &&
        hashes.length <= 32 &&
        new Set(hashes).size === hashes.length &&
        hashes.every(
          (hash) => typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash),
        ),
    ) && disabled.every((hash) => packs.includes(hash)),
    "Invalid pack order",
  );
}
function checkConfig(config: Config) {
  checkKeys(config, ["version", "target", "dependencies", "inputs"]);
  requireThat(
    config.dependencies?.every?.(
      (name) =>
        typeof name === "string" &&
        /^[A-Za-z0-9][\w -]{0,47}$/.test(name) &&
        !Object.hasOwn(Object.prototype, name),
    ),
    "Invalid dependency",
  );
  requireThat(
    config.inputs?.every?.(
      (id) => typeof id === "string" && /^[a-z0-9_.:-]+$/i.test(id),
    ),
    "Invalid input ID",
  );
  requireThat(
    plain(config) &&
      ["rtz", "nrm", "scene"].includes(config.target) &&
      typeof config.version === "string" &&
      config.version.length <= 40 &&
      [config.dependencies, config.inputs].every(
        (ids) =>
          Array.isArray(ids) &&
          ids.every((id) => typeof id === "string" && id.length <= 256) &&
          new Set(ids).size === ids.length,
      ),
    "Invalid build settings",
  );
}
async function checkEdit(catalog: Catalog, id: string, value: Edit | null) {
  if (isDraft(id)) return validateDraft(catalog, id, value);
  const row = catalog.get(id);
  if (value === null) return;
  if (row.kind === "model") return validateMesh(catalog, row, value);
  if (hasAudio(row)) return checkAudio(catalog.audioSource(id), value);
  if (row.kind === "program") {
    requireThat(plain(value), "Invalid script edit", "INVALID_INPUT", id);
    return checkScriptEdit(id, await catalog.program(id), value as ScriptEdit);
  }
  if (row.kind === "script")
    return checkCutsceneEdit(
      id,
      await catalog.cutscene(id),
      value as CutsceneEdit,
    );
  if (row.kind === "texture") {
    checkKeys(value, [
      "hash",
      "otherHashes",
      "orientation",
      "width",
      "height",
      "alpha",
      "sha256",
      "png",
    ]);
    requireThat(
      ["preview", "pack"].includes(value.orientation ?? ""),
      "Invalid image orientation",
    );
    requireThat(
      plain(value) &&
        typeof value.png === "string" &&
        value.png.length <= 33554432,
      "Missing or oversized PNG",
    );
    if ("otherHashes" in value)
      requireThat(
        Array.isArray(value.otherHashes) &&
          value.otherHashes.length > 0 &&
          value.otherHashes.every((hash) => typeof hash === "string"),
        "Invalid RT64 keys",
      );
    const bytes = unbase64(value.png),
      image = validateTexture(row, bytes, overrideKeys(value));
    requireThat(
      image.width === value.width &&
        image.height === value.height &&
        image.alpha === value.alpha &&
        (await digest(bytes)) === value.sha256,
      "Texture fingerprint mismatch",
      "INVALID_INPUT",
      id,
    );
  } else checkFields(row, value);
}
function checkReview(catalog: Catalog, id: string, review: Review) {
  const row = catalog.get(id);
  requireThat(
    ["model", "route"].includes(row.kind),
    "Choose a model or animation",
  );
  checkKeys(review, ["name", "tags", "description", "confirmed", "author"]);
  for (const [field, limit] of [
    ["name", 90],
    ["tags", 170],
    ["description", 650],
  ] as const)
    requireThat(
      typeof review[field] === "string" && review[field].length <= limit,
      "Invalid project review",
    );
  requireThat(
    ["User", "Agent"].includes(review.author) &&
      typeof review.confirmed === "boolean" &&
      [review.name, review.tags, review.description].some((text) =>
        text.trim(),
      ) &&
      (!review.confirmed || review.name.trim()),
    "Invalid review fields",
  );
}
export async function validateProject(
  catalog: Catalog,
  project: Project,
  signal?: AbortSignal,
) {
  requireThat(
    project?.format === 1,
    "Unsupported project version. Original preserved.",
    "UNSUPPORTED_VERSION",
  );
  checkKeys(project, [
    "format",
    "id",
    "name",
    "source",
    "packs",
    "disabledPacks",
    "revision",
    "reviews",
    "edits",
    "authors",
    "configs",
  ]);
  requireThat(
    project.source === catalog.source,
    "Open the matching ROM before applying changes",
    "SOURCE_MISMATCH",
  );
  requireThat(
    typeof project.id === "string" &&
      /^[0-9a-f-]{36}$/.test(project.id) &&
      typeof project.name === "string" &&
      project.name.trim() &&
      project.name.length <= 100 &&
      Number.isSafeInteger(project.revision) &&
      project.revision >= 0 &&
      project.revision < Number.MAX_SAFE_INTEGER &&
      plain(project.edits) &&
      plain(project.authors) &&
      plain(project.configs) &&
      Object.hasOwn(project.configs, "Release") &&
      Array.isArray(project.packs) &&
      project.packs.every((hash) => /^[a-f0-9]{64}$/.test(hash)),
    "Invalid project",
  );
  if ("reviews" in project) {
    requireThat(plain(project.reviews), "Invalid project reviews");
    for (const [id, review] of Object.entries(project.reviews))
      checkReview(catalog, id, review);
  }
  checkPacks(project.packs, project.disabledPacks);
  for (const [key, config] of Object.entries(project.configs)) {
    requireThat(
      /^[A-Za-z0-9][\w -]{0,47}$/.test(key) &&
        !Object.hasOwn(Object.prototype, key),
      "Invalid profile name",
    );
    checkConfig(config);
  }
  requireThat(
    Object.entries(project.authors).every(
      ([id, author]) =>
        Object.hasOwn(project.edits, id) && ["User", "Agent"].includes(author),
    ),
    "Invalid edit author",
  );
  const targets = new Set<string>();
  for (const [id, value] of Object.entries(project.edits)) {
    signal?.throwIfAborted();
    requireThat(value !== null, "Empty override");
    await checkEdit(catalog, id, value);
    if (!value?.hash) continue;
    for (const hash of overrideKeys(value)) {
      requireThat(
        !targets.has(hash),
        "Conflicting replacement hash",
        "CONFLICT",
        id,
      );
      targets.add(hash);
    }
  }
  validatePlacements(catalog, project.edits);
  return project;
}
export class Session {
  catalog: Catalog;
  current: Project;
  saved: Project;
  undo: HistoryEntry[];
  redo: HistoryEntry[];
  memo?: { saved: Project; current: Project; ids: string[] };
  constructor(catalog: Catalog, project: Project, saved = project) {
    this.catalog = catalog;
    this.current = project;
    this.saved = saved;
    this.undo = [];
    this.redo = [];
  }
  get pending() {
    if (this.memo?.saved !== this.saved || this.memo?.current !== this.current)
      this.memo = {
        saved: this.saved,
        current: this.current,
        ids: pendingChanges(this.saved, this.current),
      };
    return this.memo.ids;
  }
  get dirty() {
    return this.pending.length !== 0;
  }
  assert(id: string, revision: number) {
    if (id !== this.current.id || revision !== this.current.revision) {
      throw Object.assign(
        Error(
          "Project changed. Refresh revision " +
            this.current.revision +
            " and review again.",
        ),
        { code: "STALE", revision: this.current.revision },
      );
    }
  }
  async preview(
    id: string,
    revision: number,
    changes: Change[],
    label: string,
    author = "User",
  ): Promise<Transaction> {
    this.assert(id, revision);
    requireThat(["User", "Agent"].includes(author), "Invalid edit author");
    requireThat(
      Array.isArray(changes) && changes.length && changes.length <= 512,
      "Choose 1–512 changes",
    );
    const before = this.current,
      reviews = { ...before.reviews },
      edits = { ...before.edits },
      authors = { ...before.authors },
      configs = structuredClone(before.configs);
    let { packs, disabledPacks } = before;
    const seen = new Set<string>();
    for (const change of changes) {
      const { target } = change;
      const value = change.value as Edit | null;
      requireThat(
        !seen.has(target),
        "Two changes target " + target,
        "CONFLICT",
        target,
      );
      seen.add(target);
      if (target.startsWith("review:")) {
        const key = target.slice(7);
        if (value === null) {
          requireThat(Object.hasOwn(reviews, key), "Unknown project review");
          delete reviews[key];
        } else {
          const review = {
            ...(change.value as Omit<Review, "author">),
            author,
          };
          checkReview(this.catalog, key, review);
          reviews[key] = review;
        }
        continue;
      }
      if (target === "packs") {
        const value = change.value as { order: string[]; disabled?: string[] };
        checkKeys(value, ["order", "disabled"]);
        checkPacks(value.order, value.disabled);
        packs = value.order.slice();
        disabledPacks = (value.disabled || []).slice();
        continue;
      }
      if (target.startsWith("config:")) {
        const value = change.value as Config;
        const name = target.slice(7);
        requireThat(
          /^[A-Za-z0-9][\w -]{0,47}$/.test(name) &&
            !Object.hasOwn(Object.prototype, name),
          "Invalid profile name",
        );
        checkConfig(value);
        configs[name] = structuredClone(value);
        continue;
      }
      await checkEdit(this.catalog, target, value);
      if (value === null) {
        delete edits[target];
        delete authors[target];
        for (const config of Object.values(configs))
          config.inputs = config.inputs.filter((input) => input !== target);
      } else {
        if (!isDraft(target) && !edits[target]) {
          const row = this.catalog.get(target);
          if (isScript(row)) configs[scriptProfile] ??= profile("nrm");
          const config =
            row.kind === "texture"
              ? configs.Release
              : isScript(row) && configs[scriptProfile].target === "nrm"
                ? configs[scriptProfile]
                : null;
          if (config && !config.inputs.includes(target))
            config.inputs.push(target);
        }
        edits[target] = structuredClone(value);
        authors[target] = author;
      }
    }
    validatePlacements(this.catalog, edits);
    const keys = new Map<string, string>();
    for (const [target, value] of Object.entries(edits)) {
      if (!value.hash) continue;
      for (const hash of overrideKeys(value)) {
        requireThat(
          !keys.has(hash),
          "RT64 key also used by " + keys.get(hash),
          "CONFLICT",
          target,
        );
        keys.set(hash, target);
      }
    }
    this.assert(id, revision);
    return {
      before,
      after: {
        ...before,
        packs,
        disabledPacks,
        revision: revision + 1,
        reviews,
        edits,
        authors,
        configs,
      },
      label,
      targets: [...seen],
      author,
    };
  }
  commit(transaction: Transaction) {
    this.assert(transaction.before.id, transaction.before.revision);
    this.undo.push(transaction);
    if (this.undo.length > 64) this.undo.shift();
    this.redo = [];
    this.current = transaction.after;
  }
  step(direction: "undo" | "redo", id: string, revision: number) {
    this.assert(id, revision);
    requireThat(
      ["undo", "redo"].includes(direction),
      "Invalid history direction",
    );
    const entry = this[direction].pop();
    requireThat(entry?.before && entry.after, "Nothing to " + direction);
    const back = direction === "undo";
    this[back ? "redo" : "undo"].push(entry);
    this.current = {
      ...(back ? entry.before : entry.after),
      revision: revision + 1,
    };
  }
}
