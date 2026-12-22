import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Icon } from "../../components/Icon/Icon.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";

export function StudioStatusBar() {
  const c = useStudio();
  return (
    <Toolbar className="status-bar">
      <span role="status">{c.job?.label || (!c.isError && c.message)}</span>
      <span role="alert" className="status-error">
        {c.isError && !c.job && (
          <>
            <Icon name="TriangleAlert" />
            <Button
              title={c.message + " · Open Problems & output"}
              onClick={() => c.open("issues")}
            >
              {c.message}
            </Button>
            {c.failedAction === "save" && !c.secondary && (
              <Button
                className="save-elsewhere"
                onClick={() => c.switchProject("copy")}
              >
                Save As…
              </Button>
            )}
            <Button
              icon="X"
              aria-label="Dismiss error"
              onClick={c.dismissMessage}
            />
          </>
        )}
      </span>
      {!c.job && !c.message && <span>US retail · {c.cat.data.source}</span>}
      <span className="flexible-spacer" />
      {c.test ? (
        <Button active={c.test.running} onClick={() => c.open("runtime")}>
          {c.test.running ? "Recomp live" : "Recomp stale"}
        </Button>
      ) : (
        <small>Offline</small>
      )}
      <Button onClick={() => c.open("commands")}>Commands</Button>
      <Button onClick={() => c.open("layout")}>Layout</Button>
      <Button onClick={() => c.open("changes")}>
        Project changes{c.project ? " · r" + c.revision : ""}
      </Button>
      <Button onClick={() => c.open("issues")}>
        Problems & output · {c.cat.issues.length + c.issues.length}
      </Button>
    </Toolbar>
  );
}
