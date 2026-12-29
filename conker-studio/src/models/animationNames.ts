import catalog from "./animationCatalog.json" with { type: "json" };

// An animation is identified by its target model and its entire source key.
// Different logical routes into one motion can use completely different props.
type Assignment = {
  models: Set<string>;
  group: string;
  name: string;
  level: "Observed" | "Specific" | "Role";
  evidence: string;
  archive: number;
};
type Row = [
  targets: number,
  archive: number,
  pair: number,
  logical: number,
  group: string,
  name: string,
  level: Assignment["level"],
  evidence: string,
];
const pad = (value: number) => String(value).padStart(4, "0");
const modelID = (value: number) => "01-" + pad(value) + "-00";
const groups = catalog.groups.map((ids) => new Set(ids.map(modelID)));
const byClip = new Map<string, Assignment[]>();
for (const [
  targets,
  archive,
  pair,
  logical,
  group,
  name,
  level,
  evidence,
] of catalog.labels as Row[]) {
  const key = `bank02_entry_${pad(archive)}_pair_${pad(pair)}_anim_${pad(logical)}`;
  const rows = byClip.get(key) ?? [];
  rows.push({ models: groups[targets], group, name, level, evidence, archive });
  byClip.set(key, rows);
}

/**
 * The clip for an animation, by its pair in the archive and its number. Several
 * numbers can play one pair, and the reader does not name a clip for each.
 */
export function animationClip(keys: string[], pair: number, number: number) {
  const pad = (value: number) => String(value).padStart(4, "0");
  const clips = keys.filter((key) => key.includes(`_pair_${pad(pair)}_`));
  const exact = clips.find((key) => key.endsWith("_anim_" + pad(number)));
  return { key: exact ?? clips[0], exact: !!exact };
}

export function motionInfo(model: string, key: string) {
  const row = byClip.get(key)?.find((candidate) => candidate.models.has(model));
  if (!row) return;
  const { group, name, level, evidence, archive } = row;
  const confirmed = model === modelID(0) && level === "Observed";
  const shared = model !== modelID(archive);
  return {
    group,
    name,
    confidence: confirmed ? "Confirmed" : "Inferred",
    detail: level === "Role" ? "Role only" : "Specific",
    evidence: shared
      ? evidence + ". Gameplay use on this model is unverified."
      : evidence,
  };
}
