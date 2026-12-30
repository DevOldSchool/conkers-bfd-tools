import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { packageName, packageType, plan } from "./pack.ts";

function InstallSteps({
  target,
  isNext,
}: {
  target: "rtz" | "nrm";
  isNext: boolean;
}) {
  const [folder, setFolder] = useState("");
  const isMod = target === "nrm";
  useEffect(() => {
    invoke<string>("package_folder", { target }).then(setFolder, () =>
      setFolder("conker-recomp-data/" + (isMod ? "mods" : "texture_packs")),
    );
  }, [target]);
  return (
    <section aria-label="Put it in the game">
      <h4>
        {isNext ? "Next: put it in the game" : "Then: put it in the game"}
      </h4>
      <ol className="install-steps">
        <li>Close Conker Recomp.</li>
        <li>
          Copy your {target.toUpperCase()} file into this folder:
          <code>{folder}</code>
        </li>
        {isMod ? (
          <>
            <li>
              Start the game and turn the mod on in its <b>MODS</b> page. Turn
              off any other mod that changes event scripts or cutscenes, because
              only one can load.
            </li>
            <li>
              Restart the game. A mod stays off online. To remove it, delete
              that copy.
            </li>
          </>
        ) : (
          <>
            <li>
              Keep <b>zz-</b> at the start of its name. Packs load in name order
              and the last one wins, so an HD pack can hide a mod without it.
            </li>
            <li>Start the game. To remove the mod, delete that copy.</li>
          </>
        )}
      </ol>
      {!isMod && (
        <p>
          Using RecompLauncher? Its Open Texture Packs Folder button opens the
          right folder.
        </p>
      )}
    </section>
  );
}

export function BuildTools() {
  const studio = useStudio(),
    project = studio.project,
    preview = project && plan(studio.catalog, project, studio.tab.config),
    type = project ? packageType(project, studio.tab.config) : "rtz",
    errors = preview?.errors || ["Create or open a project"],
    isBuilt = studio.packages.buildHistory.some(
      (entry) =>
        entry.project === project?.id &&
        entry.configuration === studio.tab.config &&
        entry.revision === project.revision,
    );
  const input = useRef<HTMLInputElement>(null);
  // A wrong number in a script can stop a scene, so that build is tried first.
  const isPlaytestNext = isBuilt && type === "nrm" && !studio.secondary;
  const playtest = !studio.secondary && (
    <Button primary={isPlaytestNext} onClick={() => studio.open("runtime")}>
      Recomp playtest…
    </Button>
  );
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
          <PropertyRow label={type === "nrm" ? "Scripts" : "Images"}>
            {preview.files.length}
          </PropertyRow>
          <PropertyRow label="Output">
            {packageName(project, studio.tab.config)}
          </PropertyRow>
          <p>Inputs validated · No target conflicts</p>
        </>
      )}
      <Button
        primary={!isPlaytestNext}
        icon="Package"
        disabled={!!errors.length || !!studio.job || studio.busy}
        onClick={() => studio.packages.buildPackage()}
      >
        Build package…
      </Button>
      {isPlaytestNext && (
        <section className="playtest-step" aria-label="Try it in a playtest">
          <h4>Next: try it in a playtest</h4>
          <p>
            A wrong number can stop a scene from working. A playtest leaves your
            saves and mods alone.
          </p>
          {playtest}
        </section>
      )}
      {isBuilt && <InstallSteps target={type} isNext={!isPlaytestNext} />}
      <input
        type="file"
        aria-label="Existing package"
        ref={input}
        hidden
        accept={"." + type}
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
      {!isPlaytestNext && playtest}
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
        Choose a new {type.toUpperCase()} file. Building leaves installed mods
        and the saved project unchanged.
      </p>
    </>
  );
}
