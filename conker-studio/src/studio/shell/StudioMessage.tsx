import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { Icon } from "../../components/Icon/Icon.tsx";
import { dialogTitles } from "../dialogs/dialogTitles.ts";
import { useMessagePosition } from "./useMessagePosition.ts";

/** Progress, results and errors, shown over the view only while they matter. */
export function StudioMessage() {
  const studio = useStudio(),
    { job, message, isError, messageLink, messageAction } = studio;
  const container = useMessagePosition();
  const isErrorShown = isError && !job;
  // Screen readers only announce changes inside regions that already exist.
  return (
    <div className="studio-message" ref={container}>
      <div role="status">
        {(job || (message && !isError)) && (
          <div className="message-card">
            <span>{job?.label || message}</span>
            {!job && messageLink && (
              <Button onClick={() => studio.open(messageLink)}>
                View {dialogTitles[messageLink].toLowerCase()}
              </Button>
            )}
            {!job && messageAction && (
              <Button icon={messageAction.icon} onClick={messageAction.run}>
                {messageAction.label}
              </Button>
            )}
          </div>
        )}
      </div>
      <div role="alert">
        {isErrorShown && (
          <div className="message-card">
            <Icon name="TriangleAlert" />
            <Button
              className="message-text"
              title="Open Problems & output"
              onClick={() => studio.open("issues")}
            >
              {message}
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
          </div>
        )}
      </div>
    </div>
  );
}
