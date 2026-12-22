import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Icon } from "../../components/Icon/Icon.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";

export function StudioStatusBar() {
  const studio = useStudio();
  return (
    <Toolbar className="status-bar">
      <span role="status">
        {studio.job?.label || (!studio.isError && studio.message)}
      </span>
      <span role="alert" className="status-error">
        {studio.isError && !studio.job && (
          <>
            <Icon name="TriangleAlert" />
            <Button
              title={studio.message + " · Open Problems & output"}
              onClick={() => studio.open("issues")}
            >
              {studio.message}
            </Button>
            {studio.failedAction === "save" && !studio.secondary && (
              <Button
                className="save-elsewhere"
                onClick={() => studio.switchProject("copy")}
              >
                Save As…
              </Button>
            )}
            <Button
              icon="X"
              aria-label="Dismiss error"
              onClick={studio.dismissMessage}
            />
          </>
        )}
      </span>
      {!studio.job && !studio.message && (
        <span>US retail · {studio.catalog.data.source}</span>
      )}
      <span className="flexible-spacer" />
      {studio.test ? (
        <Button
          active={studio.test.running}
          onClick={() => studio.open("runtime")}
        >
          {studio.test.running ? "Recomp live" : "Recomp stale"}
        </Button>
      ) : (
        <small>Offline</small>
      )}
      <Button onClick={() => studio.open("commands")}>Commands</Button>
      <Button onClick={() => studio.open("layout")}>Layout</Button>
      <Button onClick={() => studio.open("changes")}>
        Project changes{studio.project ? " · r" + studio.revision : ""}
      </Button>
      <Button onClick={() => studio.open("issues")}>
        Problems & output ·{" "}
        {studio.catalog.issues.length + studio.issues.length}
      </Button>
    </Toolbar>
  );
}
