import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Icon } from "../../components/Icon/Icon.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { WorkspaceTabs } from "../../components/WorkspaceTabs/WorkspaceTabs.tsx";
import { HistoryButtons } from "../ui/HistoryButtons.tsx";
import { modelViewer } from "../desktopViewer.ts";
import { spaces, textureId } from "../catalog.ts";
import { auditionEventAudio } from "../audio/auditionEventAudio.ts";

const workspaceIcons = [
  "Box",
  "Images",
  "AudioLines",
  "Map",
  "Package",
] as const;

export function StudioNavigation() {
  const c = useStudio(),
    t = c.tab,
    i = c.space,
    r = c.row,
    texture = t.texture,
    behavior =
      i === 0
        ? c.cat.refs(t.id).outgoing.find((e) => e.to.startsWith("behavior:"))
        : undefined;
  function toggle(key: "hideLeft" | "hideRight") {
    c.layout[key] = !c.layout[key];
    c.update();
  }
  return (
    <>
      <Toolbar className="workspace-navigation">
        <strong className="studio-brand">
          <Icon name="Boxes" />
          Conker Studio
        </strong>
        <nav aria-label="Workspaces">
          {spaces.map((s, j) => (
            <Button
              key={s}
              icon={workspaceIcons[j]}
              active={i === j}
              onClick={() => i !== j && c.navigate({ space: j })}
            >
              {s}
            </Button>
          ))}
        </nav>
        <span className="flexible-spacer" />
        {c.project && <HistoryButtons />}
        <Button
          icon="FolderOpen"
          className="project-button"
          active={c.dirty}
          onClick={() => c.projects.showRecentProjects()}
        >
          {c.project?.name || "Browsing ROM"}
          {c.dirty ? " · Unsaved" : c.readOnly ? " · Read only" : ""}
        </Button>
        <Button
          icon="Search"
          aria-label="Search"
          onClick={() => c.open("assets")}
        >
          Search
        </Button>
        {c.grant && (
          <Button
            className="agent-status"
            icon="Cable"
            active
            aria-label="MCP enabled"
            title="MCP enabled"
            onClick={() => c.open("mcp")}
          >
            <span>MCP enabled</span>
          </Button>
        )}
      </Toolbar>
      <Toolbar className="view-toolbar">
        <Button
          icon="ArrowLeft"
          aria-label="Back"
          title={
            c.navigation.history.back.length
              ? "Back to " + spaces[c.navigation.history.back.at(-1)!.space]
              : "No previous view"
          }
          disabled={!c.navigation.history.back.length}
          onClick={() => c.navigation.navigateHistory("back")}
        />
        <Button
          icon="ChevronRight"
          aria-label="Forward"
          disabled={!c.navigation.history.forward.length}
          onClick={() => c.navigation.navigateHistory("forward")}
        />
        <Button icon="Boxes" onClick={() => c.open("assets")}>
          Assets
        </Button>
        <WorkspaceTabs />
        <Button
          icon="Plus"
          aria-label="New view"
          onClick={() => c.navigate({ duplicate: true })}
        >
          View
        </Button>
        {c.tabs[i].length > 1 && (
          <Button
            icon="X"
            aria-label="Close view"
            onClick={() => c.navigation.closeTab()}
          />
        )}
        {c.newWindow && (
          <Button
            icon="ArrowUpRight"
            aria-label="Open in new window"
            title="Open in new window"
            onClick={() => c.newWindow()}
          />
        )}
        <span className="flexible-spacer" />
        {i === 0 && (
          <>
            <Button
              icon="Box"
              active={!!t.meshTemp}
              onClick={() => c.open("mesh")}
            >
              {t.meshTemp ? "Preview mesh" : "Mesh"}
            </Button>
            {c.session && (
              <Button
                icon="Layers"
                active={c.projectLayer}
                onClick={() => {
                  c.projectLayer = !c.projectLayer;
                  c.update();
                  modelViewer().draw();
                }}
              >
                Project on HD
              </Button>
            )}
            {texture && (
              <Button icon="Images" onClick={() => c.go(textureId(texture))}>
                Texture
              </Button>
            )}
            {behavior && (
              <Button onClick={() => c.go(behavior.to)}>Behavior</Button>
            )}
            {c.selected?.events?.some((e) => e.sound) && (
              <Button
                icon="Volume2"
                title="Audition base sounds at preview frames"
                active={c.audition === c.selected?.id}
                onClick={() => auditionEventAudio(c)}
              >
                Event audio
              </Button>
            )}
            {t.route && (
              <Button icon="Activity" onClick={() => c.open("events")}>
                Events · {c.selected?.events?.length || 0}
              </Button>
            )}
          </>
        )}
        {i === 1 && (
          <Button icon="Layers" onClick={() => c.open("packs")}>
            Packs
          </Button>
        )}
        {i === 1 && r && !r.hd && (
          <small
            title={
              r.hashes.length
                ? "No enabled pack matches this image"
                : "No verified RT64 key for this source image"
            }
          >
            Original · {r.hashes.length ? "No pack match" : "No pack key"}
          </small>
        )}
        {i === 1 && r && r.hashes.length > 0 && (
          <SegmentedControl
            values={[
              "Original",
              ...(r.hd ? ["Pack"] : []),
              ...(c.session ? ["Project"] : []),
              ...(t.temp ? ["Temporary"] : []),
              ...(r.hd || t.temp || c.edited[r.id] ? ["Compare"] : []),
            ]}
            value={
              t.layer === "Compare" && !r.hd && !t.temp && !c.edited[r.id]
                ? "Original"
                : t.layer === "HD"
                  ? r.hd
                    ? "Pack"
                    : "Original"
                  : t.layer
            }
            onChange={(layer) =>
              c.set({ layer: layer === "Pack" ? "HD" : layer, compare: null })
            }
          />
        )}
        {r && (
          <>
            <Button icon="Link" onClick={() => c.open("refs")}>
              References
            </Button>
            <Button
              icon="Lock"
              active={!!c.pin}
              onClick={() => {
                c.pin = c.pin ? null : (c.selected?.id ?? r.id);
                c.pinTab = "Metadata";
                c.update();
              }}
            >
              {c.pin ? "Unpin" : "Pin"}
            </Button>
          </>
        )}
        {i !== 0 && (
          <>
            <Button
              icon="Layers"
              title="Toggle library"
              aria-label="Toggle library"
              onClick={() => toggle("hideLeft")}
            />
            <Button
              icon="SlidersHorizontal"
              title="Toggle inspector"
              aria-label="Toggle inspector"
              onClick={() => toggle("hideRight")}
            />
          </>
        )}
      </Toolbar>
    </>
  );
}
