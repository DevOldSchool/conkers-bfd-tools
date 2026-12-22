import { useStudio } from "../StudioContext.ts";
import { RecordDetails } from "../inspector/RecordDetails.tsx";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { TextureTools } from "../textures/TextureTools.tsx";
import { AudioInspector } from "../audio/AudioInspector.tsx";
import { SceneInspector } from "../scenes/SceneInspector.tsx";
import { BuildTools } from "../pack/BuildTools.tsx";
import { coverage } from "../catalog.ts";
import { References } from "../inspector/References.tsx";
import { Events } from "../inspector/Events.tsx";
import { Changes } from "../inspector/Changes.tsx";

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
