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
function motionHint(model: ModelRoutes, clipIndex: number) {
  return model.id === scytheCharacterId &&
    model.clips[clipIndex]?.endsWith("anim_" + padNumber(clipIndex, 4))
    ? poseHints[clipIndex] || ""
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
function motionFiltersForModel(model: ModelRoutes) {
  if (!motionFilters.has(model)) {
    const groups = new Map<string, number[]>();
    const aliases = model.clips.map((key, clipIndex) => {
      const pair = key.match(/pair_(\d+)/)?.[1];
      if (!pair) return [clipIndex];
      if (!groups.has(pair)) groups.set(pair, []);
      const group = groups.get(pair)!;
      group.push(clipIndex);
      return group;
    });
    motionFilters.set(model, {
      aliases,
      unique: false,
      category: "All",
      info: model.clips.map((key) => motionInfo(model.id, key)),
    });
  }
  return motionFilters.get(model)!;
}
function motionStatus(model: ModelRoutes, clipIndex: number) {
  const note = reviewState.labels.get(clipReviewKey(model, clipIndex));
  if (note?.name) return note.confirmed ? "Reviewed" : "Draft";
  return motionFiltersForModel(model).info[clipIndex]?.confidence || "";
}
function motionSearch(model: ModelRoutes, clipIndex: number) {
  const info = motionFiltersForModel(model).info[clipIndex];
  return [
    info?.name,
    info?.group,
    info?.detail,
    motionStatus(model, clipIndex),
  ].join(" ");
}

function displayMotion(model: ModelRoutes, clipIndex: number) {
  const name = clipName(model, clipIndex);
  return clipIndex >= 0 && motionStatus(model, clipIndex) === "Inferred"
    ? name + " (inferred)"
    : name;
}
function clipName(model: ModelRoutes, clipIndex: number) {
  return clipIndex < 0
    ? "Bind pose"
    : reviewState.labels.get(clipReviewKey(model, clipIndex))?.name ||
        motionFiltersForModel(model).info[clipIndex]?.name ||
        defaultClipName(model, clipIndex);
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
function matchingMotionIndices(
  model: ModelRoutes & { rec: { clips: string[] } },
) {
  const matches = motionQuery(reviewState.search);
  const { category, unique, aliases, info } = motionFiltersForModel(model);
  const seen = new Set<number[]>();
  return model.rec.clips
    .map((_, clipIndex) => clipIndex)
    .filter((clipIndex) => {
      const key = clipReviewKey(model, clipIndex);
      if (reviewState.onlyStars && !reviewState.fav.has(key)) return false;
      const status = motionStatus(model, clipIndex);
      if (
        category === "Named"
          ? !status
          : category !== "All" &&
            category !== status &&
            category !== info[clipIndex]?.detail &&
            category !== info[clipIndex]?.group
      )
        return false;
      const text = [
        motionSearch(model, clipIndex),
        defaultClipName(model, clipIndex),
        model.clips[clipIndex],
        model.clips[clipIndex].replaceAll("_", " "),
        motionHint(model, clipIndex),
        reviewSearchText(key),
      ]
        .join(" ")
        .toLowerCase();
      if (!matches(model.clips[clipIndex], text)) return false;
      if (unique && seen.has(aliases[clipIndex])) return false;
      seen.add(aliases[clipIndex]);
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
