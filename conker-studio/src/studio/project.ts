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
const same = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);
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
const plain = (x: unknown) =>
  x && Object.getPrototypeOf(x) === Object.prototype;
function checkKeys(value: object, allowed: string[]) {
  requireThat(
    plain(value) && Object.keys(value).every((k) => allowed.includes(k)),
    "Unexpected project fields. Original preserved.",
    "INVALID_INPUT",
  );
}
export const profile = (): Config => ({
  version: "1.0.0",
  target: "rtz",
  dependencies: [],
  inputs: [],
});
export function createProject(cat: Catalog, name: string): Project {
  requireThat(name?.trim() && name.length <= 100, "Enter a project name");
  return {
    format: 1,
    id: crypto.randomUUID(),
    name: name.trim(),
    source: cat.source,
    packs: [...cat.layers.defaultOrder],
    disabledPacks: [],
    revision: 0,
    reviews: {},
    edits: {},
    authors: {},
    configs: { Release: profile(), Playtest: profile() },
  };
}
export const copyProject = (p: Project) => ({
  ...structuredClone(p),
  id: crypto.randomUUID(),
  name: p.name.slice(0, 93) + " copy",
  revision: 0,
});
export function sceneFields(
  r: Pick<Asset, "kind" | "verified">,
): (keyof import("./types.ts").Transform)[] {
  if (r.kind === "draft") return ["position", "rotation"];
  if (!r.verified) return [];
  if (["placement", "scenery"].includes(r.kind))
    return ["position", "rotation", "scale"];
  if (r.kind === "trigger") return ["position", "dimensions"];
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
export function checkFields(r: Asset, value: object) {
  const allowed = sceneFields(r);
  requireThat(
    allowed.length && plain(value) && Object.keys(value).length,
    "Unsupported record",
    "UNSUPPORTED",
    r.id,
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
    for (const [i, n] of vector.entries()) {
      const problem = transformProblem(key as TransformField, n);
      requireThat(
        !problem,
        `${r.id} ${key} ${"XYZ"[i]} is out of range. ${problem}`,
        "OUT_OF_RANGE",
        key + "." + i,
      );
    }
  }
}
function checkPacks(packs: string[], disabled: string[] = []) {
  requireThat(
    [packs, disabled].every(
      (a) =>
        Array.isArray(a) &&
        a.length <= 32 &&
        new Set(a).size === a.length &&
        a.every((k) => typeof k === "string" && /^[a-f0-9]{64}$/.test(k)),
    ) && disabled.every((k) => packs.includes(k)),
    "Invalid pack order",
  );
}
function checkConfig(c: Config) {
  checkKeys(c, ["version", "target", "dependencies", "inputs"]);
  requireThat(
    c.dependencies?.every?.(
      (name) =>
        typeof name === "string" &&
        /^[A-Za-z0-9][\w -]{0,47}$/.test(name) &&
        !Object.hasOwn(Object.prototype, name),
    ),
    "Invalid dependency",
  );
  requireThat(
    c.inputs?.every?.(
      (id) => typeof id === "string" && /^[a-z0-9_.:-]+$/i.test(id),
    ),
    "Invalid input ID",
  );
  requireThat(
    plain(c) &&
      ["rtz", "nrm", "scene"].includes(c.target) &&
      typeof c.version === "string" &&
      c.version.length <= 40 &&
      [c.dependencies, c.inputs].every(
        (a) =>
          Array.isArray(a) &&
          a.every((k) => typeof k === "string" && k.length <= 256) &&
          new Set(a).size === a.length,
      ),
    "Invalid build settings",
  );
}
async function checkEdit(cat: Catalog, id: string, value: Edit | null) {
  if (isDraft(id)) return validateDraft(cat, id, value);
  const r = cat.get(id);
  if (value === null) return;
  if (r.kind === "model") return validateMesh(cat, r, value);
  if (hasAudio(r)) return checkAudio(cat.audioSource(id), value);
  if (r.kind === "texture") {
    checkKeys(value, [
      "hash",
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
    const bytes = unbase64(value.png),
      p = validateTexture(r, bytes, value.hash);
    requireThat(
      p.width === value.width &&
        p.height === value.height &&
        p.alpha === value.alpha &&
        (await digest(bytes)) === value.sha256,
      "Texture fingerprint mismatch",
      "INVALID_INPUT",
      id,
    );
  } else checkFields(r, value);
}
function checkReview(cat: Catalog, id: string, review: Review) {
  const r = cat.get(id);
  requireThat(
    ["model", "route"].includes(r.kind),
    "Choose a model or animation",
  );
  checkKeys(review, ["name", "tags", "description", "confirmed", "author"]);
  for (const [k, n] of [
    ["name", 90],
    ["tags", 170],
    ["description", 650],
  ] as const)
    requireThat(
      typeof review[k] === "string" && review[k].length <= n,
      "Invalid project review",
    );
  requireThat(
    ["User", "Agent"].includes(review.author) &&
      typeof review.confirmed === "boolean" &&
      [review.name, review.tags, review.description].some((x) => x.trim()) &&
      (!review.confirmed || review.name.trim()),
    "Invalid review fields",
  );
}
export async function validateProject(
  cat: Catalog,
  p: Project,
  signal?: AbortSignal,
) {
  requireThat(
    p?.format === 1,
    "Unsupported project version. Original preserved.",
    "UNSUPPORTED_VERSION",
  );
  checkKeys(p, [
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
    p.source === cat.source,
    "Open the matching ROM before applying changes",
    "SOURCE_MISMATCH",
  );
  requireThat(
    typeof p.id === "string" &&
      /^[0-9a-f-]{36}$/.test(p.id) &&
      typeof p.name === "string" &&
      p.name.trim() &&
      p.name.length <= 100 &&
      Number.isSafeInteger(p.revision) &&
      p.revision >= 0 &&
      p.revision < Number.MAX_SAFE_INTEGER &&
      plain(p.edits) &&
      plain(p.authors) &&
      plain(p.configs) &&
      Object.hasOwn(p.configs, "Release") &&
      Array.isArray(p.packs) &&
      p.packs.every((x) => /^[a-f0-9]{64}$/.test(x)),
    "Invalid project",
  );
  if ("reviews" in p) {
    requireThat(plain(p.reviews), "Invalid project reviews");
    for (const [id, review] of Object.entries(p.reviews))
      checkReview(cat, id, review);
  }
  checkPacks(p.packs, p.disabledPacks);
  for (const [key, c] of Object.entries(p.configs)) {
    requireThat(
      /^[A-Za-z0-9][\w -]{0,47}$/.test(key) &&
        !Object.hasOwn(Object.prototype, key),
      "Invalid profile name",
    );
    checkConfig(c);
  }
  requireThat(
    Object.entries(p.authors).every(
      ([id, author]) =>
        Object.hasOwn(p.edits, id) && ["User", "Agent"].includes(author),
    ),
    "Invalid edit author",
  );
  const targets = new Set<string>();
  for (const [id, value] of Object.entries(p.edits)) {
    signal?.throwIfAborted();
    requireThat(value !== null, "Empty override");
    await checkEdit(cat, id, value);
    if (value?.hash) {
      requireThat(
        !targets.has(value.hash),
        "Conflicting replacement hash",
        "CONFLICT",
        id,
      );
      targets.add(value.hash);
    }
  }
  validatePlacements(cat, p.edits);
  return p;
}
export class Session {
  cat: Catalog;
  current: Project;
  saved: Project;
  undo: HistoryEntry[];
  redo: HistoryEntry[];
  memo?: { saved: Project; current: Project; ids: string[] };
  constructor(cat: Catalog, project: Project, saved = project) {
    this.cat = cat;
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
          checkReview(this.cat, key, review);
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
      await checkEdit(this.cat, target, value);
      if (value === null) {
        delete edits[target];
        delete authors[target];
        for (const c of Object.values(configs))
          c.inputs = c.inputs.filter((t) => t !== target);
      } else {
        if (
          !isDraft(target) &&
          !edits[target] &&
          this.cat.get(target).kind === "texture" &&
          !configs.Release.inputs.includes(target)
        )
          configs.Release.inputs.push(target);
        edits[target] = structuredClone(value);
        authors[target] = author;
      }
    }
    validatePlacements(this.cat, edits);
    const keys = new Map<string, string>();
    for (const [target, value] of Object.entries(edits))
      if (value.hash) {
        requireThat(
          !keys.has(value.hash),
          "RT64 key also used by " + keys.get(value.hash),
          "CONFLICT",
          target,
        );
        keys.set(value.hash, target);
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
  commit(tx: Transaction) {
    this.assert(tx.before.id, tx.before.revision);
    this.undo.push(tx);
    if (this.undo.length > 64) this.undo.shift();
    this.redo = [];
    this.current = tx.after;
  }
  step(direction: "undo" | "redo", id: string, revision: number) {
    this.assert(id, revision);
    requireThat(
      ["undo", "redo"].includes(direction),
      "Invalid history direction",
    );
    const tx = this[direction].pop();
    requireThat(tx?.before && tx.after, "Nothing to " + direction);
    const back = direction === "undo";
    this[back ? "redo" : "undo"].push(tx);
    this.current = { ...(back ? tx.before : tx.after), revision: revision + 1 };
  }
}
