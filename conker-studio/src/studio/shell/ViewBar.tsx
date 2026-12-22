import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";
import { ModelPageSwitch } from "../models/ModelPageSwitch.tsx";
import { RelatedMenu } from "../models/RelatedMenu.tsx";
import { SceneModeSwitch } from "../scenes/SceneModeSwitch.tsx";
import { TextureLayerSwitch } from "../textures/TextureLayerSwitch.tsx";
import { WorkspaceTabs } from "./WorkspaceTabs.tsx";
import { modelViewer } from "../desktopViewer.ts";
import { spaces } from "../catalog.ts";
import { primaryKey } from "../shortcutLabels.ts";

/** The one bar above every workspace: where you are, then what you can do. */
export function ViewBar() {
  const studio = useStudio(),
    history = studio.navigation.history;
  const isModels = studio.space === 0;
  const ModeSwitch = [
    ModelPageSwitch,
    TextureLayerSwitch,
    null,
    SceneModeSwitch,
    null,
  ][studio.space];
  return (
    <Toolbar className="view-bar">
      <Button
        icon="ArrowLeft"
        aria-label="Back"
        title={
          history.back.length
            ? "Back to " + spaces[history.back.at(-1)!.space]
            : "No previous view"
        }
        disabled={!history.back.length}
        onClick={() => studio.navigation.navigateHistory("back")}
      />
      <Button
        icon="ChevronRight"
        aria-label="Forward"
        title={
          history.forward.length
            ? "Forward to " + spaces[history.forward.at(-1)!.space]
            : "No next view"
        }
        disabled={!history.forward.length}
        onClick={() => studio.navigation.navigateHistory("forward")}
      />
      {ModeSwitch && <ModeSwitch />}
      {studio.tabs[studio.space].length > 1 && <WorkspaceTabs />}
      <span className="flexible-spacer" />
      {isModels && (
        <>
          <RelatedMenu key={studio.tab.id} />
          <Button
            icon="Bookmark"
            aria-label="Saved views"
            title="Saved views"
            onClick={() => modelViewer().savedViews()}
          />
          <Button
            icon="Download"
            aria-label="Export"
            title={"Export model and textures · " + primaryKey + "E"}
            onClick={() => modelViewer().export()}
          >
            <span>Export</span>
          </Button>
        </>
      )}
      {studio.space === 1 && (
        <Button
          icon="Layers"
          aria-label="Packs"
          title="Texture packs"
          onClick={() => studio.open("packs")}
        >
          <span>Packs</span>
        </Button>
      )}
      <Button
        icon="Search"
        aria-label="Search"
        title={"Search all assets · " + primaryKey + "K"}
        onClick={() => studio.open("assets")}
      >
        <span>
          Search <kbd>{primaryKey}K</kbd>
        </span>
      </Button>
    </Toolbar>
  );
}
