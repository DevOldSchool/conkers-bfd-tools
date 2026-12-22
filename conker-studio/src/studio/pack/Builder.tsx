import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import type { Project } from "../types.ts";
import { plan } from "./pack.ts";

function BuildHistory({ project }: { project: Project }) {
  const c = useStudio(),
    entries = c.packages.buildHistory.filter((x) => x.project === project?.id);
  return (
    <>
      <h4>Build history · This session</h4>
      {entries.map((x, i) => {
        const previous = entries
          .slice(i + 1)
          .find((y) => y.configuration === x.configuration);
        const changed =
          previous &&
          x.files.filter(
            (f) =>
              !previous.files.some(
                (y) => y.path === f.path && y.sha256 === f.sha256,
              ),
          );
        const removed =
          previous &&
          previous.files.filter((f) => !x.files.some((y) => y.path === f.path));
        return (
          <details key={x.sha256 + i}>
            <summary>
              {x.configuration} · {x.version} · r{x.revision} ·{" "}
              {x.revision === project.revision ? "Verified" : "Older revision"}
              {x.checked ? " · Rechecked" : ""}
            </summary>
            {previous && changed && removed && (
              <p>
                Since r{previous.revision} · {changed.length} changed or added ·{" "}
                {removed.length} removed
              </p>
            )}
            <PropertyRow label="Archive SHA-256">{x.sha256}</PropertyRow>
            {x.files.map((f) => (
              <PropertyRow key={f.path} label={f.path}>
                {f.packSha256}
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
  const c = useStudio(),
    p = c.project,
    k = c.tab.config,
    config = p?.configs[k],
    preview = p && plan(c.cat, p, k);
  const change = (values: Partial<Project["configs"][string]>) =>
    config &&
    c.edit("Mod Builder · " + k, [
      { target: "config:" + k, value: { ...config, ...values } },
    ]);
  const toggle = (arr: string[], x: string) =>
    arr.includes(x) ? arr.filter((n) => n !== x) : [...arr, x];
  const locked = c.busy || c.readOnly;
  const ids = Object.keys(c.edited);
  return (
    <div className="package-builder">
      <Toolbar>
        <b>Package preview</b>
        <span className="flexible-spacer" />
        {p ? "Revision " + p.revision : "Browse only"}
      </Toolbar>
      <div className="build-settings">
        {config && (
          <>
            <label>
              Version
              <input
                key={config.version + k}
                disabled={locked}
                maxLength={40}
                defaultValue={config.version}
                onBlur={(e) => {
                  if (e.target.value !== config.version)
                    c.run(() => change({ version: e.target.value }));
                }}
              />
            </label>
            <h4>Include dependencies</h4>
            {[...new Set([...Object.keys(p.configs), ...config.dependencies])]
              .filter((x) => x !== k || config.dependencies.includes(x))
              .map((name) => (
                <Checkbox
                  key={name}

                  disabled={locked}
                  checked={config.dependencies.includes(name)}
                  onChange={() =>
                    c.run(() =>
                      change({
                        dependencies: toggle(config.dependencies, name),
                      }),
                    )
                  }
                >
                  {name} · {p.configs[name]?.version || "Missing"}
                </Checkbox>
              ))}
            <h4>Explicit inputs</h4>
            {[...new Set([...ids, ...config.inputs])].map((id) => {
              const value = c.edited[id],
                selected = config.inputs.includes(id);
              const note = !value
                ? "Missing input"
                : value.png
                  ? "RT64 · " + value.hash
                  : value.kind === "audio"
                    ? "Audio · Preview only"
                    : value.kind === "mesh"
                      ? "Mesh · Preview only"
                      : "Scene · No loader";
              return (
                <div className="control-row build-input" key={id}>
                  <Checkbox
                    aria-label={"Include " + id}
                    disabled={locked || (!value?.png && !selected)}
                    checked={selected}
                    onChange={() =>
                      c.run(() => change({ inputs: toggle(config.inputs, id) }))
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
                      {p.authors[id]}
                      {preview?.files.some((x) => x.id === id) && !selected
                        ? " · From dependency"
                        : ""}
                    </small>
                  </span>
                </div>
              );
            })}
          </>
        )}
        {!p && (
          <div className="empty-build-inputs">
            <p>A package needs a project. Create one or open one you have.</p>
            <div className="control-row">
              <Button
                primary
                icon="Plus"
                onClick={() => c.switchProject("create")}
              >
                Create project
              </Button>
              <Button icon="FolderOpen" onClick={() => c.switchProject("open")}>
                Open project…
              </Button>
            </div>
          </div>
        )}
        {p && !ids.length && (
          <div className="empty-build-inputs">
            <p>Stage a texture to start your package.</p>
            <Button icon="Images" onClick={() => c.navigate({ space: 1 })}>
              Browse textures
            </Button>
          </div>
        )}
        <h4>Planned archive</h4>
        {preview && !preview.errors.length ? (
          preview.entries.map((x) => (
            <PropertyRow label={x} key={x}>
              {x.endsWith("png") ? "Pack orientation" : "Metadata"}
            </PropertyRow>
          ))
        ) : (
          <p>Resolve the preflight issues to preview files.</p>
        )}
        {p && <BuildHistory project={p} />}
      </div>
    </div>
  );
}
