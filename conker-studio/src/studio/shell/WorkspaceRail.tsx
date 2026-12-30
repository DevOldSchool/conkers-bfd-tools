import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { spaces } from "../catalog.ts";
import { primaryKey } from "../shortcutLabels.ts";

const workspaceIcons = [
  "Box",
  "Images",
  "AudioLines",
  "Map",
  "Film",
  "FileCode2",
  "Package",
] as const;
// The rail is narrow. The full name stays in the tooltip and for screen readers.
const shortNames: Record<string, string> = { "Mod Builder": "Builder" };

export function WorkspaceRail() {
  const studio = useStudio();
  const problems = studio.catalog.issues.length + studio.issues.length;
  return (
    <div className="workspace-rail">
      <nav aria-label="Workspaces">
        {spaces.map((space, index) => (
          <Button
            key={space}
            icon={workspaceIcons[index]}
            active={studio.space === index}
            aria-label={space}
            title={space + " · " + primaryKey + (index + 1)}
            onClick={() =>
              studio.space !== index && studio.navigate({ space: index })
            }
          >
            {shortNames[space] ?? space}
          </Button>
        ))}
      </nav>
      <span className="flexible-spacer" />
      {studio.test && (
        <Button
          icon="Play"
          active={studio.test.running}
          title={
            studio.test.running
              ? "Recomp playtest is running"
              : "Recomp playtest has ended"
          }
          onClick={() => studio.open("runtime")}
        >
          Playtest
        </Button>
      )}
      {studio.grant && (
        <Button
          icon="Cable"
          active
          title="Agent access is on"
          onClick={() => studio.open("mcp")}
        >
          Agent on
        </Button>
      )}
      {problems > 0 && (
        <Button
          icon="TriangleAlert"
          title="Open Problems & output"
          onClick={() => studio.open("issues")}
        >
          Problems <b>{problems > 99 ? "99+" : problems}</b>
        </Button>
      )}
    </div>
  );
}
