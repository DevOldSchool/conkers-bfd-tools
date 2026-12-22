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
  const studio = useStudio(),
    project = studio.project,
    preview = project && plan(studio.catalog, project, studio.tab.config),
    errors = preview?.errors || ["Create or open a project"],
    isBuilt = studio.packages.buildHistory.some(
      (entry) =>
        entry.project === project?.id &&
        entry.configuration === studio.tab.config &&
        entry.revision === project.revision,
    );
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <h4>Preflight</h4>
      <h2>{errors.length ? "Build blocked" : "Ready to build"}</h2>
      {errors.map((message, i) => (
        <p key={i} className="warning-message">
          {message}
        </p>
      ))}
      {preview && !errors.length && (
        <>
          <PropertyRow label="Images">{preview.files.length}</PropertyRow>
          <PropertyRow label="Output">
            {packageName(project, studio.tab.config)}
          </PropertyRow>
          <p>Inputs validated · No target conflicts</p>
        </>
      )}
      <Button
        primary
        icon="Package"
        disabled={!!errors.length || !!studio.job || studio.busy}
        onClick={() => studio.packages.buildPackage()}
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
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (!file) return;
          event.target.value = "";
          studio.run(() => studio.packages.verifyPackage(file));
        }}
      />
      <Button
        disabled={!!errors.length || !!studio.job || studio.busy}
        onClick={() => input.current?.click()}
      >
        Verify existing package…
      </Button>
      {!studio.secondary && (
        <Button onClick={() => studio.open("runtime")}>Recomp playtest…</Button>
      )}
      {studio.job && (
        <>
          <p>{studio.job.label}</p>
          {studio.job.controller && (
            <Button onClick={() => studio.job?.controller?.abort()}>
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
