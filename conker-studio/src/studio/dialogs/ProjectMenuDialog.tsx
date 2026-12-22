import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { modelViewer } from "../desktopViewer.ts";

const pathParts = (path: string) => path.split(/[\\/]/).filter(Boolean);
const fileName = (path: string) =>
  pathParts(path)
    .at(-1)
    ?.replace(/\.cstudio$/, "") ?? path;
// The nearest folder tells projects with the same name apart. The full path is
// in the tooltip.
const folderName = (path: string) => {
  const folder = pathParts(path).at(-2);
  return folder ? "In " + folder : "";
};

export function ProjectMenuDialog() {
  const studio = useStudio();
  return (
    <>
      <h3>{studio.project?.name || "Browsing ROM"}</h3>
      {studio.path && studio.project && <p>{studio.path}</p>}
      <div className="control-row">
        <Button icon="Plus" onClick={() => studio.switchProject("create")}>
          New project
        </Button>
        <Button icon="FolderOpen" onClick={() => studio.switchProject("open")}>
          Open…
        </Button>
        {studio.project && (
          <>
            <Button
              primary
              disabled={studio.readOnly || studio.busy}
              onClick={async () => {
                await studio.save();
                studio.open(null);
              }}
            >
              Save
            </Button>
            <Button onClick={() => studio.switchProject("copy")}>
              Save As…
            </Button>
            <Button onClick={() => studio.switchProject("close")}>
              Close project
            </Button>
          </>
        )}
      </div>
      {studio.project && (
        <Button
          disabled={studio.readOnly || studio.busy}
          onClick={() => studio.open("promote")}
        >
          Promote personal details…
        </Button>
      )}
      <h4>Recent projects</h4>
      {!studio.recentPaths?.length && <p>No recent projects</p>}
      {studio.recentPaths?.map((path, i) => (
        <Button
          className="navigation-link"
          key={path}
          title={path}
          onClick={() => studio.switchProject("loadRecent", i)}
        >
          <span>
            {fileName(path)}
            <small>{folderName(path)}</small>
          </span>
        </Button>
      ))}
      <h4>Read-only sources</h4>
      <PropertyRow label="US retail">{studio.catalog.source}</PropertyRow>
      <PropertyRow label="Pack">{studio.catalog.data.source}</PropertyRow>
      {studio.catalog.pack && (
        <PropertyRow label="Cache key">{studio.catalog.pack}</PropertyRow>
      )}
      <Button onClick={() => studio.open("packs")}>Texture packs…</Button>
      <Button
        onClick={() => {
          studio.open(null);
          modelViewer().library();
        }}
      >
        ROM & HD pack…
      </Button>
      <Button onClick={() => studio.open("mcp")}>Agent access (MCP)…</Button>
      <Button onClick={() => studio.open("layout")}>Settings</Button>
    </>
  );
}
