import { useStudio } from "../StudioContext.ts";
import { RecordDetails } from "../inspector/RecordDetails.tsx";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { TextureTools } from "../textures/TextureTools.tsx";
import { AudioInspector } from "../audio/AudioInspector.tsx";
import { SceneInspector } from "../scenes/SceneInspector.tsx";
import { CutsceneInspector } from "../cutscenes/CutsceneInspector.tsx";
import { BuildTools } from "../pack/BuildTools.tsx";
import { ScriptInspector } from "../scripts/ScriptInspector.tsx";
import { isScriptEdit } from "../scripts/scriptPatch.ts";
import type { Asset, Edit } from "../types.ts";
import {
  builderSpace,
  coverage,
  cutsceneSpace,
  scriptSpace,
} from "../catalog.ts";
import { References } from "../inspector/References.tsx";
import { Events } from "../inspector/Events.tsx";
import { Changes } from "../inspector/Changes.tsx";

/** A script edit has fields of its own, which would hide the record's. */
const editedRecord = (row: Asset, edit?: Edit) =>
  isScriptEdit(edit) ? row : { ...row, ...edit };

export function Inspector({ pinned = false }: { pinned?: boolean }) {
  const studio = useStudio(),
    tab = studio.tab,
    key = pinned ? studio.pinTab : tab.inspector,
    row =
      pinned && studio.pin
        ? studio.catalog.records.get(studio.pin)
        : studio.row,
    mode = pinned ? "Metadata" : "Properties";
  const Tools = [
    null,
    TextureTools,
    AudioInspector,
    SceneInspector,
    CutsceneInspector,
    ScriptInspector,
    BuildTools,
  ][studio.space];
  if (!row && studio.space !== builderSpace) return <p>Record unavailable</p>;
  return (
    <div className="inspector-content">
      {pinned && (
        <Toolbar>
          <strong>Pinned</strong>
          <span className="flexible-spacer" />
          {studio.panel ? (
            <span>Read only</span>
          ) : (
            <>
              {studio.newWindow && (
                <Button
                  onClick={async () => {
                    await studio.newWindow(true);
                    studio.pin = null;
                    studio.update();
                  }}
                >
                  Detach
                </Button>
              )}
              <Button onClick={() => studio.togglePin()}>Unpin</Button>
            </>
          )}
        </Toolbar>
      )}
      {row && (
        <div className="inspector-tabs">
          {[
            "Properties",
            "References",
            "Events",
            "Changes",
            "Metadata",
            "Validation",
          ]
            // These workspaces already show the commands.
            .filter(
              (name) =>
                pinned ||
                ![cutsceneSpace, scriptSpace].includes(studio.space) ||
                name !== "Events",
            )
            .map((name) => (
              <Button
                key={name}
                active={name === (key || mode)}
                onClick={() => {
                  if (pinned) {
                    studio.pinTab = name;
                    studio.update();
                  } else studio.set({ inspector: name });
                }}
              >
                {name}
              </Button>
            ))}
          {/* The pinned record covers this and has its own Unpin. */}
          {!pinned && !studio.pin && (
            <Button
              className="pin-button"
              icon="Lock"
              aria-label="Pin"
              title="Keep this record open beside others"
              onClick={() => studio.togglePin()}
            />
          )}
        </div>
      )}
      {pinned && row && <AssetLink id={row.id} />}
      {key === "References" && row ? (
        <References id={row.id} />
      ) : key === "Changes" ? (
        <Changes />
      ) : key === "Events" && row ? (
        <Events row={row} />
      ) : key === "Validation" && row ? (
        <>
          <p>
            {studio.edited[row.id]
              ? "Validated project override"
              : "Unmodified source"}
          </p>
          <p>{coverage}</p>
        </>
      ) : (key === "Metadata" || pinned) && row ? (
        <>
          <RecordDetails record={editedRecord(row, studio.edited[row.id])} />
          <p>US · {studio.catalog.source}</p>
        </>
      ) : (
        Tools && <Tools key={row?.id + "|" + (row?.winner || "")} />
      )}
    </div>
  );
}
