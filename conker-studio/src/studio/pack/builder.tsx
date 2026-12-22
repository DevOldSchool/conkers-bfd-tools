import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import type { Project } from "../types.ts";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { profile } from "../project.ts";
import { plan, packageName } from "./pack.ts";
const targets = {
  rtz: { label: "RT64 pack", hint: "Texture images · .rtz · v5", ready: true },
  nrm: {
    label: "Recomp code",
    hint: "Not available yet · Needs an NRM toolchain",
    ready: false,
  },
  scene: {
    label: "Scene patch",
    hint: "Not available yet · No verified loader",
    ready: false,
  },
};

export function BuilderLeft() {
  const c = useStudio(),
    p = c.project,
    k = c.tab.config,
    config = p?.configs[k];
  const [name, setName] = useState("");
  const blocked = c.busy || c.readOnly;
  const value = name.trim();
  const valid =
    /^[A-Za-z0-9][\w -]{0,47}$/.test(value) &&
    !Object.hasOwn(Object.prototype, value) &&
    !Object.hasOwn(p?.configs || {}, value);
  async function create() {
    const tab = c.tab;
    if (
      await c.edit("New configuration · " + value, [
        { target: "config:" + value, value: profile() },
      ])
    ) {
      setName("");
      c.set({ config: value }, tab);
    }
  }
  return (
    <>
      <h4>Shared project</h4>
      <h2>{p?.name || "Browsing ROM"}</h2>
      <PropertyRow label="Source">US retail</PropertyRow>
      {config && (
        <>
          <PropertyRow label="Version">{config.version}</PropertyRow>
          <PropertyRow label="Dependencies">
            {config.dependencies.join(", ") || "None"}
          </PropertyRow>
        </>
      )}
      <Button icon="Settings2" onClick={() => c.projects.showRecentProjects()}>
        Project settings
      </Button>
      {p && (
        <>
          <h4>Build configuration</h4>
          <div className="control-row">
            {Object.keys(p.configs).map((key) => (
              <Button
                key={key}
                active={k === key}
                onClick={() => c.set({ config: key })}
              >
                {key}
              </Button>
            ))}
          </div>
          <details>
            <summary>New configuration</summary>
            <input
              aria-label="Configuration name"
              placeholder="Unique name"
              maxLength={48}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {name && !valid && (
              <small>
                Start with a letter or number. Choose a unique name with
                letters, digits, spaces, hyphens or underscores.
              </small>
            )}
            <Button disabled={!valid || blocked} onClick={create}>
              Add configuration
            </Button>
          </details>
          <h4>Build target</h4>
          {Object.entries(targets).map(([target, { label, hint, ready }]) => (
            <Button
              key={target}
              active={config?.target === target}
              className="navigation-link"
              icon="Box"
              disabled={blocked || !ready}
              onClick={() =>
                config &&
                config.target !== target &&
                c.edit("Build target · " + k, [
                  { target: "config:" + k, value: { ...config, target } },
                ])
              }
            >
              <span>
                {label}
                <small>{hint}</small>
              </span>
            </Button>
          ))}
        </>
      )}
    </>
  );
}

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
function InstallSteps() {
  const [folder, setFolder] = useState("");
  useEffect(() => {
    invoke<string>("texture_pack_folder").then(setFolder, () =>
      setFolder("conker-recomp-data/texture_packs"),
    );
  }, []);
  return (
    <section aria-label="Put it in the game">
      <h4>Next: put it in the game</h4>
      <ol className="install-steps">
        <li>Close Conker Recomp.</li>
        <li>
          Copy your RTZ file into this folder:
          <code>{folder}</code>
        </li>
        <li>
          Keep <b>zz-</b> at the start of its name. Packs load in name order and
          the last one wins, so an HD pack can hide a mod without it.
        </li>
        <li>Start the game. To remove the mod, delete that copy.</li>
      </ol>
      <p>
        Using RecompLauncher? Its Open Texture Packs Folder button opens the
        right folder.
      </p>
    </section>
  );
}

export function BuildTools() {
  const c = useStudio(),
    p = c.project,
    preview = p && plan(c.cat, p, c.tab.config),
    errors = preview?.errors || ["Create or open a project"],
    isBuilt = c.packages.buildHistory.some(
      (x) =>
        x.project === p?.id &&
        x.configuration === c.tab.config &&
        x.revision === p.revision,
    );
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <h4>Preflight</h4>
      <h2>{errors.length ? "Build blocked" : "Ready to build"}</h2>
      {errors.map((x, i) => (
        <p key={i} className="warning-message">
          {x}
        </p>
      ))}
      {preview && !errors.length && (
        <>
          <PropertyRow label="Images">{preview.files.length}</PropertyRow>
          <PropertyRow label="Output">
            {packageName(p, c.tab.config)}
          </PropertyRow>
          <p>Inputs validated · No target conflicts</p>
        </>
      )}
      <Button
        primary
        icon="Package"
        disabled={!!errors.length || !!c.job || c.busy}
        onClick={() => c.packages.buildPackage()}
      >
        Build package…
      </Button>
      {isBuilt && <InstallSteps />}
      <input
        type="file"
        aria-label="Existing package"
        ref={input}
        hidden
        accept=".rtz"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          e.target.value = "";
          c.run(() => c.packages.verifyPackage(file));
        }}
      />
      <Button
        disabled={!!errors.length || !!c.job || c.busy}
        onClick={() => input.current?.click()}
      >
        Verify existing package…
      </Button>
      {!c.secondary && (
        <Button onClick={() => c.open("runtime")}>Recomp playtest…</Button>
      )}
      {c.job && (
        <>
          <p>{c.job.label}</p>
          {c.job.controller && (
            <Button onClick={() => c.job?.controller?.abort()}>
              Cancel build
            </Button>
          )}
        </>
      )}
      <p>
        Choose a new RTZ file. Building leaves installed mods and the saved
        project unchanged.
      </p>
    </>
  );
}
