import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { DraftList } from "../textures/DraftList.tsx";
import { VersionComparison } from "../textures/VersionComparison.tsx";
import { useState, type ReactElement } from "react";

const recoveryTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export function ProjectPrompt() {
  const studio = useStudio(),
    prompt = studio.prompt,
    [name, set] = useState("Untitled");
  if (!prompt) {
    return null;
  }

  const { textures = [], pictures } = prompt;
  let content: ReactElement,
    cancelLabel = "Cancel";
  switch (prompt.type) {
    case "leave":
      content = (
        <Button primary onClick={() => studio.answer(true)}>
          Close Studio
        </Button>
      );
      break;
    case "first":
      content = (
        <>
          <p>
            Keep your current selection and store changes separately from the
            ROM.
          </p>
          <Button primary onClick={() => studio.answer("create")}>
            Create project
          </Button>
          <Button onClick={() => studio.answer("open")}>Open project</Button>
        </>
      );
      break;
    case "name":
      content = (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) {
              studio.answer(name);
            }
          }}
        >
          <label>
            Project name
            <input
              maxLength={100}
              value={name}
              onChange={(event) => set(event.target.value)}
            />
          </label>
          <Button type="submit" primary disabled={!name.trim()}>
            Create
          </Button>
        </form>
      );
      break;
    case "recover":
      content = (
        <>
          <p>
            {prompt.snapshot?.name} has unsaved changes
            {prompt.modified
              ? " from " + recoveryTime.format(prompt.modified)
              : ""}
            . The last saved version is unchanged.
          </p>
          <Button primary onClick={() => studio.answer("recover")}>
            Recover unsaved changes
          </Button>
          <Button onClick={() => studio.answer("saved")}>
            Open saved version
          </Button>
          <p>
            If you open the saved version, the unsaved changes are kept in a
            separate file beside the project.
          </p>
        </>
      );
      break;
    case "drafts":
      cancelLabel = "Keep editing";
      content = (
        <>
          <p>These edits are not in a project yet.</p>
          <DraftList ids={textures} />
          <Button
            primary
            disabled={studio.readOnly}
            onClick={() => studio.answer("stage")}
          >
            Stage edits and close
          </Button>
          <Button onClick={() => studio.answer("discard")}>
            Discard edits and close
          </Button>
        </>
      );
      break;
    case "recoverDrafts":
      cancelLabel = "Decide later";
      content = (
        <>
          <p>
            Studio stopped with{" "}
            {textures.length === 1
              ? "1 unstaged texture edit"
              : `${textures.length} unstaged texture edits`}
            {prompt.modified
              ? ", last changed " + recoveryTime.format(prompt.modified)
              : ""}
            . Discarded edits cannot be recovered.
          </p>
          <DraftList ids={textures} pictures={pictures} />
          <Button primary onClick={() => studio.answer("recover")}>
            Recover edits
          </Button>
          <Button onClick={() => studio.answer("discard")}>
            Discard edits
          </Button>
        </>
      );
      break;
    case "replaceAgent":
      cancelLabel = "Keep editing";
      content = (
        <>
          <p>
            An agent changed{" "}
            {textures.length === 1 ? "this texture" : "these textures"} after
            you started editing. Staging replaces the agent’s version. Undo can
            bring it back.
          </p>
          <VersionComparison ids={textures} />
          <Button primary onClick={() => studio.answer(true)}>
            Stage my {textures.length === 1 ? "version" : "versions"}
          </Button>
        </>
      );
      break;
    case "discardDrafts":
      cancelLabel = prompt.cancelLabel ?? "Keep editing";
      content = (
        <>
          <p>
            These edits cannot be recovered. What the project already holds
            stays unchanged.
          </p>
          <DraftList ids={textures} pictures={pictures} />
          <Button onClick={() => studio.answer(true)}>Discard edits</Button>
        </>
      );
      break;
    case "unsaved":
      content = (
        <>
          <p>Save pending changes to {studio.project?.name} before leaving?</p>
          <Button primary onClick={() => studio.answer("save")}>
            Save
          </Button>
          <Button onClick={() => studio.answer("discard")}>Discard</Button>
        </>
      );
      break;
  }

  return (
    <>
      {(studio.closing || prompt.type === "unsaved") && studio.grant && (
        <p>Leaving ends the current MCP connection.</p>
      )}
      {studio.closing && studio.test?.running && (
        <p>
          The current playtest will stop and its temporary profile will be
          removed.
        </p>
      )}
      {content}
      <Button onClick={() => studio.answer(false)}>{cancelLabel}</Button>
    </>
  );
}
