import { createRoot } from "react-dom/client";
import { useRef, useState } from "react";
import notices from "../../../src-tauri/THIRD-PARTY-NOTICES.txt?raw";
import { creditsTitle } from "./dialogTitles.ts";
import "./CreditsDialog.scss";

const source = notices
  .split("\n")
  .find((line) =>
    line.startsWith(
      "https://github.com/DevOldSchool/conkers-bfd-tools/releases/download/",
    ),
  );

// Help is available from the source picker, before the Studio controller exists.
export function showCredits() {
  if (document.querySelector(".studio-credits")) return;
  const dialog = document.createElement("dialog");
  dialog.className = "studio-credits";
  dialog.setAttribute("aria-labelledby", "credits-title");
  document.body.append(dialog);
  const root = createRoot(dialog);
  dialog.onclose = () => {
    root.unmount();
    dialog.remove();
  };
  root.render(<Credits close={() => dialog.close()} />);
  dialog.showModal();
}

function Credits({ close }: { close: () => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState("");
  async function copySource() {
    if (!source) return;
    try {
      await navigator.clipboard.writeText(source);
      setMessage("Copied");
    } catch {
      field.current?.select();
      setMessage("Link selected. Use your keyboard to copy.");
    }
  }
  return (
    <>
      <div className="credits-header">
        <h2 id="credits-title">{creditsTitle}</h2>
        <button onClick={close} autoFocus>
          Close
        </button>
      </div>
      <p>
        Conker Studio uses mpg123 for MPEG audio. The library and its use are
        covered by the GNU LGPL 2.1. Copyright © 1995–2020 Michael Hipp and
        others.
      </p>
      {source && (
        <>
          <label htmlFor="credits-source">Studio and mpg123 source code</label>
          <div className="credits-source">
            <textarea
              rows={2}
              spellCheck={false}
              id="credits-source"
              ref={field}
              value={source}
              readOnly
              onFocus={(event) => event.target.select()}
            />
            <button onClick={copySource}>Copy link</button>
          </div>
          <small role="status">
            {message ||
              "See conker-studio/MPG123.md in the archive for relinking instructions."}
          </small>
        </>
      )}
      <textarea
        className="license-text"
        aria-label="Third-party notices"
        readOnly
        value={notices}
      />
    </>
  );
}
