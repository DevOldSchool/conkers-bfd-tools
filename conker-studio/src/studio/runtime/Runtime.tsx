import { builderSpace, sceneName } from "../catalog.ts";
import { scriptScenes } from "../scripts/scriptScenes.ts";
import { useStudio } from "../StudioContext.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import type {
  PackageBuild,
  PlaytestSettings,
  RuntimePick,
} from "../controller/StudioController.ts";
import { useId, useState } from "react";
import { packageType } from "../pack/pack.ts";
import { chooseRuntime, resolvePick, startTest, stopTest } from "./runtime.ts";

const shownScenes = 5;

function Pick({ pick, build }: { pick: RuntimePick; build: PackageBuild }) {
  const studio = useStudio();
  const { scene, model, textures, matches } = resolvePick(studio.catalog, pick);
  const target = build.files.some((file) => file.hash === pick.hash);
  return (
    <section className="record-card">
      <h4>
        {pick.kind} {pick.slot ?? ""} · Recorded draw
      </h4>
      {scene && <AssetLink id={scene} />}
      {model && <AssetLink id={model} />}
      {pick.position && (
        <PropertyRow label="Position">{pick.position.join(", ")}</PropertyRow>
      )}
      {pick.hash && (
        <PropertyRow label={target ? "Package key observed" : "Texture key"}>
          {pick.hash}
        </PropertyRow>
      )}
      {textures.map((row) => (
        <AssetLink id={row.id} key={row.id} />
      ))}
      {matches.length > 0 && (
        <>
          <small>
            {matches.length > 1
              ? "Ambiguous placements"
              : "Candidate placement"}{" "}
            · Scene, position and material agree
          </small>
          {matches.map((id) => (
            <AssetLink key={id} id={id} />
          ))}
        </>
      )}
    </section>
  );
}
function runtimeProblem(runtime: PlaytestSettings, isMod: boolean) {
  if (!runtime.isolated)
    return "This Recomp is too old for playtests. It cannot keep a test separate from your saves. Choose a version newer than v0.1.3-beta.1.";
  if (isMod && !runtime.mods)
    return "This Recomp cannot load code mods. Choose a newer version.";
  if (!isMod && !runtime.textures)
    return "This Recomp cannot load texture packs. Choose a newer version.";
  return null;
}

export function Runtime() {
  const studio = useStudio(),
    runtime = studio.runtime,
    current = studio.test,
    active = current?.running;
  const [skip, setSkip] = useState(true),
    [trace, setTrace] = useState(false);
  const missingId = useId();
  const config = studio.active[builderSpace].config;
  const verified = studio.packages.buildHistory.find(
    (build) =>
      build.project === studio.project?.id &&
      build.configuration === config &&
      build.revision === studio.revision,
  );
  const build = active ? studio.testBuild : verified,
    report = current?.report,
    testBuild = studio.testBuild;
  const blocked = active || studio.job || studio.busy;
  const isMod =
    !!studio.project && packageType(studio.project, config) === "nrm";
  const isTestedMod = testBuild?.target === "nrm";
  const problem = runtime && runtimeProblem(runtime, isMod);
  const scripts = isMod ? (build?.files ?? []) : [];
  const scenes = [
    ...new Set(
      scripts.flatMap(({ id }) => {
        const script = studio.catalog.records.get(id);
        return script ? scriptScenes(script) : [];
      }),
    ),
  ];
  const missing = !verified
    ? "Build or verify the selected configuration at the current revision first."
    : !runtime
      ? "Choose Recomp first."
      : problem
        ? "Choose a Recomp that can run this test."
        : null;
  return (
    <>
      <h4>Conker Recomp · This session</h4>
      <p>
        Choose a trusted Conker Recomp executable. Compatibility checks identify
        supported features. They cannot verify the publisher.
      </p>
      <Button disabled={!!blocked} onClick={() => chooseRuntime(studio)}>
        Choose Recomp…
      </Button>
      {problem && (
        <p role="alert" className="warning-message">
          {problem} You can still copy the mod into the game yourself.
        </p>
      )}
      {runtime && <PropertyRow label="Executable">{runtime.path}</PropertyRow>}
      <h4>Isolated playtest</h4>
      {isMod ? (
        build && (
          <>
            <PropertyRow
              label={scripts.length > 1 ? "Scripts run in" : "Script runs in"}
            >
              {scenes.length
                ? scenes.slice(0, shownScenes).map(sceneName).join(", ") +
                  (scenes.length > shownScenes
                    ? ` and ${scenes.length - shownScenes} more`
                    : "")
                : "No scene loads it directly"}
            </PropertyRow>
            <p>
              Studio cannot start the game in a scene. The test has fresh saves,
              so play from a new game until you reach{" "}
              {scenes.length > 1 ? "one of them" : "it"}.
            </p>
          </>
        )
      ) : (
        <PropertyRow label="Editor scene">
          {studio.catalog.get(studio.active[3].id).scene} · Reference only
        </PropertyRow>
      )}
      <PropertyRow label="Configuration">
        {build?.configuration || config} · r
        {build?.revision ?? studio.revision ?? "—"}
      </PropertyRow>
      <p>
        One temporary profile with a verified ROM copy, this package and fresh
        saves. Windowed, game audio muted. Closing the game or stopping the test
        discards the profile. Scene edits stay in Studio.
      </p>
      <details>
        <summary>Technical details</summary>
        {build && <PropertyRow label="Package">{build.sha256}</PropertyRow>}
        {runtime && (
          <>
            <PropertyRow label="Recomp SHA-256">{runtime.digest}</PropertyRow>
            <PropertyRow label="Profile isolation">
              {runtime.isolated ? "Launcher data directory" : "Not supported"}
            </PropertyRow>
            <PropertyRow label="Texture packs">
              {runtime.textures ? "RT64" : "Not detected"}
            </PropertyRow>
            <PropertyRow label="Code mods">
              {runtime.mods ? "NRM" : "Not detected"}
            </PropertyRow>
            <PropertyRow label="Event VM">
              {runtime.trace
                ? "Conditional branch hook"
                : "No trace hook detected"}
            </PropertyRow>
            <PropertyRow label="Inspection">
              {runtime.inspect ? "Object picker" : "Unavailable"}
            </PropertyRow>
          </>
        )}
        <PropertyRow label="Select scene">No direct scene control</PropertyRow>
        <PropertyRow label="Live reload">Restart required</PropertyRow>
      </details>
      {runtime?.skipIntro && (
        <Checkbox checked={skip} disabled={!!blocked} onChange={setSkip}>
          Start at the menu
        </Checkbox>
      )}
      {runtime?.trace && (
        <Checkbox checked={trace} disabled={!!blocked} onChange={setTrace}>
          Observe event branches for this test
        </Checkbox>
      )}
      {current && report && runtime && testBuild && (
        <>
          <h4>
            {active ? "Live" : "Stale · " + current.exit} ·{" "}
            {testBuild.configuration} · r{testBuild.revision}
          </h4>
          <PropertyRow label="Build">
            {report.version || runtime.digest.slice(0, 12)}
          </PropertyRow>
          <PropertyRow label={isTestedMod ? "Script mod" : "RT64"}>
            {report.accepted == null
              ? "No loader report"
              : report.accepted
                ? isTestedMod
                  ? "Turned on"
                  : "Pack accepted"
                : "Rejected"}
          </PropertyRow>
          {runtime.inspect && active && (
            <p>
              Click an object in the game to inspect its draw. A matching key
              identifies the draw. Confirm the final appearance in the game.
            </p>
          )}
          {report.trace_enabled && (
            <>
              <h4>Conditional transitions · {report.branches.length}</h4>
              <small>
                Up to 512 distinct program transitions. Open a program to check
                them against its decoded branches. Actor identity unavailable.
              </small>
              {[
                ...new Set(report.branches.map((branch) => branch.program)),
              ].map(
                (program) =>
                  studio.catalog.records.has("program:" + program) && (
                    <AssetLink key={program} id={"program:" + program}>
                      Check event program {program}
                    </AssetLink>
                  ),
              )}
            </>
          )}
          {report.picks
            .slice()
            .reverse()
            .map((pick, i) => (
              <Pick key={i} pick={pick} build={testBuild} />
            ))}
        </>
      )}
      <div className="playtest-actions">
        {!active && missing && <small id={missingId}>{missing}</small>}
        {active ? (
          <Button onClick={() => stopTest(studio)}>Stop playtest</Button>
        ) : (
          <Button
            primary
            disabled={!!blocked || !!missing}
            aria-describedby={missing ? missingId : undefined}
            onClick={() =>
              verified &&
              runtime &&
              startTest(
                studio,
                verified,
                runtime.skipIntro && skip,
                runtime.trace && trace,
              )
            }
          >
            Launch isolated test
          </Button>
        )}
      </div>
    </>
  );
}
