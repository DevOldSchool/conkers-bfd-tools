import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { plan, packageName } from "./pack.ts";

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
