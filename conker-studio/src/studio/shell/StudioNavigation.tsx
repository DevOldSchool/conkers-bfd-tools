import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Icon } from "../../components/Icon/Icon.tsx";
import { SegmentedControl } from "../../components/SegmentedControl/SegmentedControl.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { WorkspaceTabs } from "./WorkspaceTabs.tsx";
import { HistoryButtons } from "../../components/HistoryButtons/HistoryButtons.tsx";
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
  const studio = useStudio(),
    tab = studio.tab,
    i = studio.space,
    row = studio.row,
    texture = tab.texture,
    behavior =
      i === 0
        ? studio.catalog
            .refs(tab.id)
            .outgoing.find((edge) => edge.to.startsWith("behavior:"))
        : undefined;
  function toggle(key: "hideLeft" | "hideRight") {
    studio.layout[key] = !studio.layout[key];
    studio.update();
  }
  return (
    <>
      <Toolbar className="workspace-navigation">
        <strong className="studio-brand">
          <Icon name="Boxes" />
          Conker Studio
        </strong>
        <nav aria-label="Workspaces">
          {spaces.map((space, index) => (
            <Button
              key={space}
              icon={workspaceIcons[index]}
              active={i === index}
              onClick={() => i !== index && studio.navigate({ space: index })}
            >
              {space}
            </Button>
          ))}
        </nav>
        <span className="flexible-spacer" />
        {studio.project && <HistoryButtons />}
        <Button
          icon="FolderOpen"
          className="project-button"
          active={studio.dirty}
          onClick={() => studio.projects.showRecentProjects()}
        >
          {studio.project?.name || "Browsing ROM"}
          {studio.dirty ? " · Unsaved" : studio.readOnly ? " · Read only" : ""}
        </Button>
        <Button
          icon="Search"
          aria-label="Search"
          onClick={() => studio.open("assets")}
        >
          Search
        </Button>
        {studio.grant && (
          <Button
            className="agent-status"
            icon="Cable"
            active
            aria-label="MCP enabled"
            title="MCP enabled"
            onClick={() => studio.open("mcp")}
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
            studio.navigation.history.back.length
              ? "Back to " +
                spaces[studio.navigation.history.back.at(-1)!.space]
              : "No previous view"
          }
          disabled={!studio.navigation.history.back.length}
          onClick={() => studio.navigation.navigateHistory("back")}
        />
        <Button
          icon="ChevronRight"
          aria-label="Forward"
          disabled={!studio.navigation.history.forward.length}
          onClick={() => studio.navigation.navigateHistory("forward")}
        />
        <Button icon="Boxes" onClick={() => studio.open("assets")}>
          Assets
        </Button>
        <WorkspaceTabs />
        <Button
          icon="Plus"
          aria-label="New view"
          onClick={() => studio.navigate({ duplicate: true })}
        >
          View
        </Button>
        {studio.tabs[i].length > 1 && (
          <Button
            icon="X"
            aria-label="Close view"
            onClick={() => studio.navigation.closeTab()}
          />
        )}
        {studio.newWindow && (
          <Button
            icon="ArrowUpRight"
            aria-label="Open in new window"
            title="Open in new window"
            onClick={() => studio.newWindow()}
          />
        )}
        <span className="flexible-spacer" />
        {i === 0 && (
          <>
            <Button
              icon="Box"
              active={!!tab.meshTemp}
              onClick={() => studio.open("mesh")}
            >
              {tab.meshTemp ? "Preview mesh" : "Mesh"}
            </Button>
            {studio.session && (
              <Button
                icon="Layers"
                active={studio.projectLayer}
                onClick={() => {
                  studio.projectLayer = !studio.projectLayer;
                  studio.update();
                  modelViewer().draw();
                }}
              >
                Project on HD
              </Button>
            )}
            {texture && (
              <Button
                icon="Images"
                onClick={() => studio.go(textureId(texture))}
              >
                Texture
              </Button>
            )}
            {behavior && (
              <Button onClick={() => studio.go(behavior.to)}>Behavior</Button>
            )}
            {studio.selected?.events?.some((event) => event.sound) && (
              <Button
                icon="Volume2"
                title="Audition base sounds at preview frames"
                active={studio.audition === studio.selected?.id}
                onClick={() => auditionEventAudio(studio)}
              >
                Event audio
              </Button>
            )}
            {tab.route && (
              <Button icon="Activity" onClick={() => studio.open("events")}>
                Events · {studio.selected?.events?.length || 0}
              </Button>
            )}
          </>
        )}
        {i === 1 && (
          <Button icon="Layers" onClick={() => studio.open("packs")}>
            Packs
          </Button>
        )}
        {i === 1 && row && !row.hd && (
          <small
            title={
              row.hashes.length
                ? "No enabled pack matches this image"
                : "No verified RT64 key for this source image"
            }
          >
            Original · {row.hashes.length ? "No pack match" : "No pack key"}
          </small>
        )}
        {i === 1 && row && row.hashes.length > 0 && (
          <SegmentedControl
            values={[
              "Original",
              ...(row.hd ? ["Pack"] : []),
              ...(studio.session ? ["Project"] : []),
              ...(tab.temp ? ["Temporary"] : []),
              ...(row.hd || tab.temp || studio.edited[row.id]
                ? ["Compare"]
                : []),
            ]}
            value={
              tab.layer === "Compare" &&
              !row.hd &&
              !tab.temp &&
              !studio.edited[row.id]
                ? "Original"
                : tab.layer === "HD"
                  ? row.hd
                    ? "Pack"
                    : "Original"
                  : tab.layer
            }
            onChange={(layer) =>
              studio.set({
                layer: layer === "Pack" ? "HD" : layer,
                compare: null,
              })
            }
          />
        )}
        {row && (
          <>
            <Button icon="Link" onClick={() => studio.open("refs")}>
              References
            </Button>
            <Button
              icon="Lock"
              active={!!studio.pin}
              onClick={() => {
                studio.pin = studio.pin
                  ? null
                  : (studio.selected?.id ?? row.id);
                studio.pinTab = "Metadata";
                studio.update();
              }}
            >
              {studio.pin ? "Unpin" : "Pin"}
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
