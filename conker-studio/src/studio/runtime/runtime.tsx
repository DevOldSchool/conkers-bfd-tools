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
import { useState } from "react";
import { chooseRuntime, resolvePick, startTest, stopTest } from "./runtime.ts";

function Pick({ pick, build }: { pick: RuntimePick; build: PackageBuild }) {
  const c = useStudio();
  const { scene, model, textures, matches } = resolvePick(c.cat, pick);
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
      {textures.map((t) => (
        <AssetLink id={t.id} key={t.id} />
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
function runtimeProblem(runtime: PlaytestSettings) {
  if (!runtime.isolated)
    return "This Recomp is too old for playtests. It cannot keep a test separate from your saves. Choose a version newer than v0.1.3-beta.1.";
  if (!runtime.textures)
    return "This Recomp cannot load texture packs. Choose a newer version.";
  return null;
}

export function Runtime() {
  const c = useStudio(),
    r = c.runtime,
    current = c.test,
    active = current?.running;
  const [skip, setSkip] = useState(true),
    [trace, setTrace] = useState(false);
  const config = c.active[4].config;
  const verified = c.packages.buildHistory.find(
    (x) =>
      x.project === c.project?.id &&
      x.configuration === config &&
      x.revision === c.revision,
  );
  const build = active ? c.testBuild : verified,
    report = current?.report,
    testBuild = c.testBuild;
  const blocked = active || c.job || c.busy;
  const problem = r && runtimeProblem(r);
  return (
    <>
      <h4>Local runtime · This session</h4>
      <p>
        Choose a trusted Conker Recomp executable. Compatibility checks identify
        supported features. They cannot verify the publisher.
      </p>
      <Button disabled={!!blocked} onClick={() => chooseRuntime(c)}>
        Choose Recomp…
      </Button>
      {problem && (
        <p role="alert" className="warning-message">
          {problem} You can still copy the mod into the game yourself.
        </p>
      )}
      {r && (
        <>
          <PropertyRow label="Executable">{r.path}</PropertyRow>
          <PropertyRow label="SHA-256">{r.digest}</PropertyRow>
          <PropertyRow label="Profile isolation">
            {r.isolated ? "Launcher data directory" : "Not supported"}
          </PropertyRow>
          <PropertyRow label="Texture packs">
            {r.textures ? "RT64" : "Not detected"}
          </PropertyRow>
          <PropertyRow label="Event VM">
            {r.trace ? "Conditional branch hook" : "No trace hook detected"}
          </PropertyRow>
          <PropertyRow label="Inspection">
            {r.inspect ? "Object picker" : "Unavailable"}
          </PropertyRow>
        </>
      )}
      <PropertyRow label="Select scene">No direct scene control</PropertyRow>
      <PropertyRow label="Live reload">Restart required</PropertyRow>
      <h4>Isolated playtest</h4>
      <PropertyRow label="Editor scene">
        {c.cat.get(c.active[3].id).scene} · Reference only
      </PropertyRow>
      <PropertyRow label="Configuration">
        {build?.configuration || config} · r
        {build?.revision ?? c.revision ?? "—"}
      </PropertyRow>
      {build ? (
        <PropertyRow label="Package">{build.sha256}</PropertyRow>
      ) : (
        <p>
          Build or verify the selected configuration at the current revision
          first.
        </p>
      )}
      <p>
        One temporary profile with a verified ROM copy, this RTZ and fresh
        saves. Windowed, game audio muted. Closing the game or stopping the test
        discards the profile. Scene edits stay in Studio.
      </p>
      {r?.skipIntro && (
        <Checkbox checked={skip} disabled={!!blocked} onChange={setSkip}>
          Start at the menu
        </Checkbox>
      )}
      {r?.trace && (
        <Checkbox checked={trace} disabled={!!blocked} onChange={setTrace}>
          Observe event branches for this test
        </Checkbox>
      )}
      {active ? (
        <Button onClick={() => stopTest(c)}>Stop playtest</Button>
      ) : (
        <Button
          primary
          disabled={!!blocked || !verified || !r || !!problem}
          onClick={() =>
            verified &&
            r &&
            startTest(c, verified, r.skipIntro && skip, r.trace && trace)
          }
        >
          Launch isolated test
        </Button>
      )}
      {current && report && r && testBuild && (
        <>
          <h4>
            {active ? "Live" : "Stale · " + current.exit} ·{" "}
            {testBuild.configuration} · r{testBuild.revision}
          </h4>
          <PropertyRow label="Build">
            {report.version || r.digest.slice(0, 12)}
          </PropertyRow>
          <PropertyRow label="RT64">
            {report.accepted == null
              ? "No loader report"
              : report.accepted
                ? "Pack accepted"
                : "Rejected"}
          </PropertyRow>
          {r.inspect && active && (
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
              {[...new Set(report.branches.map((b) => b.program))].map(
                (n) =>
                  c.cat.records.has("program:" + n) && (
                    <AssetLink key={n} id={"program:" + n}>
                      Check event program {n}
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
    </>
  );
}
