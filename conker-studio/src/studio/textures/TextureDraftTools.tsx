import { useStudio } from "../StudioContext.ts";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { Edge } from "../types.ts";
import { AdjustmentFields } from "./AdjustmentFields.tsx";
import type { TextureDraft } from "./textureDraft.ts";
import { TextureKeySelect } from "./TextureKeySelect.tsx";
import { TexturePalette } from "./TexturePalette.tsx";

/** Inspector controls for the texture being edited. */
export function TextureDraftTools({
  draft,
  consumers,
}: {
  draft: TextureDraft;
  consumers: Edge[];
}) {
  const studio = useStudio(),
    row = studio.catalog.get(draft.id),
    { tools, refresh } = studio.textureDrafts;
  return (
    <>
      <h4>Editing</h4>
      <PropertyRow label="Size">
        {draft.width} × {draft.height}
      </PropertyRow>
      <TextureKeySelect
        row={row}
        value={draft.hashes}
        onChange={(keys) => {
          draft.hashes = keys;
          refresh();
        }}
      />
      {draft.hashes.length < row.hashes.length && (
        <p className="warning-message">
          The game can draw this image with {row.hashes.length} keys. Your edit
          replaces {draft.hashes.length} of them, so the original may still
          appear elsewhere.
        </p>
      )}
      {draft.alpha !== draft.startedWithAlpha && (
        <p className="warning-message">
          Transparency changes · {draft.alpha ? "adds" : "removes"} alpha
        </p>
      )}
      <label>
        UV outline
        <select
          value={draft.uvTarget}
          disabled={!consumers.length}
          onChange={(event) => {
            draft.uvTarget = event.target.value;
            refresh();
          }}
        >
          <option value="">
            {consumers.length ? "Off" : "No known model"}
          </option>
          {consumers.map((edge) => (
            <option
              key={edge.from + edge.part}
              value={studio.catalog.get(edge.from).key + "|" + edge.part}
            >
              {studio.catalog.get(edge.from).label} · {edge.role}
            </option>
          ))}
        </select>
      </label>
      <TexturePalette draft={draft} />
      <h4>Colors</h4>
      <p>
        {draft.selection
          ? "Applies to the selected area."
          : "Applies to the whole image."}
      </p>
      <AdjustmentFields
        value={draft.settings}
        disabled={draft.isPainting}
        replacedColor={tools.color}
        imagePicker={{
          isOn: tools.isChoosingReplaced,
          onChange: (isOn) => {
            tools.isChoosingReplaced = isOn;
            refresh();
          },
        }}
        onChange={(settings) => {
          // The first step after turning this on is to say which color.
          tools.isChoosingReplaced =
            !!settings.replaceColor && !draft.settings.replaceColor;
          draft.adjust(settings);
          refresh();
        }}
      />
      <p>
        Models and Scenes show these edits on their HD and Project surfaces.
        Exports and packages leave them out until you stage them.
      </p>
    </>
  );
}
