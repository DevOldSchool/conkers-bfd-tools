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
