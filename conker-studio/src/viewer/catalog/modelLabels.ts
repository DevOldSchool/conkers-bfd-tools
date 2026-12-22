import { reviewState } from "../reviews/reviewState.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import { scytheCharacterId, scythePropId } from "../state/viewerState.ts";
import { padNumber } from "../ui/viewerControls.ts";
import type { MeshPart, ModelRoutes, ViewerModel } from "../viewerTypes.ts";

const modelName = (id: string) => {
  const name = reviewState.labels.get(id)?.name || modelCatalog.items[id]?.name;
  return name && name !== "Unnamed" ? name : id;
};
const modelTitle = (id: string) => modelName(id).split(" — ")[0];
const modelVariant = (id: string) =>
  modelName(id).split(" — ").slice(1).join(" ");
const formattedModelId = (id: string) =>
  `${id.slice(0, 2)} / ${id.slice(3, 7)} / ${id.slice(-2)}`;
const modelLabel = (id: string) => {
  const name = modelName(id);
  return name === id ? id : name + " · " + id;
};
const modelTooltip = (id: string) =>
  [modelLabel(id), !reviewState.labels.get(id)?.name && modelNameSource(id)]
    .filter(Boolean)
    .join(" · ");
const modelIdMarkup = (id: string) =>
  `Bank ${id.slice(0, 2)} &nbsp; Entry ${id.slice(3, 7)} &nbsp; Segment ${id.slice(-2)}`;
function modelIdCaption(id: string) {
  if (modelName(id) === id) return "";
  return `<span class="numeric">${modelIdMarkup(id)}</span>`;
}

function modelNameSource(id: string) {
  const { galleryId: source, visualId } = modelCatalog.items[id] || {};
  if (visualId)
    return visualId === id
      ? "Visual description from multiple views of this model."
      : "Visual and geometry match to " + formattedModelId(visualId) + ".";
  if (!source) return "";
  return source === id
    ? "Suggested name from the decomp inspection gallery."
    : "Suggested name from a matching gallery export · " +
        formattedModelId(source);
}

function modelPartName(model: ViewerModel, part: MeshPart) {
  if (model.id === scytheCharacterId || model.id === scythePropId) {
    const hint: Record<number, string> = {
      1693: "Scythe blade",
      1701: "Scythe handle",
      1483: "Scythe binding",
      1702: "Robe",
      1703: "Robe",
      1694: "Skull",
      1695: "Skull",
      1697: "Fingers",
      1698: "Hand",
    };
    if (hint[part.texture]) return hint[part.texture];
  }
  return "Part " + padNumber(part.index + 1);
}

function defaultClipName(model: ModelRoutes, clipIndex: number) {
  if (clipIndex === -1) return "Bind pose";
  const key = model.clips[clipIndex] || "";
  if (key.endsWith("_preview"))
    return "Archive preview " + key.match(/pair_(\d+)/)![1];
  return (
    "Clip " +
    (key.match(/anim_(\d+)/)?.[1] ??
      key.match(/pair_(\d+)/)?.[1] ??
      padNumber(clipIndex, 4))
  );
}

export {
  modelName,
  modelLabel,
  modelTooltip,
  modelPartName,
  defaultClipName,
  modelVariant,
  modelTitle,
  formattedModelId,
  modelNameSource,
  modelIdCaption,
};
