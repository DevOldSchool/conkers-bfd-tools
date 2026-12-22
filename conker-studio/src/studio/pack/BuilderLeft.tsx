import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { useState } from "react";
import { profile } from "../project.ts";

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
  const studio = useStudio(),
    project = studio.project,
    configuration = studio.tab.config,
    config = project?.configs[configuration];
  const [name, setName] = useState("");
  const blocked = studio.busy || studio.readOnly;
  const value = name.trim();
  const valid =
    /^[A-Za-z0-9][\w -]{0,47}$/.test(value) &&
    !Object.hasOwn(Object.prototype, value) &&
    !Object.hasOwn(project?.configs || {}, value);
  async function create() {
    const tab = studio.tab;
    if (
      await studio.edit("New configuration · " + value, [
        { target: "config:" + value, value: profile() },
      ])
    ) {
      setName("");
      studio.set({ config: value }, tab);
    }
  }
  return (
    <>
      <h4>Shared project</h4>
      <h2>{project?.name || "No project open"}</h2>
      <PropertyRow label="Source">US retail</PropertyRow>
      {config && (
        <>
          <PropertyRow label="Version">{config.version}</PropertyRow>
          <PropertyRow label="Dependencies">
            {config.dependencies.join(", ") || "None"}
          </PropertyRow>
        </>
      )}
      <Button
        icon="Settings2"
        onClick={() => studio.projects.showRecentProjects()}
      >
        Project settings
      </Button>
      {project && (
        <>
          <h4>Build configuration</h4>
          <div className="control-row">
            {Object.keys(project.configs).map((key) => (
              <Button
                key={key}
                active={configuration === key}
                onClick={() => studio.set({ config: key })}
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
              onChange={(event) => setName(event.target.value)}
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
                studio.edit("Build target · " + configuration, [
                  {
                    target: "config:" + configuration,
                    value: { ...config, target },
                  },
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
