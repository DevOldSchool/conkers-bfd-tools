import { useStudio } from "../StudioContext.ts";
import { Button } from "../../components/Button/Button.tsx";
import { useState, type ReactElement } from "react";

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
          onSubmit={(e) => {
            e.preventDefault();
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
              onChange={(e) => set(e.target.value)}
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
            Recovery revision {prompt.snapshot?.revision} is available. The last
            saved version is unchanged.
          </p>
          <Button primary onClick={() => studio.answer(true)}>
            Recover snapshot
          </Button>
          <Button onClick={() => studio.answer(false)}>
            Open saved version
          </Button>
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
      {prompt.type !== "recover" && (
        <Button onClick={() => studio.answer(false)}>Cancel</Button>
      )}
    </>
  );
}
