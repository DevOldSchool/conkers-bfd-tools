import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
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

  let content: ReactElement;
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
      <Button onClick={() => studio.answer(false)}>Cancel</Button>
    </>
  );
}
