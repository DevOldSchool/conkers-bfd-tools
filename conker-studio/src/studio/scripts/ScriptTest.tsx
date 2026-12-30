import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import type { StudioController } from "../controller/StudioController.ts";
import { Button } from "../../components/Button/Button.tsx";
import { stopTest, tryScripts } from "../runtime/runtime.ts";
import { TestDirections } from "../runtime/TestDirections.tsx";
import { isScriptEdit } from "./scriptPatch.ts";

const isEdited = (studio: StudioController, row: Asset) =>
  isScriptEdit(studio.edited[row.id]);

/** The latest test, if it ran this script. */
function testOf(studio: StudioController, row: Asset) {
  const { test, testBuild } = studio;
  const isTested =
    testBuild?.project === studio.project?.id &&
    testBuild?.files.some((file) => file.id === row.id);
  return test && isTested ? { test, revision: testBuild!.revision } : null;
}

/** Tests run in the main window, for a script that is edited or still running. */
export const canTest = (studio: StudioController, row: Asset) =>
  !studio.panel &&
  !studio.secondary &&
  (isEdited(studio, row) || !!testOf(studio, row)?.test.running);

/** Starts the game with the edited scripts, or stops it again. */
export function TryButtons({ row }: { row: Asset }) {
  const studio = useStudio(),
    latest = testOf(studio, row),
    isRunning = !!studio.test?.running;
  const isCurrent = isRunning && latest?.revision === studio.revision;
  const stop = () => stopTest(studio);
  return (
    <>
      {/* One button for both, so that the keyboard stays on it. */}
      {(isCurrent || isEdited(studio, row)) && (
        <Button
          icon={isCurrent ? "X" : isRunning ? "RotateCw" : "Play"}
          primary={!isCurrent}
          disabled={!!studio.job}
          onClick={() => (isCurrent ? stop() : tryScripts(studio, row))}
        >
          {isCurrent
            ? "Stop playtest"
            : isRunning
              ? "Restart with changes"
              : "Try it in the game"}
        </Button>
      )}
      {isRunning && !isCurrent && (
        <Button icon="X" disabled={!!studio.job} onClick={stop}>
          Stop playtest
        </Button>
      )}
    </>
  );
}

function outcome(test: NonNullable<StudioController["test"]>) {
  if (test.report?.accepted === false)
    return "The game did not turn the mod on, so it is running without your changes.";
  if (test.running || test.exit === "Exited" || test.exit === "Stopped")
    return null;
  return test.exit === "Disconnected"
    ? "Studio lost contact with the game."
    : "The game stopped with an error. Your changes may have caused it.";
}

/** Says what the test is doing and where to see the script. */
export function TestStatus({ row }: { row: Asset }) {
  const studio = useStudio(),
    latest = testOf(studio, row);
  const problem = latest && outcome(latest.test);
  return (
    <div role="status" className="script-test">
      {studio.job && <p>{studio.job.label}…</p>}
      {!studio.job && problem && <p className="warning-message">{problem}</p>}
      {!studio.job && latest?.test.running && !problem && (
        <>
          <strong>
            {latest.revision === studio.revision
              ? "The game is running with your changes."
              : "The project has changed. The game still has the earlier version."}
          </strong>
          <TestDirections row={row} />
        </>
      )}
      {!studio.job && !studio.runtime && (
        <small>
          Trying it opens Conker Recomp with fresh saves and leaves your own
          alone. Studio asks for the app once each session.
        </small>
      )}
    </div>
  );
}
