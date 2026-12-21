import { useStudio } from "../StudioContext.ts";
import { RecordDetails } from "./RecordDetails.tsx";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import type { Asset, Edge, Edit, Change } from "../types.ts";
import { ProjectReviews } from "./reviews.tsx";
import { Graph, Program } from "../scenes/programs.tsx";
import { motionHandlers } from "../scenes/logic.ts";
import { useState } from "react";
import { modelViewer } from "../desktopViewer.ts";
import { TextureTools } from "../textures/textures.tsx";
import { AudioInspector } from "../audio/AudioInspector.tsx";
import { SceneInspector } from "../scenes/SceneInspector.tsx";
import { BuildTools } from "../pack/builder.tsx";
import { coverage } from "../catalog.ts";
export function References({ id }: { id: string }) {
  const c = useStudio(),
    { incoming, outgoing } = c.cat.refs(id),
    [filter, set] = useState(""),
    [graph, toggle] = useState(false);
  function section(label: string, edges: Edge[], k: "from" | "to") {
    const rows = edges.filter((e) =>
      (e[k] + " " + e.role + " " + c.cat.records.get(e[k])?.label)
        .toLowerCase()
        .includes(filter.toLowerCase()),
    );
    return (
      <>
        <h4>
          {label} · {rows.length}
        </h4>
        <ExpandableList
          key={label + id + filter}
          rows={rows}
          empty="No indexed matches"
          render={(e, i) => (
            <AssetLink
              key={i}
              id={e[k]}
              time={k === "from" ? e.time : undefined}
              part={e.part}
            >
              <span>
                {c.cat.records.get(e[k])?.label || e[k]}
                <small>
                  {e.role} · {e.evidence}
                </small>
              </span>
            </AssetLink>
          )}
        />
      </>
    );
  }
  return (
    <>
      <Button active={graph} onClick={() => toggle(!graph)}>
        {graph ? "List view" : "Expand graph"}
      </Button>
      {graph ? (
        <Graph key={id} id={id} />
      ) : (
        <>
          <input
            type="search"
            placeholder="Filter references"
            aria-label="Filter references"
            value={filter}
            onChange={(e) => set(e.target.value)}
          />
          {section("Used by", incoming, "from")}
          {section("Uses", outgoing, "to")}
        </>
      )}
      <p>{coverage}</p>
    </>
  );
}
export function Events({ row }: { row: Asset }) {
  const c = useStudio();
  if (row.kind === "route")
    return (
      <>
        <h3>{row.label}</h3>
        <p>
          Table {row.table ?? "—"} · Logical {row.logical ?? "—"} · Pair{" "}
          {row.pair}
        </p>
        {(row.events || []).map((e) => (
          <div key={e.index} className="event-entry">
            <Button
              icon="Focus"
              onClick={() => {
                if (row === c.selected) {
                  c.open(null);
                  modelViewer().seek(e.time);
                } else c.navigate({ id: row.id, time: e.time });
              }}
            >
              Time {e.time} · {e.meaning}
            </Button>
            <PropertyRow label={"Operation " + e.op}>
              Argument {e.arg}
            </PropertyRow>
            {motionHandlers[e.op] && (
              <small>
                func_{motionHandlers[e.op]} ·{" "}
                {e.op === 90 ? "Unresolved callback" : "Stored event"}
              </small>
            )}
            {e.attachments?.map(({ prop, kind, entry, updater }, i) =>
              prop ? (
                <AssetLink key={i} id={prop}>
                  Prop {entry} · Kind {kind} · Updater {updater}
                </AssetLink>
              ) : (
                <small key={i}>Parent change</small>
              ),
            )}
            {e.target && (
              <AssetLink id={e.target}>Open sound {e.sound}</AssetLink>
            )}
          </div>
        ))}
        <p>
          {row.events.length
            ? "Stored actions only. Timing is shown in source units."
            : row.eventStatus === "unrouted"
              ? "Unrouted preview. No timed context."
              : row.eventStatus === "missing"
                ? "Missing route event data."
                : "The decoded event list is empty."}
        </p>
      </>
    );
  return (
    <>
      {row.file || row.handler || row.kind === "trigger" ? (
        <Program key={row.id} row={row} />
      ) : (
        <RecordDetails record={row} />
      )}
      <References id={row.id} />
    </>
  );
}
export function Changes() {
  const c = useStudio(),
    p = c.project,
    s = c.session;
  if (!p || !s)
    return <p>Browsing the ROM. Stage a change to create a project.</p>;
  const ids = [
    ...new Set([...Object.keys(p.edits), ...Object.keys(s.saved.edits)]),
  ];
  function desc(v: Edit | undefined) {
    return v?.points
      ? v.points.length + " vertex changes"
      : v?.trim
        ? "PCM · " +
          v.trim.join("–") +
          " · " +
          (v.loop ? "Loop " + v.loop.join("–") : "Once")
        : v?.members
          ? v.members.length + " members · " + v.position.join(", ")
          : !v
            ? "Original / HD"
            : v.png
              ? v.width + " × " + v.height + " · " + v.sha256.slice(0, 12)
              : JSON.stringify(v);
  }
  return (
    <>
      <h3>
        {p.name} · r{p.revision}
      </h3>
      <History />
      <ProjectReviews />
      {!ids.length && <p>No asset overrides.</p>}
      {ids.map((id) => {
        const before = s.saved.edits[id],
          now = p.edits[id],
          dirty = JSON.stringify(now) !== JSON.stringify(before);
        const r = c.cat.records.get(id) || {
          kind: "draft",
          id,
          label: id,
          w: 0,
          h: 0,
        };
        const configs = Object.keys(p.configs).filter((k) =>
          p.configs[k].inputs.includes(id),
        );
        const wasIn = Object.keys(s.saved.configs).filter((k) =>
          s.saved.configs[k].inputs.includes(id),
        );
        const undoRemoval: Change[] = [{ target: id, value: before || null }];
        // Restore the saved membership without reverting other configuration edits.
        if (!now && before?.png) {
          for (const [name, cfg] of Object.entries(p.configs)) {
            const included = wasIn.includes(name),
              contains = cfg.inputs.includes(id);
            if (included !== contains || (name === "Release" && !included))
              undoRemoval.push({
                target: "config:" + name,
                value: {
                  ...cfg,
                  inputs: included
                    ? [...new Set([...cfg.inputs, id])]
                    : cfg.inputs.filter((x) => x !== id),
                },
              });
          }
        }
        return (
          <section className="record-card" key={id}>
            <AssetLink id={id} />
            <PropertyRow label={dirty ? "Pending" : "Saved"}>
              {p.authors[id] || "User"} · Validated
            </PropertyRow>
            <PropertyRow label="Original">
              {r.kind === "model"
                ? "Original geometry"
                : r.kind === "draft"
                  ? "Project only"
                  : (now || before)?.kind === "audio"
                    ? c.cat.audioSource(id)?.frames + " frames"
                    : r.kind === "texture"
                      ? r.w + " × " + r.h
                      : JSON.stringify(
                          Object.fromEntries(
                            Object.entries(r).filter(([k]) =>
                              Object.hasOwn(now || before, k),
                            ),
                          ),
                        )}
            </PropertyRow>
            <PropertyRow label="Saved">{desc(before)}</PropertyRow>
            <PropertyRow label="Current">{desc(now)}</PropertyRow>
            <small>{c.cat.refs(id).incoming.length} indexed references</small>
            {now && configs.length > 0 && (
              <p className="warning-message">
                Removing this override also removes it from {configs.join(", ")}
                .
              </p>
            )}
            {!now && wasIn.length > 0 && (
              <p>
                Removed from {wasIn.join(", ")}. Revert restores the saved
                input.
              </p>
            )}
            <div className="control-row">
              {dirty && (
                <Button
                  disabled={c.panel || c.readOnly || c.busy}
                  onClick={() => c.edit("Revert " + r.label, undoRemoval)}
                >
                  Revert to saved
                </Button>
              )}
              {now && (
                <Button
                  disabled={c.panel || c.readOnly || c.busy}
                  onClick={() =>
                    c.edit("Remove " + r.label, [{ target: id, value: null }])
                  }
                >
                  Remove override
                </Button>
              )}
            </div>
          </section>
        );
      })}
      {JSON.stringify(p.configs) !== JSON.stringify(s.saved.configs) && (
        <p>Build configuration changes pending</p>
      )}
    </>
  );
}
export function History() {
  const c = useStudio();
  return (
    <div className="control-row">
      {(["undo", "redo"] as const).map((op, i) => {
        const tx = c.session?.[op].at(-1);
        return (
          <Button
            key={op}
            icon={i ? "Redo2" : "Undo2"}
            title={tx?.label || "No history"}
            disabled={!tx || c.panel || c.busy || c.readOnly}
            onClick={() => c.edit(op)}
          >
            {i ? "Redo" : "Undo"} {tx?.label}
          </Button>
        );
      })}
    </div>
  );
}
export function Inspector({ pinned = false }: { pinned?: boolean }) {
  const c = useStudio(),
    tab = c.tab,
    key = pinned ? c.pinTab : tab.inspector,
    r = pinned && c.pin ? c.cat.records.get(c.pin) : c.row,
    mode = pinned ? "Metadata" : "Properties";
  const Tools = [
    null,
    TextureTools,
    AudioInspector,
    SceneInspector,
    BuildTools,
  ][c.space];
  if (!r && c.space !== 4) return <p>Record unavailable</p>;
  return (
    <div className="inspector-content">
      {pinned && (
        <Toolbar>
          <strong>Pinned</strong>
          <span className="flexible-spacer" />
          {c.panel ? (
            <span>Read only</span>
          ) : (
            <>
              {c.newWindow && (
                <Button
                  onClick={async () => {
                    await c.newWindow(true);
                    c.pin = null;
                    c.update();
                  }}
                >
                  Detach
                </Button>
              )}
              <Button
                onClick={() => {
                  c.pin = null;
                  c.update();
                }}
              >
                Unpin
              </Button>
            </>
          )}
        </Toolbar>
      )}
      {r && (
        <div className="inspector-tabs">
          {[
            "Properties",
            "References",
            "Events",
            "Changes",
            "Metadata",
            "Validation",
          ].map((k) => (
            <Button
              key={k}
              active={k === (key || mode)}
              onClick={() => {
                if (pinned) {
                  c.pinTab = k;
                  c.update();
                } else c.set({ inspector: k });
              }}
            >
              {k}
            </Button>
          ))}
        </div>
      )}
      {pinned && r && <AssetLink id={r.id} />}
      {key === "References" && r ? (
        <References id={r.id} />
      ) : key === "Changes" ? (
        <Changes />
      ) : key === "Events" && r ? (
        <Events row={r} />
      ) : key === "Validation" && r ? (
        <>
          <p>
            {c.edited[r.id]
              ? "Validated project override"
              : "Unmodified source"}
          </p>
          <p>{coverage}</p>
        </>
      ) : (key === "Metadata" || pinned) && r ? (
        <>
          <RecordDetails record={{ ...r, ...c.edited[r.id] }} />
          <p>US · {c.cat.source}</p>
        </>
      ) : (
        Tools && <Tools key={r?.id + "|" + (r?.winner || "")} />
      )}
    </div>
  );
}
