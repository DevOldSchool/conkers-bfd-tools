import { openCutscene } from "../cutscenes/openCutscene.ts";
import { useStudio } from "../StudioContext.ts";
import { useResource } from "../useResource.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { CutsceneLink } from "../../components/CutsceneLink/CutsceneLink.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";
import type { Asset } from "../types.ts";
import { builderSpace } from "../catalog.ts";
import { displayText } from "../audio/dialogue.ts";
import { useEffect, useState } from "react";
import { isEditingValues, setEditingValues } from "./valueEditing.ts";
import { readViewerBytes } from "../desktopViewer.ts";
import { EventPseudocode } from "./EventPseudocode.tsx";
import { canTest, TestStatus, TryButtons } from "./ScriptTest.tsx";
import { commands, observedBranches } from "../scenes/logic.ts";

const views = ["Pseudocode", "Stored commands"] as const;

const hex = (value: number) => "0x" + value.toString(16).toUpperCase();

/** Tries or restores a cutscene that the project changes. */
function CutsceneEditControls({ row }: { row: Asset }) {
  const studio = useStudio();
  return (
    <>
      <div className="control-row">
        {canTest(studio, row) && <TryButtons row={row} />}
        {studio.edited[row.id] && <RestoreButton row={row} />}
      </div>
      {canTest(studio, row) && <TestStatus row={row} />}
    </>
  );
}

function RestoreButton({ row }: { row: Asset }) {
  const studio = useStudio();
  return (
    <Button
      disabled={studio.busy || studio.readOnly}
      onClick={() =>
        studio.edit(`Script ${row.native} · Restore original`, [
          { target: row.id, value: null },
        ])
      }
    >
      Restore original script
    </Button>
  );
}

/** Starts and stops editing, and lists what the project changed. */
function EditControls({ row }: { row: Asset }) {
  const studio = useStudio(),
    isEditing = isEditingValues(studio),
    count = studio.edited[row.id]?.values?.length ?? 0,
    isTestable = canTest(studio, row);
  async function start() {
    if ((await studio.projects.ensureWritableProject()) && !studio.readOnly)
      setEditingValues(studio, true);
  }
  async function openBuilder() {
    await studio.navigate({ space: builderSpace });
    const configs = studio.project?.configs ?? {};
    const name = Object.keys(configs).find((key) =>
      configs[key].inputs.includes(row.id),
    );
    if (name) studio.set({ config: name });
  }
  return (
    <>
      <div className="control-row">
        <Button
          icon={isEditing ? "Check" : "Pencil"}
          disabled={studio.readOnly}
          onClick={() =>
            isEditing ? setEditingValues(studio, false) : start()
          }
        >
          {isEditing ? "Done editing" : "Edit values"}
        </Button>
        {isTestable && <TryButtons row={row} />}
        {count > 0 && !studio.panel && !studio.secondary && (
          <Button icon="Package" onClick={openBuilder}>
            Build a mod…
          </Button>
        )}
        {count > 0 && <RestoreButton row={row} />}
      </div>
      {isEditing && (
        <p>
          Select a number to change it. Numbers with a dashed outline control
          how the script runs. Changes reach the game when you try them or build
          a mod.
        </p>
      )}
      {isTestable && <TestStatus row={row} />}
    </>
  );
}

function args(row: Awaited<ReturnType<typeof commands>>[number]) {
  return row.args
    .map((value) =>
      typeof value === "object"
        ? value.mode +
          " " +
          value.value +
          (value.text ? " · " + value.text : "")
        : value,
    )
    .join(" · ");
}

function Branches({
  list,
  root,
  observed,
}: {
  list: Awaited<ReturnType<typeof commands>>;
  root: number;
  observed: ReturnType<typeof observedBranches>;
}) {
  const [path, step] = useState([root]);
  const currentOffset = path.at(-1)!,
    row = list.find((row) => row.offset === currentOffset);
  if (!row) return <p>Unresolved command address {hex(currentOffset)}.</p>;
  return (
    <div className="record-card">
      <div className="control-row">
        {path.map((offset, i) => (
          <Button key={i} onClick={() => step(path.slice(0, i + 1))}>
            {hex(offset)}
          </Button>
        ))}
      </div>
      <strong>
        {row.meaning} · Operation {row.op}
      </strong>
      <p>{args(row)}</p>
      {row.branches?.map((target) => {
        const previousStep = path.indexOf(target.offset);
        const scenes = observed
          .filter(
            (edge) => edge.from === currentOffset && edge.to === target.offset,
          )
          .map((branch) => branch.scene);
        return (
          <Button
            className={scenes.length ? "observed-branch" : ""}
            key={target.when}
            disabled={path.length >= 30 && previousStep < 0}
            onClick={() =>
              step(
                previousStep < 0
                  ? [...path, target.offset]
                  : path.slice(0, previousStep + 1),
              )
            }
          >
            {target.when} → {hex(target.offset)}{" "}
            {scenes.length > 0 && (
              <small>Observed · Scene {scenes.join(", ")}</small>
            )}{" "}
            {previousStep >= 0 ? "· Loop to step " + (previousStep + 1) : ""}
          </Button>
        );
      })}
      {row.unresolved && (
        <p className="warning-message">
          Unknown native call. Target expansion stops here.
        </p>
      )}
      <small>
        {observed.length
          ? "Only tagged transitions were observed. Other outcomes remain possible."
          : "Possible control flow only. Branches do not indicate execution."}
      </small>
    </div>
  );
}

export function Program({ row }: { row: Asset }) {
  const studio = useStudio();
  const [filter, set] = useState(""),
    [root, select] = useState<number | null>(null),
    [view, show] = useState<(typeof views)[number]>("Pseudocode");
  const request = studio.valueEditing?.open;
  useEffect(() => {
    if (request?.script === row.id) show("Pseudocode");
  }, [request, row.id]);
  const edit = studio.edited[row.id];
  const { value: list, error } = useResource(
    () => commands(row, readViewerBytes, edit),
    // Reading them again would close an open value in the pseudocode.
    [row, view === "Pseudocode" ? null : (edit ?? null)],
  );
  if (error) return <p className="warning-message">{error}</p>;
  if (!list) return <p>Reading commands…</p>;
  const build = studio.testBuild,
    test = studio.test;
  const edges =
    build &&
    test?.report?.trace_enabled &&
    test.package === build.sha256 &&
    build.source === studio.catalog.source &&
    build.project === studio.project?.id &&
    row.kind === "program" &&
    // An edited script can run at other offsets than the ones shown here.
    !build.files.some((file) => file.id === row.id)
      ? test.report.branches.filter((branch) => branch.program === row.native)
      : [];
  const observed = observedBranches(row, list, edges);
  const stale = !test?.running || build?.revision !== studio.revision;
  const rows = filter
    ? list.filter((row) =>
        JSON.stringify(row).toLowerCase().includes(filter.toLowerCase()),
      )
    : list;
  const isReadable = row.kind === "program" && view === "Pseudocode";
  const calls = studio.catalog
      .refs(row.id)
      .outgoing.filter((edge) => edge.offset !== undefined),
    played = [
      ...new Set(calls.filter(({ via }) => !via).map(({ to }) => to)),
    ].map(studio.catalog.get),
    heard = calls.filter((edge) => edge.via);
  return (
    <>
      <h4>{row.label}</h4>
      <small>
        {row.id} · {list.length} records
        {row.kind !== "program"
          ? " · Read only"
          : edit?.values
            ? ` · ${edit.values.length} edited`
            : ""}
      </small>
      {row.kind === "program" && (
        <SegmentedControl values={views} value={view} onChange={show} />
      )}
      {row.kind === "script" && <CutsceneEditControls row={row} />}
      {row.kind === "script" && edit && (
        <p>
          The project changes this script. The commands below are still the
          original ones.
        </p>
      )}
      {row.kind === "script" && (
        <p>
          The first four records of each track are headers. Times are native
          deltas. Text indices and other arguments retain their stored values.
        </p>
      )}
      {row.kind === "script" && row.cameras > 0 && !studio.panel && (
        <Button icon="Film" onClick={() => openCutscene(studio, row)}>
          Open in Cutscenes
        </Button>
      )}
      {row.kind === "script" && row.texts?.length > 0 && (
        <details>
          <summary>Native text · {row.texts.length}</summary>
          {row.texts.map((text, i) => (
            <p key={i}>
              {i} · {displayText(text)}
            </p>
          ))}
        </details>
      )}
      {played.length > 0 && (
        <>
          <details open>
            <summary>
              Cutscenes it can play in the original game · {played.length}
            </summary>
            {played.map((script) => (
              <CutsceneLink key={script.id} script={script} />
            ))}
          </details>
          {heard.length > 0 && (
            <details>
              <summary>Speech and music of those cutscenes</summary>
              {heard.map((edge, i) => (
                <AssetLink key={i} id={edge.to}>
                  {edge.to} · {edge.role}
                </AssetLink>
              ))}
            </details>
          )}
        </>
      )}
      {row.kind === "behavior" && (
        <p>
          Actor commands share this table. A requested motion does not prove
          that the actor played it.
        </p>
      )}
      {isReadable && <EditControls row={row} />}
      {isReadable ? (
        <EventPseudocode
          row={row}
          isEditing={isEditingValues(studio)}
          onOffset={(offset) => {
            select(offset);
            show("Stored commands");
          }}
        />
      ) : (
        <>
          {row.kind === "program" && (
            <>
              <div className="control-row">
                {row.entrypoints.map((entrypoint, i) => (
                  <Button key={i} onClick={() => select(entrypoint)}>
                    Entry {i} · {hex(entrypoint)}
                  </Button>
                ))}
              </div>
              {edges.length > 0 && test && build && (
                <div className="record-card">
                  <b>
                    {stale ? "Stale trace" : "Live trace"} · r{build.revision} ·{" "}
                    {test.report.version || studio.runtime?.digest.slice(0, 12)}
                  </b>
                  <small>
                    {observed.length} verified transitions ·{" "}
                    {edges.length - observed.length} unmatched · Actor unknown
                  </small>
                  <ExpandableList
                    rows={observed}
                    empty="No verified transitions"
                    render={(edge) => (
                      <Button
                        key={[edge.scene, edge.from, edge.to].join("-")}
                        onClick={() => select(edge.from)}
                      >
                        Scene {edge.scene} · {hex(edge.from)} → {hex(edge.to)}
                      </Button>
                    )}
                  />
                </div>
              )}
              {root != null && (
                <Branches
                  list={list}
                  key={root}
                  root={root}
                  observed={observed}
                />
              )}
            </>
          )}
          {list.length > 10 && (
            <SearchInput
              placeholder="Operation, argument or evidence"
              aria-label="Filter commands"
              value={filter}
              onChange={(event) => set(event.target.value)}
            />
          )}
          <ExpandableList
            key={filter}
            rows={rows}
            empty={
              list.length
                ? "No commands match"
                : "No decoded commands for this record."
            }
            render={(item) => (
              <div className="event-entry" key={item.id}>
                <small>
                  {item.offset != null
                    ? hex(item.offset)
                    : item.track != null
                      ? "Track " + item.track + " · Record " + item.position
                      : "#" + item.index}{" "}
                  {item.op != null ? "· Op " + item.op : ""}
                  {edit?.values?.some(([offset]) => offset === item.offset) &&
                    " · Edited"}
                </small>
                <b>{item.meaning}</b>
                {item.when && <p>{item.when}</p>}
                {item.selectors && (
                  <small>Selectors {item.selectors.join(", ")}</small>
                )}
                {item.logical != null && (
                  <small>Animation request {item.logical}</small>
                )}
                {item.delta != null && (
                  <small>
                    Delta {item.delta} · Selector {item.selector}
                  </small>
                )}
                {item.audio && (
                  <AssetLink
                    id={item.audio}
                    nativeEvent={
                      row.id + "." + item.track + "." + item.position
                    }
                  />
                )}
                {item.subtitle && <p>{displayText(item.subtitle)}</p>}
                <p>{args(item)}</p>
                {item.handler && <code>func_{item.handler}</code>}
                {item.unresolved && (
                  <small>Unresolved · trace stops at this boundary</small>
                )}
                {item.branches &&
                  item.branches.length > 0 &&
                  item.offset != null && (
                    <Button
                      onClick={(event) => {
                        if (item.offset != null) select(item.offset);
                        event.currentTarget
                          .closest(
                            ".dialog-body,.inspector-content,.workspace-content",
                          )
                          ?.scrollTo({ top: 0 });
                      }}
                    >
                      Follow{" "}
                      {item.branches.length === 1 ? "command" : "branches"}
                    </Button>
                  )}
              </div>
            )}
          />
        </>
      )}
    </>
  );
}
