import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import type { Project } from "../types.ts";
import { overrideKeys } from "../textures/textureKeys.ts";
import { scriptSpace } from "../catalog.ts";
import { isScriptEdit } from "../scripts/scriptPatch.ts";
import { packageType, plan } from "./pack.ts";

function BuildHistory({ project }: { project: Project }) {
  const studio = useStudio(),
    entries = studio.packages.buildHistory.filter(
      (build) => build.project === project?.id,
    );
  return (
    <>
      <h4>Build history · This session</h4>
      {entries.map((build, i) => {
        const previous = entries
          .slice(i + 1)
          .find((candidate) => candidate.configuration === build.configuration);
        const changed =
          previous &&
          build.files.filter(
            (file) =>
              !previous.files.some(
                (candidate) =>
                  candidate.path === file.path &&
                  candidate.sha256 === file.sha256,
              ),
          );
        const removed =
          previous &&
          previous.files.filter(
            (file) =>
              !build.files.some((candidate) => candidate.path === file.path),
          );
        return (
          <details key={build.sha256 + i}>
            <summary>
              {build.configuration} · {build.version} · r{build.revision} ·{" "}
              {build.revision === project.revision
                ? "Verified"
                : "Older revision"}
              {build.checked ? " · Rechecked" : ""}
            </summary>
            {previous && changed && removed && (
              <p>
                Since r{previous.revision} · {changed.length} changed or added ·{" "}
                {removed.length} removed
              </p>
            )}
            <PropertyRow label="Archive SHA-256">{build.sha256}</PropertyRow>
            {build.files.map((file) => (
              <PropertyRow key={file.path} label={file.path}>
                {file.packSha256}
              </PropertyRow>
            ))}
          </details>
        );
      })}
      {!entries.length && <p>No verified builds this session.</p>}
    </>
  );
}

export function Builder() {
  const studio = useStudio(),
    project = studio.project,
    configuration = studio.tab.config,
    config = project?.configs[configuration],
    preview = project && plan(studio.catalog, project, configuration);
  const change = (values: Partial<Project["configs"][string]>) =>
    config &&
    studio.edit("Mod Builder · " + configuration, [
      { target: "config:" + configuration, value: { ...config, ...values } },
    ]);
  const toggle = (values: string[], value: string) =>
    values.includes(value)
      ? values.filter((item) => item !== value)
      : [...values, value];
  const locked = studio.busy || studio.readOnly;
  const ids = Object.keys(studio.edited);
  // Textures and scripts build separate files, so they cannot be combined.
  const dependencies =
    project && config
      ? [
          ...new Set([
            ...Object.keys(project.configs).filter(
              (name) =>
                name !== configuration &&
                packageType(project, name) ===
                  packageType(project, configuration),
            ),
            ...config.dependencies,
          ]),
        ]
      : [];
  return (
    <div className="package-builder">
      <Toolbar>
        <b>Package preview</b>
        <span className="flexible-spacer" />
        {project ? "Revision " + project.revision : "Browse only"}
      </Toolbar>
      <div className="build-settings">
        {config && (
          <>
            <label>
              Version
              <input
                key={config.version + configuration}
                disabled={locked}
                maxLength={40}
                defaultValue={config.version}
                onBlur={(event) => {
                  if (event.target.value !== config.version)
                    studio.run(() => change({ version: event.target.value }));
                }}
              />
            </label>
            <h4>Include dependencies</h4>
            {!dependencies.length && (
              <p>No other configuration builds this kind of package.</p>
            )}
            {dependencies.map((name) => (
              <Checkbox
                key={name}

                disabled={locked}
                checked={config.dependencies.includes(name)}
                onChange={() =>
                  studio.run(() =>
                    change({
                      dependencies: toggle(config.dependencies, name),
                    }),
                  )
                }
              >
                {name} · {project.configs[name]?.version || "Missing"}
              </Checkbox>
            ))}
            <h4>Explicit inputs</h4>
            {[...new Set([...ids, ...config.inputs])].map((id) => {
              const value = studio.edited[id],
                selected = config.inputs.includes(id);
              const isScripts = config.target === "nrm";
              const canInclude = isScripts ? isScriptEdit(value) : !!value?.png;
              const note = !value
                ? "Missing input"
                : isScriptEdit(value)
                  ? (value.values
                      ? value.values.length + " edited"
                      : "Cutscene") + " · Script mod only"
                  : value.png
                    ? "RT64 · " + overrideKeys(value).join(", ")
                    : value.kind === "audio"
                      ? "Audio · Preview only"
                      : value.kind === "mesh"
                        ? "Mesh · Preview only"
                        : "Scene · No loader";
              return (
                <div className="control-row build-input" key={id}>
                  <Checkbox
                    aria-label={"Include " + id}
                    disabled={locked || (!canInclude && !selected)}
                    checked={selected}
                    onChange={() =>
                      studio.run(() =>
                        change({ inputs: toggle(config.inputs, id) }),
                      )
                    }
                  />
                  {value?.png && (
                    <span className="asset-thumbnail">
                      <img src={"data:image/png;base64," + value.png} alt="" />
                    </span>
                  )}
                  <AssetLink id={id} />
                  <span>
                    <small>{note}</small>
                    <small>
                      {project.authors[id]}
                      {preview?.files.some((file) => file.id === id) &&
                      !selected
                        ? " · From dependency"
                        : ""}
                    </small>
                  </span>
                </div>
              );
            })}
          </>
        )}
        {!project && (
          <div className="empty-build-inputs">
            <p>A package needs a project. Create one or open one you have.</p>
            <div className="control-row">
              <Button
                primary
                icon="Plus"
                onClick={() => studio.switchProject("create")}
              >
                Create project
              </Button>
              <Button
                icon="FolderOpen"
                onClick={() => studio.switchProject("open")}
              >
                Open project…
              </Button>
            </div>
          </div>
        )}
        {project && !ids.length && (
          <div className="empty-build-inputs">
            <p>Stage a texture or edit a script to start your package.</p>
            <div className="control-row">
              <Button
                icon="Images"
                onClick={() => studio.navigate({ space: 1 })}
              >
                Browse textures
              </Button>
              <Button
                icon="FileCode2"
                onClick={() => studio.navigate({ space: scriptSpace })}
              >
                Browse scripts
              </Button>
            </div>
          </div>
        )}
        <h4>Planned archive</h4>
        {preview && !preview.errors.length ? (
          preview.entries.map((entry) => (
            <PropertyRow label={entry} key={entry}>
              {entry.endsWith("png")
                ? "Pack orientation"
                : entry.startsWith("mod_")
                  ? "Script loader and changes"
                  : "Metadata"}
            </PropertyRow>
          ))
        ) : (
          <p>Resolve the preflight issues to preview files.</p>
        )}
        {project && <BuildHistory project={project} />}
      </div>
    </div>
  );
}
