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
  const studio = useStudio(),
    project = studio.project,
    session = studio.session;
  if (!project || !session)
    return <p>Browsing the ROM. Stage a change to create a project.</p>;
  const ids = [
    ...new Set([
      ...Object.keys(project.edits),
      ...Object.keys(session.saved.edits),
    ]),
  ];
  function describeEdit(edit: Edit | undefined) {
    return edit?.points
      ? edit.points.length + " vertex changes"
      : edit?.trim
        ? "PCM · " +
          edit.trim.join("–") +
          " · " +
          (edit.loop ? "Loop " + edit.loop.join("–") : "Once")
        : edit?.members
          ? edit.members.length + " members · " + edit.position.join(", ")
          : !edit
            ? "Original / HD"
            : edit.png
              ? edit.width +
                " × " +
                edit.height +
                " · " +
                edit.sha256.slice(0, 12)
              : describeTransform(edit) || "Changed";
  }
  return (
    <>
      <h3>
        {project.name} · r{project.revision}
      </h3>
      <History />
      <ProjectReviews />
      {!ids.length && <p>No asset overrides.</p>}
      {ids.map((id) => {
        const before = session.saved.edits[id],
          now = project.edits[id],
          dirty = JSON.stringify(now) !== JSON.stringify(before);
        const row = studio.catalog.records.get(id) || {
          kind: "draft",
          id,
          label: id,
          w: 0,
          h: 0,
        };
        const configs = Object.keys(project.configs).filter((name) =>
          project.configs[name].inputs.includes(id),
        );
        const wasIn = Object.keys(session.saved.configs).filter((name) =>
          session.saved.configs[name].inputs.includes(id),
        );
        const undoRemoval: Change[] = [{ target: id, value: before || null }];
        // Restore the saved membership without reverting other configuration edits.
        if (!now && before?.png) {
          for (const [name, config] of Object.entries(project.configs)) {
            const included = wasIn.includes(name),
              contains = config.inputs.includes(id);
            if (included !== contains || (name === "Release" && !included))
              undoRemoval.push({
                target: "config:" + name,
                value: {
                  ...config,
                  inputs: included
                    ? [...new Set([...config.inputs, id])]
                    : config.inputs.filter((input) => input !== id),
                },
              });
          }
        }
        return (
          <section className="record-card" key={id}>
            <AssetLink id={id} />
            <PropertyRow label={dirty ? "Pending" : "Saved"}>
              {project.authors[id] || "User"} · Validated
            </PropertyRow>
            <PropertyRow label="Original">
              {row.kind === "model"
                ? "Original geometry"
                : row.kind === "draft"
                  ? "Project only"
                  : (now || before)?.kind === "audio"
                    ? studio.catalog.audioSource(id)?.frames + " frames"
                    : row.kind === "texture"
                      ? row.w + " × " + row.h
                      : describeTransform(
                          Object.fromEntries(
                            Object.entries(row).filter(([key]) =>
                              Object.hasOwn(now || before, key),
                            ),
                          ),
                        )}
            </PropertyRow>
            <PropertyRow label="Saved">{describeEdit(before)}</PropertyRow>
            <PropertyRow label="Current">{describeEdit(now)}</PropertyRow>
            <small>
              {studio.catalog.refs(id).incoming.length} indexed references
            </small>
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
                  disabled={studio.panel || studio.readOnly || studio.busy}
                  onClick={() =>
                    studio.edit("Revert " + row.label, undoRemoval)
                  }
                >
                  Revert to saved
                </Button>
              )}
              {now && (
                <Button
                  disabled={studio.panel || studio.readOnly || studio.busy}
                  onClick={() =>
                    studio.edit("Remove " + row.label, [
                      { target: id, value: null },
                    ])
                  }
                >
                  Remove override
                </Button>
              )}
            </div>
          </section>
        );
      })}
      {JSON.stringify(project.configs) !==
        JSON.stringify(session.saved.configs) && (
        <p>Build configuration changes pending</p>
      )}
    </>
  );
}
