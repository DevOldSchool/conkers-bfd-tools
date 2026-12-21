import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { modelViewer } from "../desktopViewer.ts";

export function ProjectMenuDialog() {
  const c = useStudio();
  return (
    <>
      <h3>{c.project?.name || "Browsing ROM"}</h3>
      {c.path && c.project && <p>{c.path}</p>}
      <div className="control-row">
        <Button icon="Plus" onClick={() => c.switchProject("create")}>
          New project
        </Button>
        <Button icon="FolderOpen" onClick={() => c.switchProject("open")}>
          Open…
        </Button>
        {c.project && (
          <>
            <Button
              primary
              disabled={c.readOnly || c.busy}
              onClick={async () => {
                await c.save();
                c.open(null);
              }}
            >
              Save
            </Button>
            <Button onClick={() => c.switchProject("copy")}>Save As…</Button>
            <Button onClick={() => c.switchProject("close")}>
              Close project
            </Button>
          </>
        )}
      </div>
      {c.project && (
        <Button
          disabled={c.readOnly || c.busy}
          onClick={() => c.open("promote")}
        >
          Promote personal details…
        </Button>
      )}
      <h4>Recent projects</h4>
      {!c.recentPaths?.length && <p>No recent projects</p>}
      {c.recentPaths?.map((p, i) => (
        <Button
          className="navigation-link"
          key={p}
          onClick={() => c.switchProject("loadRecent", i)}
        >
          {p}
        </Button>
      ))}
      <h4>Read-only sources</h4>
      <PropertyRow label="US retail">{c.cat.source}</PropertyRow>
      <PropertyRow label="Pack">{c.cat.data.source}</PropertyRow>
      {c.cat.pack && <PropertyRow label="Cache key">{c.cat.pack}</PropertyRow>}
      <Button onClick={() => c.open("packs")}>Texture packs…</Button>
      <Button
        onClick={() => {
          c.open(null);
          modelViewer().library();
        }}
      >
        ROM & HD pack…
      </Button>
      <Button onClick={() => c.open("layout")}>Settings</Button>
    </>
  );
}
