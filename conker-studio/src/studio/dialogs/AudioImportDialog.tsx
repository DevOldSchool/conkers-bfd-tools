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
  const c = useStudio(),
    file = useRef<HTMLInputElement>(null),
    [rows, set] = useState<SoundRow[]>([]),
    [busy, working] = useState(false),
    [revision, record] = useState(c.project);
  async function inspect(files: File[]) {
    if (!files.length) return;
    if (
      files.length > 128 ||
      files.reduce((n, f) => n + f.size, 0) > 80 * 1024 * 1024
    )
      throw Error("Select up to 128 WAV files totalling 80 MiB");
    working(true);
    record(c.project);
    try {
      const items = [];
      for (const f of files) {
        const key = f.name
          .replace(/\.wav$/i, "")
          .toLowerCase()
          .replaceAll("-", ":");
        try {
          const r = c.cat.audioSource(key);
          if (!r) throw Error("Unknown audio source");
          if (f.size > 24 * 1024 * 1024) throw Error("WAV exceeds 24 MiB");
          const value = await audioEdit(
            r,
            new Uint8Array(await f.arrayBuffer()),
          );
          items.push({ name: f.name, row: r, value, checked: true });
        } catch (e) {
          items.push({
            name: f.name,
            issue: e instanceof Error ? e.message : String(e),
          });
        }
      }
      set(items);
    } finally {
      working(false);
    }
  }
  const chosen = rows.filter(isSelected),
    conflict = chosen.some((x) =>
      chosen.some((y) => x !== y && y.row.id === x.row.id),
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
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          c.run(() => c.attempt("import", () => inspect(files)));
          e.target.value = "";
        }}
      />
      <Button disabled={busy} onClick={() => file.current?.click()}>
        {busy ? "Inspecting…" : "Select WAVs…"}
      </Button>
      {rows.map((x, i) => (
        <div key={i} className="record-card">
          <Checkbox
            disabled={!x.value}
            checked={!!x.checked}
            onChange={(checked) =>
              set(rows.map((r) => (r === x ? { ...r, checked } : r)))
            }
          >
            {x.name}
          </Checkbox>
          {x.issue || !x.row || !x.value ? (
            <p className="warning-message">{x.issue}</p>
          ) : (
            <>
              <small>
                {x.row.id} · {x.value.channels} ch · {x.value.rate} Hz
              </small>
              <PropertyRow label="Duration">
                {(x.row.frames / x.row.rate).toFixed(3)} →{" "}
                {(x.value.frames / x.row.rate).toFixed(3)} s
              </PropertyRow>
              {x.row.cues?.length > 0 && (
                <p>Review {x.row.cues.length} callback times after staging.</p>
              )}
            </>
          )}
        </div>
      ))}
      {conflict && (
        <p className="warning-message">Choose one WAV per source.</p>
      )}
      {revision !== c.project && (
        <p>Revision changed. Select the files again.</p>
      )}
      <Button
        primary
        disabled={
          !chosen.length || busy || c.busy || conflict || revision !== c.project
        }
        onClick={async () => {
          if (
            await c.edit(
              "Audio · " + chosen.length + " previews",
              chosen.map((x) => ({ target: x.row.id, value: x.value })),
              revision,
            )
          ) {
            c.open(null);
            await c.go(chosen[0].row.id);
            c.set({ audioLayer: "Project", audioTemp: null, range: null });
          }
        }}
      >
        Stage selected · {chosen.length}
      </Button>
    </>
  );
}
