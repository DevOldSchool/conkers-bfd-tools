import { motionInfo } from "../../models/animationNames.ts";
import { defaultClipName } from "../catalog/modelLabels.ts";
import {
  clipReviewKey,
  reviewSearchText,
  reviewState,
} from "../reviews/reviewState.ts";
import { scytheCharacterId } from "../state/viewerState.ts";
import { padNumber } from "../ui/viewerControls.ts";
import type { ModelRoutes } from "../viewerTypes.ts";

// Visual hints describe a sampled pose. They never become a name or an export without review.

const poseHints = [
  "Raised hand",
  "Open palm",
  "Hand to chest",
  "Point forward",
  "Reach down",
  "Turn sideways",
  "Lean forward",
  "Palm up",
  "Hand on head",
  "Raise scythe",
  "Curl fingers",
  "Spread fingers",
  "Hand to chin",
  "Fold hands",
  "Lean and reach",
  "Swing scythe",
  "Lift fist",
  "Reach forward",
  "Look down",
  "Hand to brow",
  "Wave",
  "Touch chest",
  "Glance up",
  "Tilt head",
  "Look down",
  "Both arms out",
  "Lift hand",
  "Side gesture",
  "Hand down",
  "Present palm",
  "Hunch forward",
  "Point up",
  "Face away",
  "Scythe reversed",
  "Curl hand",
  "Side reach",
  "Open hand",
  "Hand to chest",
  "Raise chin",
  "Lift palm",
  "Point up",
  "Clasp hands",
  "Lift scythe",
  "Turn scythe",
  "Scythe overhead",
];
function motionHint(m: ModelRoutes, n: number) {
  return m.id === scytheCharacterId &&
    m.clips[n]?.endsWith("anim_" + padNumber(n, 4))
    ? poseHints[n] || ""
    : "";
}
const motionFilters = new WeakMap<
  ModelRoutes,
  {
    aliases: number[][];
    unique: boolean;
    category: string;
    info: ReturnType<typeof motionInfo>[];
  }
>();
function motionFiltersForModel(m: ModelRoutes) {
  if (!motionFilters.has(m)) {
    const groups = new Map<string, number[]>();
    const aliases = m.clips.map((key, n) => {
      const pair = key.match(/pair_(\d+)/)?.[1];
      if (!pair) return [n];
      if (!groups.has(pair)) groups.set(pair, []);
      const group = groups.get(pair)!;
      group.push(n);
      return group;
    });
    motionFilters.set(m, {
      aliases,
      unique: false,
      category: "All",
      info: m.clips.map((key) => motionInfo(m.id, key)),
    });
  }
  return motionFilters.get(m)!;
}
function motionStatus(m: ModelRoutes, n: number) {
  const note = reviewState.labels.get(clipReviewKey(m, n));
  if (note?.name) return note.confirmed ? "Reviewed" : "Draft";
  return motionFiltersForModel(m).info[n]?.confidence || "";
}
function motionSearch(m: ModelRoutes, n: number) {
  const info = motionFiltersForModel(m).info[n];
  return [info?.name, info?.group, info?.detail, motionStatus(m, n)].join(" ");
}

function displayMotion(m: ModelRoutes, n: number) {
  const name = clipName(m, n);
  return n >= 0 && motionStatus(m, n) === "Inferred"
    ? name + " (inferred)"
    : name;
}
function clipName(m: ModelRoutes, n: number) {
  return n < 0
    ? "Bind pose"
    : reviewState.labels.get(clipReviewKey(m, n))?.name ||
        motionFiltersForModel(m).info[n]?.name ||
        defaultClipName(m, n);
}

function motionQuery(input: string) {
  const ids: [string, number][] = [];
  const terms = input
    .toLowerCase()
    .replace(
      /\b(clip|pair)\s+(\d+)\b/g,
      (_: string, field: string, value: string) => {
        ids.push([field === "clip" ? "anim" : "pair", Number(value)]);
        return " ";
      },
    )
    .trim()
    .split(/\s+/);
  return (key: string, text: string) =>
    ids.every(([field, value]) => {
      const match =
        field === "anim" ? key.match(/anim_(\d+)/) : key.match(/pair_(\d+)/);
      return match && Number(match[1]) === value;
    }) && terms.every((term) => text.includes(term));
}
function matchingMotionIndices(m: ModelRoutes & { rec: { clips: string[] } }) {
  const matches = motionQuery(reviewState.search);
  const { category, unique, aliases, info } = motionFiltersForModel(m);
  const seen = new Set<number[]>();
  return m.rec.clips
    .map((_, n) => n)
    .filter((n) => {
      const key = clipReviewKey(m, n);
      if (reviewState.onlyStars && !reviewState.fav.has(key)) return false;
      const status = motionStatus(m, n);
      if (
        category === "Named"
          ? !status
          : category !== "All" &&
            category !== status &&
            category !== info[n]?.detail &&
            category !== info[n]?.group
      )
        return false;
      const text = [
        motionSearch(m, n),
        defaultClipName(m, n),
        m.clips[n],
        m.clips[n].replaceAll("_", " "),
        motionHint(m, n),
        reviewSearchText(key),
      ]
        .join(" ")
        .toLowerCase();
      if (!matches(m.clips[n], text)) return false;
      if (unique && seen.has(aliases[n])) return false;
      seen.add(aliases[n]);
      return true;
    });
}

export {
  displayMotion,
  motionStatus,
  motionFiltersForModel,
  motionQuery,
  motionSearch,
  motionHint,
  clipName,
  matchingMotionIndices,
};
