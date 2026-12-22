import { useStudio } from "../StudioContext.ts";
import { describeTransform } from "./describeTransform.ts";
import { HistoryButtons } from "../../components/HistoryButtons/HistoryButtons.tsx";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type { Edit, Change } from "../types.ts";
import { ProjectReviews } from "./ProjectReviews.tsx";

function History() {
  return (
    <div className="control-row">
      <HistoryButtons showsLabel />
    </div>
  );
}

export function Changes() {
  const c = useStudio(),
    p = c.project,
    s = c.session;
  if (!p || !s)
    return <p>Browsing the ROM. Stage a change to create a project.</p>;
  const ids = [
    ...new Set([...Object.keys(p.edits), ...Object.keys(s.saved.edits)]),
  ];
  function desc(v: Edit | undefined) {
    return v?.points
      ? v.points.length + " vertex changes"
      : v?.trim
        ? "PCM · " +
          v.trim.join("–") +
          " · " +
          (v.loop ? "Loop " + v.loop.join("–") : "Once")
        : v?.members
          ? v.members.length + " members · " + v.position.join(", ")
          : !v
            ? "Original / HD"
            : v.png
              ? v.width + " × " + v.height + " · " + v.sha256.slice(0, 12)
              : describeTransform(v) || "Changed";
  }
  return (
    <>
      <h3>
        {p.name} · r{p.revision}
      </h3>
      <History />
      <ProjectReviews />
      {!ids.length && <p>No asset overrides.</p>}
      {ids.map((id) => {
        const before = s.saved.edits[id],
          now = p.edits[id],
          dirty = JSON.stringify(now) !== JSON.stringify(before);
        const r = c.cat.records.get(id) || {
          kind: "draft",
          id,
          label: id,
          w: 0,
          h: 0,
        };
        const configs = Object.keys(p.configs).filter((k) =>
          p.configs[k].inputs.includes(id),
        );
        const wasIn = Object.keys(s.saved.configs).filter((k) =>
          s.saved.configs[k].inputs.includes(id),
        );
        const undoRemoval: Change[] = [{ target: id, value: before || null }];
        // Restore the saved membership without reverting other configuration edits.
        if (!now && before?.png) {
          for (const [name, cfg] of Object.entries(p.configs)) {
            const included = wasIn.includes(name),
              contains = cfg.inputs.includes(id);
            if (included !== contains || (name === "Release" && !included))
              undoRemoval.push({
                target: "config:" + name,
                value: {
                  ...cfg,
                  inputs: included
                    ? [...new Set([...cfg.inputs, id])]
                    : cfg.inputs.filter((x) => x !== id),
                },
              });
          }
        }
        return (
          <section className="record-card" key={id}>
            <AssetLink id={id} />
            <PropertyRow label={dirty ? "Pending" : "Saved"}>
              {p.authors[id] || "User"} · Validated
            </PropertyRow>
            <PropertyRow label="Original">
              {r.kind === "model"
                ? "Original geometry"
                : r.kind === "draft"
                  ? "Project only"
                  : (now || before)?.kind === "audio"
                    ? c.cat.audioSource(id)?.frames + " frames"
                    : r.kind === "texture"
                      ? r.w + " × " + r.h
                      : describeTransform(
                          Object.fromEntries(
                            Object.entries(r).filter(([k]) =>
                              Object.hasOwn(now || before, k),
                            ),
                          ),
                        )}
            </PropertyRow>
            <PropertyRow label="Saved">{desc(before)}</PropertyRow>
            <PropertyRow label="Current">{desc(now)}</PropertyRow>
            <small>{c.cat.refs(id).incoming.length} indexed references</small>
            {now && configs.length > 0 && (
              <p className="warning-message">
                Removing this override also removes it from {configs.join(", ")}
                .
              </p>
            )}
            {!now && wasIn.length > 0 && (
              <p>
                Removed from {wasIn.join(", ")}. Revert restores the saved
                input.
              </p>
            )}
            <div className="control-row">
              {dirty && (
                <Button
                  disabled={c.panel || c.readOnly || c.busy}
                  onClick={() => c.edit("Revert " + r.label, undoRemoval)}
                >
                  Revert to saved
                </Button>
              )}
              {now && (
                <Button
                  disabled={c.panel || c.readOnly || c.busy}
                  onClick={() =>
                    c.edit("Remove " + r.label, [{ target: id, value: null }])
                  }
                >
                  Remove override
                </Button>
              )}
            </div>
          </section>
        );
      })}
      {JSON.stringify(p.configs) !== JSON.stringify(s.saved.configs) && (
        <p>Build configuration changes pending</p>
      )}
    </>
  );
}
