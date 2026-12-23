import { useState } from "react";
import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";
import { AdjustmentFields } from "../textures/AdjustmentFields.tsx";
import { adjustedReplacement } from "../textures/adjustTexture.ts";
import { defaultKeys } from "../textures/textureKeys.ts";
import {
  imagePalette,
  isNeutral,
  neutralAdjustments,
  type Rgba,
} from "../textures/pixelEdits.ts";
import {
  AdjustmentPreview,
  textureSample,
} from "../textures/AdjustmentPreview.tsx";
import { AssetThumbnail } from "../../components/AssetThumbnail/AssetThumbnail.tsx";
import { useResource } from "../useResource.ts";
import { layer } from "../textures/textureLayer.ts";
import type { Change } from "../types.ts";

const maxTextures = 128;
const maxSwatches = 16;

/** Replacing ignores alpha, so shades that differ only in it are one color. */
const opaqueColors = (colors: Rgba[]) => [
  ...new Map(
    colors.map(([red, green, blue]): [string, Rgba] => [
      [red, green, blue].join(),
      [red, green, blue, 255],
    ]),
  ).values(),
];

/** Applies one color adjustment to several textures as a single change. */
export function TextureAdjustDialog() {
  const studio = useStudio();
  const [query, setQuery] = useState(""),
    [chosen, setChosen] = useState(() => new Set([studio.tab.id])),
    [settings, setSettings] = useState(neutralAdjustments),
    [source, setSource] = useState("Project"),
    [progress, setProgress] = useState<number | null>(null);
  const matches = studio.catalog
    .search({ space: 1, query, limit: 100000 })
    .results.filter((row) => row.hashes?.length);
  const isWorking = progress !== null;
  const ids = [...chosen],
    [first] = ids;
  // Colors to replace come from the first texture chosen.
  const { value: colors } = useResource(async () => {
    if (!first) return null;
    const image = await textureSample(studio, first, source);
    return {
      main: imagePalette(image, 1)[0],
      swatches: opaqueColors(imagePalette(image, maxSwatches)),
    };
  }, [first, source]);

  function choose(ids: string[], isChosen: boolean) {
    const next = new Set(chosen);
    for (const id of ids) {
      if (isChosen) next.add(id);
      else next.delete(id);
    }
    setChosen(next);
  }
  async function stage() {
    const revision = studio.project;
    const changes: Change[] = [];
    // Duplicate textures share keys, and each key can have one replacement.
    const taken = new Set<string>();
    setProgress(0);
    try {
      for (const id of ids) {
        const row = studio.catalog.get(id);
        const { data } = await layer(studio, row, source);
        const hashes = defaultKeys(row, studio.edited, taken);
        for (const hash of hashes) taken.add(hash);
        changes.push({
          target: id,
          value: await adjustedReplacement(row, data, {
            settings,
            hashes,
          }),
        });
        setProgress(changes.length);
      }
      if (await studio.edit(`Adjust ${ids.length} textures`, changes, revision))
        studio.open(null);
    } finally {
      setProgress(null);
    }
  }
  return (
    <>
      <label>
        Start from
        <select
          disabled={isWorking}
          value={source}
          onChange={(event) => setSource(event.target.value)}
        >
          <option value="Project">Project, then pack, then original</option>
          <option value="HD">Pack, then original</option>
          <option value="Original">Original</option>
        </select>
      </label>
      {ids.length > 0 && (
        <AdjustmentPreview ids={ids} source={source} settings={settings} />
      )}
      <AdjustmentFields
        value={settings}
        disabled={isWorking}
        replacedColor={colors?.main}
        swatches={colors?.swatches}
        onChange={setSettings}
      />
      <h4>Textures · {chosen.size} selected</h4>
      <SearchInput
        aria-label="Find textures"
        placeholder="ID, size, hash or format"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="control-row">
        <Button
          disabled={
            isWorking || !matches.length || matches.length > maxTextures
          }
          onClick={() =>
            choose(
              matches.map((row) => row.id),
              true,
            )
          }
        >
          Select {matches.length.toLocaleString()} matches
        </Button>
        <Button
          disabled={isWorking || !chosen.size}
          onClick={() => setChosen(new Set())}
        >
          Clear selection
        </Button>
      </div>
      <ExpandableList
        rows={matches}
        empty="No matching texture with an RT64 key"
        render={(row) => (
          <Checkbox
            key={row.id}
            className="texture-choice"
            checked={chosen.has(row.id)}
            disabled={isWorking}
            onChange={(isChosen) => choose([row.id], isChosen)}
          >
            <AssetThumbnail image={row.image} />
            <span>
              {row.label} · {row.w} × {row.h}
              {studio.edited[row.id] ? " · Replaces project override" : ""}
            </span>
          </Checkbox>
        )}
      />
      {chosen.size > maxTextures && (
        <p className="warning-message">
          Choose up to {maxTextures} textures at a time.
        </p>
      )}
      <Button
        primary
        className="adjustment-action"
        disabled={
          isWorking ||
          studio.busy ||
          studio.readOnly ||
          !chosen.size ||
          chosen.size > maxTextures ||
          isNeutral(settings)
        }
        onClick={stage}
      >
        {isWorking
          ? `Adjusting ${progress} of ${chosen.size}…`
          : `Stage ${chosen.size} adjusted`}
      </Button>
    </>
  );
}
