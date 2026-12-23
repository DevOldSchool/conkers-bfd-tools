import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { Asset } from "../types.ts";
import { useState, useRef } from "react";
import { pixels, replacement, unbase64 } from "../pack/pack.ts";
import { readViewerBytes } from "../desktopViewer.ts";
import { AssetThumbnail } from "../../components/AssetThumbnail/AssetThumbnail.tsx";
import { editableImage } from "../textures/adjustTexture.ts";
import { pngSize, shrink, type PixelImage } from "../textures/pixelEdits.ts";
import {
  PixelThumbnail,
  thumbnailPixels,
} from "../textures/PixelThumbnail.tsx";
import { layer } from "../textures/textureLayer.ts";
import { TextureKeySelect } from "../textures/TextureKeySelect.tsx";
import { defaultKeys, overrideKeys } from "../textures/textureKeys.ts";
import { isSelected } from "./importSelection.ts";

type ImageRow = {
  file: File;
  key: string;
  choices: Asset[];
  row?: Asset;
  value?: Awaited<ReturnType<typeof replacement>>;
  checked?: boolean;
  issue?: string;
  alpha?: boolean;
  /** Small copies of the texture in use and of the file. */
  samples?: { current: PixelImage; candidate: PixelImage };
};
type Keys = Parameters<typeof overrideKeys>[0];
const sharesKey = (a: Keys, b: Keys) =>
  overrideKeys(a).some((key) => overrideKeys(b).includes(key));

export function TextureImportDialog() {
  const studio = useStudio(),
    file = useRef<HTMLInputElement>(null),
    [rows, set] = useState<ImageRow[]>([]),
    [orientation, orient] = useState("preview"),
    [busy, working] = useState(false);
  const [revision, record] = useState(studio.project);
  const options = studio.catalog.list.filter((row) => row.hashes?.length);
  const find = (text: string) => {
    const key = text
      .trim()
      .toLowerCase()
      .replace(/\.png$/, "");
    return options.filter(
      (row) =>
        row.hashes.includes(key) ||
        row.id === key ||
        row.id === "texture:" + key ||
        String(row.native) === key ||
        "texture-" + row.native === key,
    );
  };
  async function inspect(file: File, key: string, hashes?: string[]) {
    let choices = find(key);
    // Textures can share a number. The shape of the image often tells them
    // apart.
    if (choices.length > 1) {
      const size = pngSize(
        new Uint8Array(await file.slice(0, 24).arrayBuffer()),
      );
      const fitting = choices.filter(
        ({ w, h }) => size && w * size.height === h * size.width,
      );
      if (fitting.length) choices = fitting;
    }
    const entry: ImageRow = { file, key, choices };
    if (choices.length !== 1)
      return {
        ...entry,
        issue: choices.length
          ? `${choices.length} textures match. Choose the one to replace.`
          : "No texture matches. Enter a texture number, material ID or RT64 key.",
      };
    const row = (entry.row = choices[0]);
    try {
      if (file.size > 24 * 1024 * 1024) throw Error("PNG exceeds 24 MiB");
      // A file named after a key replaces that key only.
      const named = row.hashes.find(
        (candidate) => candidate === key.toLowerCase(),
      );
      const matchedHashes =
        hashes ?? (named ? [named] : defaultKeys(row, studio.edited));
      const value = await replacement(
        row,
        new Uint8Array(await file.arrayBuffer()),
        orientation,
        matchedHashes,
      );
      const original = pixels(await readViewerBytes(row.image));
      const sample = (bytes: Uint8Array) =>
        shrink(editableImage(bytes, 1), thumbnailPixels);
      return {
        ...entry,
        value,
        checked: true,
        alpha: value.alpha !== original.alpha,
        samples: {
          current: sample((await layer(studio, row, "Project")).data),
          candidate: sample(unbase64(value.png)),
        },
      };
    } catch (error) {
      return {
        ...entry,
        issue: error instanceof Error ? error.message : String(error),
      };
    }
  }
  async function load(files: File[]) {
    if (!files.length) return;
    if (
      files.length > 128 ||
      files.reduce((total, file) => total + file.size, 0) > 80 * 1024 * 1024
    )
      throw Error("Select up to 128 PNGs totalling 80 MiB");
    working(true);
    record(studio.project);
    try {
      const items = [];
      for (const file of files)
        items.push(await inspect(file, file.name.replace(/\.png$/i, "")));
      set(items);
    } finally {
      working(false);
    }
  }
  function usedBy(row: Asset) {
    const names = new Set(
      studio.catalog
        .refs(row.id)
        .incoming.filter((edge) => edge.part != null)
        .map((edge) => studio.catalog.get(edge.from).label + " · " + edge.role),
    );
    const [first, ...others] = names;
    if (!first) return "No known model";
    return others.length ? `${first} and ${others.length} more` : first;
  }
  const patch = (rowIndex: number, row: ImageRow) =>
    set((old) => old.map((item, index) => (rowIndex === index ? row : item)));
  async function target(index: number, key: string, hashes?: string[]) {
    working(true);
    try {
      patch(index, await inspect(rows[index].file, key, hashes));
    } finally {
      working(false);
    }
  }
  const selected = rows.filter(isSelected);
  const conflicts = selected.filter(
    (item) =>
      selected.some(
        (other) =>
          other !== item &&
          (other.row.id === item.row.id || sharesKey(other.value, item.value)),
      ) ||
      Object.entries(studio.edited).some(
        ([id, edit]) =>
          !!edit.hash &&
          sharesKey(edit, item.value) &&
          id !== item.row.id &&
          !selected.some((match) => match.row.id === id),
      ),
  );
  const stale =
    revision?.id !== studio.project?.id ||
    revision?.revision !== studio.revision;
  return (
    <>
      <p>
        Name each file with its RT64 hash, texture number or full material ID.
        Review every choice before staging.
      </p>
      <label>
        Input orientation
        <select
          disabled={busy}
          value={orientation}
          onChange={(event) => {
            orient(event.target.value);
            set([]);
          }}
        >
          <option value="preview">Preview · upright</option>
          <option value="pack">RT64 pack · flip vertically</option>
        </select>
      </label>
      <input
        hidden
        ref={file}
        type="file"
        multiple
        accept="image/png"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          studio.run(() => studio.attempt("import", () => load(files)));
          event.target.value = "";
        }}
      />
      <Button disabled={busy} onClick={() => file.current?.click()}>
        Select PNGs…
      </Button>
      {busy && <p>Inspecting images…</p>}
      {rows.map((entry, i) => (
        <section className="record-card" key={i}>
          <Checkbox
            disabled={busy || !entry.value}
            checked={!!entry.checked}
            onChange={(checked) => patch(i, { ...entry, checked })}
          >
            {entry.file.name}
          </Checkbox>
          <label>
            Target
            <input
              aria-label={"Target " + (i + 1)}
              disabled={busy}
              key={entry.key}
              defaultValue={entry.key}
              onBlur={(event) => {
                if (entry.key !== event.target.value)
                  studio.run(() => target(i, event.target.value));
              }}
            />
          </label>
          {entry.choices.length > 1 && (
            <div
              className="material-choices"
              role="group"
              aria-label={"Textures matching " + entry.key}
            >
              {entry.choices.map((row) => (
                <Button
                  key={row.id}
                  disabled={busy}
                  aria-label={`Replace ${row.label}, ${row.w} × ${row.h} ${row.format}`}
                  title={row.id}
                  onClick={() => target(i, row.id)}
                >
                  <AssetThumbnail image={row.image} />
                  <span>
                    {row.label}
                    <small>
                      {row.w} × {row.h} · {row.format}
                    </small>
                    <small>{usedBy(row)}</small>
                  </span>
                </Button>
              ))}
            </div>
          )}
          {entry.row && (
            <>
              {entry.samples && (
                <div className="import-comparison">
                  <figure>
                    <PixelThumbnail image={entry.samples.current} />
                    <figcaption>Now</figcaption>
                  </figure>
                  <span aria-hidden="true">→</span>
                  <figure>
                    <PixelThumbnail image={entry.samples.candidate} />
                    <figcaption>New</figcaption>
                  </figure>
                </div>
              )}
              <PropertyRow label={entry.row.label}>
                {entry.row.w} × {entry.row.h} · {entry.row.format}
              </PropertyRow>
              <small>{usedBy(entry.row)}</small>
            </>
          )}
          {entry.value && entry.row && (
            <>
              <TextureKeySelect
                row={entry.row}
                disabled={busy}
                value={overrideKeys(entry.value)}
                onChange={(hashes) =>
                  studio.run(() => target(i, entry.key, hashes))
                }
              />
              <PropertyRow label="Candidate">
                {entry.value.width} × {entry.value.height} ·{" "}
                {entry.value.alpha ? "RGBA" : "Opaque"}
              </PropertyRow>
              {entry.alpha && (
                <p className="warning-message">Transparency changes</p>
              )}
              {studio.edited[entry.row.id] && (
                <p className="warning-message">
                  Replaces current project override
                </p>
              )}
            </>
          )}
          {entry.issue && <p className="warning-message">{entry.issue}</p>}
          {conflicts.some((item) => item === entry) && (
            <p className="warning-message">
              Target conflict. Select one image for each material and pack key.
            </p>
          )}
        </section>
      ))}
      {stale && (
        <p className="warning-message">
          Project changed. Select files again to review the new revision.
        </p>
      )}
      <Button
        primary
        disabled={
          stale ||
          busy ||
          studio.busy ||
          studio.readOnly ||
          !selected.length ||
          !!conflicts.length
        }
        onClick={async () => {
          if (
            await studio.edit(
              "Import " + selected.length + " textures",
              selected.map((item) => ({
                target: item.row.id,
                value: item.value,
              })),
              revision,
            )
          ) {
            studio.open(null);
            await studio.navigate({ id: selected[0].row.id });
            studio.set({ layer: "Project", temp: null });
          }
        }}
      >
        Stage selected · {selected.length}
      </Button>
    </>
  );
}
