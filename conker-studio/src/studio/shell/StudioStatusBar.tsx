import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Toolbar } from "../../components/Toolbar/Toolbar.tsx";

export function StudioStatusBar() {
  const c = useStudio();
  return (
    <Toolbar className="status-bar">
      <span>
        {c.job?.label || c.message || "US retail · " + c.cat.data.source}
      </span>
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
