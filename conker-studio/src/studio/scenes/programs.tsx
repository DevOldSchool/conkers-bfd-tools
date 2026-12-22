import { useStudio } from "../StudioContext.ts";
import { useResource } from "../useResource.ts";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { SearchInput } from "../../components/SearchInput/SearchInput.tsx";
import type { Asset } from "../types.ts";
import { displayText } from "../audio/dialogue.ts";
import { useState } from "react";
import { readViewerBytes } from "../desktopViewer.ts";
import { commands, walk, observedBranches } from "./logic.ts";

const hex = (n: number) => "0x" + n.toString(16).toUpperCase();
export function Graph({ id }: { id: string }) {
  const c = useStudio(),
    [direction, set] = useState<"incoming" | "outgoing">("outgoing"),
    [open, expand] = useState(new Set([id])),
    [query, filter] = useState("");
  const prop = direction === "incoming" ? "from" : "to";
  const seen = new Set([id]);
  let remaining = 120;
  function node(key: string, depth: number) {
    const edges = walk(c.cat, key, { direction, query, limit: 50 });
    const result = [];
    for (const [i, e] of edges.results.entries()) {
      if (remaining-- <= 0) break;
      const child = e[prop],
        repeated = seen.has(child);
      seen.add(child);
      const children =
        !repeated &&
        !e.missing &&
        depth < 5 &&
        c.cat.refs(child)[direction].length > 0;
      result.push(
        <li key={child + i}>
          <small>
            {e.role} · {e.evidence}
            {e.missing
              ? " · Missing target"
              : repeated
                ? " · Already listed"
                : ""}
          </small>
          <div className="control-row">
            {children && (
              <Button
                aria-label={"Expand " + child}
                active={open.has(child)}
                onClick={() => {
                  const n = new Set(open);
                  n.has(child) ? n.delete(child) : n.add(child);
                  expand(n);
                }}
              >
                {open.has(child) ? "−" : "+"}
              </Button>
            )}
            <AssetLink
              id={child}
              part={e.part}
              time={prop === "from" ? e.time : undefined}
            />
          </div>
          {children && open.has(child) && node(child, depth + 1)}
        </li>,
      );
    }
    return (
      <ul className="reference-graph">
        {result}
        {(edges.more || remaining <= 0) && (
          <li>Limited view · Narrow the filter or use the full list</li>
        )}
      </ul>
    );
  }
  return (
    <>
      <SegmentedControl
        values={["incoming", "outgoing"]}
        value={direction}
        onChange={set}
      />
      <input
        aria-label="Filter graph edges"
        type="search"
        value={query}
        placeholder="Role, source, evidence or target"
        onChange={(e) => filter(e.target.value)}
      />
      <b>{c.cat.get(id).label}</b>
      {node(id, 1)}
      <small>
        Expand up to five steps. Repeated records link to the same asset.
      </small>
    </>
  );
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
  const at = path.at(-1)!,
    row = list.find((x) => x.offset === at);
  if (!row) return <p>Unresolved command address {hex(at)}.</p>;
  return (
    <div className="record-card">
      <div className="control-row">
        {path.map((p, i) => (
          <Button key={i} onClick={() => step(path.slice(0, i + 1))}>
            {hex(p)}
          </Button>
        ))}
      </div>
      <strong>
        {row.meaning} · Operation {row.op}
      </strong>
      <p>{args(row)}</p>
      {row.branches?.map((b) => {
        const prev = path.indexOf(b.offset);
        const scenes = observed
          .filter((e) => e.from === at && e.to === b.offset)
          .map((e) => e.scene);
        return (
          <Button
            className={scenes.length ? "observed-branch" : ""}
            key={b.when}
            disabled={path.length >= 30 && prev < 0}
            onClick={() =>
              step(prev < 0 ? [...path, b.offset] : path.slice(0, prev + 1))
            }
          >
            {b.when} → {hex(b.offset)}{" "}
            {scenes.length > 0 && (
              <small>Observed · Scene {scenes.join(", ")}</small>
            )}{" "}
            {prev >= 0 ? "· Loop to step " + (prev + 1) : ""}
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
function args(row: Awaited<ReturnType<typeof commands>>[number]) {
  return row.args
    .map((v) =>
      typeof v === "object"
        ? v.mode + " " + v.value + (v.text ? " · " + v.text : "")
        : v,
    )
    .join(" · ");
}
export function Program({ row }: { row: Asset }) {
  const c = useStudio();
  const { value: list, error } = useResource(
    () => commands(row, readViewerBytes),
    [row],
  );
  const [filter, set] = useState(""),
    [root, select] = useState<number | null>(null);
  if (error) return <p className="warning-message">{error}</p>;
  if (!list) return <p>Reading commands…</p>;
  const build = c.testBuild,
    test = c.test;
  const edges =
    build &&
    test?.report?.trace_enabled &&
    test.package === build.sha256 &&
    build.source === c.cat.source &&
    build.project === c.project?.id &&
    row.kind === "program"
      ? test.report.branches.filter((e) => e.program === row.native)
      : [];
  const observed = observedBranches(row, list, edges);
  const stale = !test?.running || build?.revision !== c.revision;
  const rows = filter
    ? list.filter((x) =>
        JSON.stringify(x).toLowerCase().includes(filter.toLowerCase()),
      )
    : list;
  return (
    <>
      <h4>{row.label}</h4>
      <small>
        {row.id} · {list.length} records · Read only
      </small>
      {row.kind === "script" && (
        <p>
          The first four records of each track are headers. Times are native
          deltas. Text indices and other arguments retain their stored values.
        </p>
      )}
      {row.kind === "script" && row.texts?.length > 0 && (
        <details>
          <summary>Native text · {row.texts.length}</summary>
          {row.texts.map((v, i) => (
            <p key={i}>
              {i} · {displayText(v)}
            </p>
          ))}
        </details>
      )}
      {row.kind === "program" && row.scriptRequests?.length > 0 && (
        <details>
          <summary>Conditional script calls</summary>
          {c.cat
            .refs(row.id)
            .outgoing.filter((e) => e.offset !== undefined)
            .map((e, i) => (
              <AssetLink key={i} id={e.to}>
                {e.to} · {e.role}
              </AssetLink>
            ))}
        </details>
      )}
      {row.kind === "behavior" && (
        <p>
          Actor commands share this table. A requested motion does not prove
          that the actor played it.
        </p>
      )}
      {row.kind === "program" && (
        <>
          <div className="control-row">
            {row.entrypoints.map((p, i) => (
              <Button key={i} onClick={() => select(p)}>
                Entry {i} · {hex(p)}
              </Button>
            ))}
          </div>
          {edges.length > 0 && test && build && (
            <div className="record-card">
              <b>
                {stale ? "Stale trace" : "Live trace"} · r{build.revision} ·{" "}
                {test.report.version || c.runtime?.digest.slice(0, 12)}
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
            <Branches list={list} key={root} root={root} observed={observed} />
          )}
        </>
      )}
      {list.length > 10 && (
        <SearchInput
          placeholder="Operation, argument or evidence"
          aria-label="Filter commands"
          value={filter}
          onChange={(e) => set(e.target.value)}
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
                nativeEvent={row.id + "." + item.track + "." + item.position}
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
                  onClick={(e) => {
                    if (item.offset != null) select(item.offset);
                    e.currentTarget
                      .closest(".dialog-body,.inspector-content")
                      ?.scrollTo({ top: 0 });
                  }}
                >
                  Follow {item.branches.length === 1 ? "command" : "branches"}
                </Button>
              )}
          </div>
        )}
      />
    </>
  );
}
