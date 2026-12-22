import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { Asset } from "../types.ts";
import { useState, useRef } from "react";
import { pixels, replacement } from "../pack/pack.ts";
import { readViewerBytes } from "../desktopViewer.ts";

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
};
export function TextureImportDialog() {
  const c = useStudio(),
    file = useRef<HTMLInputElement>(null),
    [rows, set] = useState<ImageRow[]>([]),
    [orientation, orient] = useState("preview"),
    [busy, working] = useState(false);
  const [revision, record] = useState(c.project);
  const options = c.cat.list.filter((r) => r.hashes?.length);
  const find = (text: string) => {
    const key = text
      .trim()
      .toLowerCase()
      .replace(/\.png$/, "");
    return options.filter(
      (r) =>
        r.hashes.includes(key) ||
        r.id === key ||
        r.id === "texture:" + key ||
        String(r.native) === key ||
        "texture-" + r.native === key,
    );
  };
  async function inspect(f: File, key: string, hash?: string) {
    const choices = find(key);
    const entry: ImageRow = { file: f, key, choices };
    if (choices.length !== 1)
      return {
        ...entry,
        issue: choices.length
          ? "Ambiguous key. Choose one material."
          : "Enter a material ID or RT64 key.",
      };
    const r = (entry.row = choices[0]);
    try {
      if (f.size > 24 * 1024 * 1024) throw Error("PNG exceeds 24 MiB");
      const h =
        hash ||
        r.hashes.find((x) => x === key.toLowerCase()) ||
        r.hd ||
        r.hashes[0];
      const value = await replacement(
        r,
        new Uint8Array(await f.arrayBuffer()),
        orientation,
        h,
      );
      const original = pixels(await readViewerBytes(r.image));
      return {
        ...entry,
        value,
        checked: true,
        alpha: value.alpha !== original.alpha,
      };
    } catch (e) {
      return { ...entry, issue: e instanceof Error ? e.message : String(e) };
    }
  }
  async function load(files: File[]) {
    if (!files.length) return;
    if (
      files.length > 128 ||
      files.reduce((n, f) => n + f.size, 0) > 80 * 1024 * 1024
    )
      throw Error("Select up to 128 PNGs totalling 80 MiB");
    working(true);
    record(c.project);
    try {
      const items = [];
      for (const f of files)
        items.push(await inspect(f, f.name.replace(/\.png$/i, "")));
      set(items);
    } finally {
      working(false);
    }
  }
  const patch = (i: number, row: ImageRow) =>
    set((old) => old.map((x, j) => (i === j ? row : x)));
  async function target(i: number, key: string, hash?: string) {
    working(true);
    try {
      patch(i, await inspect(rows[i].file, key, hash));
    } finally {
      working(false);
    }
  }
  const selected = rows.filter(isSelected);
  const conflicts = selected.filter(
    (x) =>
      selected.some(
        (y) =>
          y !== x && (y.row.id === x.row.id || y.value.hash === x.value.hash),
      ) ||
      Object.entries(c.edited).some(
        ([id, v]) =>
          v.hash === x.value.hash &&
          id !== x.row.id &&
          !selected.some((y) => y.row.id === id),
      ),
  );
  const stale =
    revision?.id !== c.project?.id || revision?.revision !== c.revision;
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
          onChange={(e) => {
            orient(e.target.value);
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
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          c.run(() => c.attempt("import", () => load(files)));
          e.target.value = "";
        }}
      />
      <Button disabled={busy} onClick={() => file.current?.click()}>
        Select PNGs…
      </Button>
      {busy && <p>Inspecting images…</p>}
      {rows.map((x, i) => (
        <section className="record-card" key={i}>
          <Checkbox
            disabled={busy || !x.value}
            checked={!!x.checked}
            onChange={(checked) => patch(i, { ...x, checked })}
          >
            {x.file.name}
          </Checkbox>
          <label>
            Target
            <input
              aria-label={"Target " + (i + 1)}
              disabled={busy}
              key={x.key}
              defaultValue={x.key}
              onBlur={(e) => {
                if (x.key !== e.target.value)
                  c.run(() => target(i, e.target.value));
              }}
            />
          </label>
          {x.choices.length > 1 && (
            <select
              aria-label={"Material " + (i + 1)}
              defaultValue=""
              onChange={(e) => c.run(() => target(i, e.target.value))}
            >
              <option disabled value="">
                Select a material
              </option>
              {x.choices.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id}
                </option>
              ))}
            </select>
          )}
          {x.row && (
            <>
              <PropertyRow label={x.row.label}>
                {x.row.w} × {x.row.h} · {x.row.format}
              </PropertyRow>
              <small>
                {c.cat
                  .refs(x.row.id)
                  .incoming.filter((e) => e.part != null)
                  .map((e) => c.cat.get(e.from).label + " · " + e.role)
                  .join(", ")}
              </small>
            </>
          )}
          {x.value && x.row && (
            <>
              <label>
                Pack key
                <select
                  disabled={busy}
                  value={x.value.hash}
                  onChange={(e) =>
                    c.run(() => target(i, x.key, e.target.value))
                  }
                >
                  {x.row.hashes.map((h) => (
                    <option key={h}>{h}</option>
                  ))}
                </select>
              </label>
              <PropertyRow label="Candidate">
                {x.value.width} × {x.value.height} ·{" "}
                {x.value.alpha ? "RGBA" : "Opaque"}
              </PropertyRow>
              {x.alpha && (
                <p className="warning-message">Transparency changes</p>
              )}
              {c.edited[x.row.id] && (
                <p className="warning-message">
                  Replaces current project override
                </p>
              )}
            </>
          )}
          {x.issue && <p className="warning-message">{x.issue}</p>}
          {conflicts.some((item) => item === x) && (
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
          c.busy ||
          c.readOnly ||
          !selected.length ||
          !!conflicts.length
        }
        onClick={async () => {
          if (
            await c.edit(
              "Import " + selected.length + " textures",
              selected.map((x) => ({ target: x.row.id, value: x.value })),
              revision,
            )
          ) {
            c.open(null);
            await c.navigate({ id: selected[0].row.id });
            c.set({ layer: "Project", temp: null });
          }
        }}
      >
        Stage selected · {selected.length}
      </Button>
    </>
  );
}
