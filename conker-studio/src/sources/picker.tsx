import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { select, readCatalog, type Sources, type Catalog } from "./catalog";
import "./sources.scss";
import { reading, clock } from "./progress";
// The .z64 byte order. Studio checks other formats after converting them.
const supportedRomHash = "4cbadd3c4e0729dec46af64ad018050eada4f47a";
type PickerField = "rom" | "textures" | "library";
interface PickerError {
  field: PickerField;
  message: string;
}
type Initial = { sources: Sources; pending?: Promise<Catalog> };
const app = createRoot(document.getElementById("launch")!);
function Picker({
  initial,
  finish,
  change,
}: {
  initial?: Initial;
  finish: (data: Catalog | null) => void;
  change: boolean;
}) {
  const [choice, setChoice] = useState<Sources>({
    rom: null,
    pack: null,
    original: false,
  });
  const [busy, setBusy] = useState(true),
    [error, setError] = useState<PickerError | null>(null),
    [stage, setStage] = useState("Looking for recomp files…");
  const [fresh, setFresh] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const meter = reading(stage, elapsed);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // A modal dialog keeps focus away from the workspace behind it.
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  // Each view replaces the controls of the last one, including the focused one.
  useLayoutEffect(() => heading.current!.focus(), [busy]);
  // The first launch has nothing to return to, and an import has its own
  // Cancel button, so Escape only closes the picker while changing sources.
  function dismiss() {
    if (change && !busy) finish(null);
  }
  async function load(pending?: Promise<Catalog>) {
    const begin = performance.now();
    setElapsed(0);

    setBusy(true);
    setError(null);
    setStage("Checking US ROM…");
    const timer = setInterval(
      () =>
        invoke<string>("progress").then((progress) => {
          if (progress) setStage(progress);
          setElapsed((performance.now() - begin) / 1000);
        }),
      200,
    );
    try {
      const result = await (pending ?? readCatalog(fresh));
      clearInterval(timer);
      setStage("100|100|Library ready");
      result.started = change ? begin : 0;
      finish(result);
    } catch (error) {
      setError({ field: "library", message: String(error) });
      setBusy(false);
    } finally {
      clearInterval(timer);
    }
  }
  async function pick(action: string) {
    try {
      const next = await select(action);
      setChoice(next);
      setError(null);
    } catch (error) {
      setError({
        field: action === "rom" ? "rom" : "textures",
        message: String(error),
      });
    }
    setBusy(false);
  }
  useEffect(() => {
    if (!initial) {
      pick("reset");
      return;
    }
    setChoice(initial.sources);
    if (initial.pending) load(initial.pending);
    else setBusy(false);
  }, []);
  const errorFor = (field: PickerField) =>
    error?.field === field && <p role="alert">{error.message}</p>;
  const missingSource = !choice.rom
    ? "Choose a US retail ROM to continue."
    : !(choice.pack || choice.original)
      ? "Choose an HD pack or Original only to continue."
      : "";
  return (
    <dialog
      className="sourceShade"
      ref={dialog}
      aria-label="ROM and HD pack"
      onKeyDown={(event) => {
        event.stopPropagation();
        // Browsers can close a dialog on a second Escape without asking.
        if (event.key === "Escape") {
          event.preventDefault();
          dismiss();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <article className="sourceCard">
        <small>CONKER STUDIO</small>
        <h1 ref={heading} tabIndex={-1}>
          {busy ? "Opening library" : "ROM & HD pack"}
        </h1>
        {busy ? (
          <>
            <div className="meterTop">
              <span role="status">{meter.stage}</span>
              <strong>{meter.percent}%</strong>
            </div>
            <div
              className="meter"
              role="progressbar"
              aria-label="Library progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={meter.percent}
            >
              <span style={{ width: meter.percent + "%" }} />
            </div>
            <div className="meterBottom">
              <span>{clock(elapsed)} elapsed</span>
              <span>{meter.eta}</span>
              <button
                className="soft"
                onClick={() => {
                  setStage("Cancelling…");
                  void invoke("cancel_import");
                }}
              >
                Cancel import
              </button>
            </div>
          </>
        ) : (
          <>
            <h3>US retail ROM</h3>
            <p>
              {choice.rom ||
                "Choose an unmodified .z64, .v64 or .n64 file. Other regions and patched ROMs are not supported."}
            </p>
            <button className="soft" onClick={() => pick("rom")}>
              Choose ROM…
            </button>
            {errorFor("rom")}
            {error?.field === "rom" && (
              <p>
                The supported .z64 file has SHA-1{" "}
                <code>{supportedRomHash}</code>
              </p>
            )}
            <h3>HD textures · Optional</h3>
            <p>
              {choice.original
                ? "Using original textures"
                : choice.pack ||
                  "Select an RT64 v5 pack or continue with original textures."}
            </p>
            <div>
              <button className="soft" onClick={() => pick("pack")}>
                Choose pack…
              </button>
              <button className="soft" onClick={() => pick("folder")}>
                Folder…
              </button>
              <button
                className="soft"
                aria-pressed={choice.original}
                onClick={() => pick("original")}
              >
                Original only
              </button>
            </div>
            {errorFor("textures")}
            <label className="freshLoad">
              <input
                type="checkbox"
                checked={fresh}
                onChange={(event) => setFresh(event.target.checked)}
              />
              Load without cache
            </label>
            {fresh && (
              <p>
                Decode the ROM and texture pack again for this session. Your
                saved cache stays intact.
              </p>
            )}
            {errorFor("library")}
            {missingSource && <p id="missingSource">{missingSource}</p>}
            <footer>
              {change && (
                <button className="soft" onClick={() => finish(null)}>
                  Cancel
                </button>
              )}
              <button
                className="primary"
                disabled={!!missingSource}
                aria-describedby={missingSource ? "missingSource" : undefined}
                onClick={() => load()}
              >
                Open & remember
              </button>
            </footer>
          </>
        )}
      </article>
    </dialog>
  );
}
export async function showPicker(change: boolean, initial?: Initial) {
  const data = await new Promise<Catalog | null>((finish) =>
    app.render(<Picker initial={initial} change={change} finish={finish} />),
  );
  app.render(null);
  return data;
}
