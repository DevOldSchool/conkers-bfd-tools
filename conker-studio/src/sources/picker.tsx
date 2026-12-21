import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { select, readCatalog, type Sources, type Catalog } from "./catalog";
import "./sources.scss";
import { reading, clock } from "./progress";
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
    [error, setError] = useState(""),
    [stage, setStage] = useState("Looking for recomp files…");
  const [fresh, setFresh] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const meter = reading(stage, elapsed);
  async function load(pending?: Promise<Catalog>) {
    const begin = performance.now();
    setElapsed(0);

    setBusy(true);
    setError("");
    setStage("Checking US ROM…");
    const timer = setInterval(
      () =>
        invoke<string>("progress").then((s) => {
          if (s) setStage(s);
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
    } catch (e) {
      setError(String(e));
      setBusy(false);
    } finally {
      clearInterval(timer);
    }
  }
  async function pick(action: string) {
    try {
      const next = await select(action);
      setChoice(next);
      setError("");
    } catch (e) {
      setError(String(e));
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
  return (
    <section
      className="sourceShade"
      role="dialog"
      aria-modal="true"
      aria-label="ROM and HD pack"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <article className="sourceCard">
        <small>CONKER STUDIO</small>
        <h1>{busy ? "Opening library" : "ROM & HD pack"}</h1>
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
            <p>{choice.rom || "Choose a .z64, .v64 or .n64 file."}</p>
            <button className="soft" onClick={() => pick("rom")}>
              Choose ROM…
            </button>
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
            <label className="freshLoad">
              <input
                type="checkbox"
                checked={fresh}
                onChange={(e) => setFresh(e.target.checked)}
              />
              Load without cache
            </label>
            {fresh && (
              <p>
                Decode the ROM and texture pack again for this session. Your
                saved cache stays intact.
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            <footer>
              {change && (
                <button className="soft" onClick={() => finish(null)}>
                  Cancel
                </button>
              )}
              <button
                className="primary"
                disabled={!choice.rom || !(choice.pack || choice.original)}
                onClick={() => load()}
              >
                Open & remember
              </button>
            </footer>
          </>
        )}
      </article>
    </section>
  );
}
export async function showPicker(change: boolean, initial?: Initial) {
  const data = await new Promise<Catalog | null>((finish) =>
    app.render(<Picker initial={initial} change={change} finish={finish} />),
  );
  app.render(null);
  return data;
}
