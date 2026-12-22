import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { Asset } from "../types.ts";
import { audioEdit } from "../audio/audio-edits.ts";
import { useState, useRef } from "react";

import { isSelected } from "./importSelection.ts";

type SoundRow = {
  name: string;
  row?: Asset;
  value?: Awaited<ReturnType<typeof audioEdit>>;
  checked?: boolean;
  issue?: string;
};
export function AudioImportDialog() {
  const studio = useStudio(),
    file = useRef<HTMLInputElement>(null),
    [rows, set] = useState<SoundRow[]>([]),
    [busy, working] = useState(false),
    [revision, record] = useState(studio.project);
  async function inspect(files: File[]) {
    if (!files.length) return;
    if (
      files.length > 128 ||
      files.reduce((total, file) => total + file.size, 0) > 80 * 1024 * 1024
    )
      throw Error("Select up to 128 WAV files totalling 80 MiB");
    working(true);
    record(studio.project);
    try {
      const items = [];
      for (const file of files) {
        const key = file.name
          .replace(/\.wav$/i, "")
          .toLowerCase()
          .replaceAll("-", ":");
        try {
          const row = studio.catalog.audioSource(key);
          if (!row) throw Error("Unknown audio source");
          if (file.size > 24 * 1024 * 1024) throw Error("WAV exceeds 24 MiB");
          const value = await audioEdit(
            row,
            new Uint8Array(await file.arrayBuffer()),
          );
          items.push({ name: file.name, row, value, checked: true });
        } catch (error) {
          items.push({
            name: file.name,
            issue: error instanceof Error ? error.message : String(error),
          });
        }
      }
      set(items);
    } finally {
      working(false);
    }
  }
  const chosen = rows.filter(isSelected),
    conflict = chosen.some((item) =>
      chosen.some((other) => item !== other && other.row.id === item.row.id),
    );
  return (
    <>
      <p>
        Use the source ID as the file name, such as stream-12.wav or
        bank-0-1597.wav. Sound IDs resolve to their base bank entry. Each
        replacement is preview-only.
      </p>
      <input
        hidden
        ref={file}
        type="file"
        multiple
        accept="audio/wav,.wav"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          studio.run(() => studio.attempt("import", () => inspect(files)));
          event.target.value = "";
        }}
      />
      <Button disabled={busy} onClick={() => file.current?.click()}>
        {busy ? "Inspecting…" : "Select WAVs…"}
      </Button>
      {rows.map((item, i) => (
        <div key={i} className="record-card">
          <Checkbox
            disabled={!item.value}
            checked={!!item.checked}
            onChange={(checked) =>
              set(
                rows.map((candidate) =>
                  candidate === item ? { ...candidate, checked } : candidate,
                ),
              )
            }
          >
            {item.name}
          </Checkbox>
          {item.issue || !item.row || !item.value ? (
            <p className="warning-message">{item.issue}</p>
          ) : (
            <>
              <small>
                {item.row.id} · {item.value.channels} ch · {item.value.rate} Hz
              </small>
              <PropertyRow label="Duration">
                {(item.row.frames / item.row.rate).toFixed(3)} →{" "}
                {(item.value.frames / item.row.rate).toFixed(3)} s
              </PropertyRow>
              {item.row.cues?.length > 0 && (
                <p>
                  Review {item.row.cues.length} callback times after staging.
                </p>
              )}
            </>
          )}
        </div>
      ))}
      {conflict && (
        <p className="warning-message">Choose one WAV per source.</p>
      )}
      {revision !== studio.project && (
        <p>Revision changed. Select the files again.</p>
      )}
      <Button
        primary
        disabled={
          !chosen.length ||
          busy ||
          studio.busy ||
          conflict ||
          revision !== studio.project
        }
        onClick={async () => {
          if (
            await studio.edit(
              "Audio · " + chosen.length + " previews",
              chosen.map((item) => ({
                target: item.row.id,
                value: item.value,
              })),
              revision,
            )
          ) {
            studio.open(null);
            await studio.go(chosen[0].row.id);
            studio.set({ audioLayer: "Project", audioTemp: null, range: null });
          }
        }}
      >
        Stage selected · {chosen.length}
      </Button>
    </>
  );
}
