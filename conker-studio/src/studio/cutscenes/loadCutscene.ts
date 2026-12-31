import { useRef } from "react";
import type { StudioController } from "../controller/StudioController.ts";
import { readViewerBytes } from "../desktopViewer.ts";
import { contentKey, type Cutscene } from "../scenes/cutscene.ts";
import {
  editedCutscene,
  loadCutsceneLists,
  withCutsceneEdit,
  type CutsceneLists,
} from "../scenes/cutsceneEdit.ts";
import { loadMusic, type Score } from "../scenes/cutsceneMusic.ts";
import { streamsOf } from "../scenes/cutsceneSpeech.ts";
import { readBubbles, type Bubble } from "../scenes/cutsceneSubtitles.ts";
import { cutsceneTimes, type CutsceneTimes } from "../scenes/cutsceneTimes.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset, CutsceneEdit, Project } from "../types.ts";
import { useResource } from "../useResource.ts";
import {
  timelineRows,
  type TimelineGroup,
  type TimelineRow,
} from "./timelineRows.ts";

export interface OpenCutscene {
  /** As the project has it. */
  cutscene: Cutscene;
  /** As the ROM has it. */
  stored: CutsceneLists;
  edit: CutsceneEdit | undefined;
  times: CutsceneTimes;
  scores: Map<number, Score>;
  bubbles: Bubble[];
  /** What its subtitles say in the project. */
  texts: string[];
}
export interface Timeline {
  project: Project | undefined;
  /** What tells one stage from another. A cut only changes the camera. */
  edits: string;
  groups: TimelineGroup[];
  rows: Map<string, TimelineRow>;
}

// The workspace and the side panel show the same cutscene.
const files = new WeakMap<
  Asset,
  { key: string; file: Promise<OpenCutscene> }
>();
const timelines = new WeakMap<OpenCutscene, Timeline>();

async function load(
  { catalog }: StudioController,
  script: Asset,
  edit: CutsceneEdit | undefined,
): Promise<OpenCutscene> {
  const stored = await loadCutsceneLists(script, readViewerBytes),
    { cutscene, scores } = await loadMusic(
      editedCutscene(script, stored, edit),
      script,
      catalog.records,
      readViewerBytes,
    ),
    { texts } = edit ? withCutsceneEdit(stored, edit) : stored;
  return {
    cutscene,
    stored,
    edit,
    times: cutsceneTimes(stored, edit),
    scores,
    bubbles: readBubbles(cutscene, texts),
    texts,
  };
}

/** Reads a cutscene once for each edit. It is read again if that fails. */
export function useCutscene(script: Asset) {
  const studio = useStudio(),
    edit = studio.edited[script.id] as CutsceneEdit | undefined,
    key = JSON.stringify(edit ?? null),
    before = useRef<{ script: Asset; value: OpenCutscene } | null>(null);
  const { value, error } = useResource(() => {
    const known = files.get(script);
    if (known?.key === key) return known.file;
    const opened = { key, file: load(studio, script, edit) };
    files.set(script, opened);
    opened.file.catch(() => {
      if (files.get(script) === opened) files.delete(script);
    });
    return opened.file;
  }, [script, key]);
  if (value) before.current = { script, value };
  // The one before an edit stays until the new one is there.
  const isBefore = !error && before.current?.script === script;
  return { value: isBefore ? before.current!.value : undefined, error };
}

/** What a cutscene has on its stage, and when. */
const stageKey = (
  { edited }: StudioController,
  script: Asset,
  { cutscene, edit }: OpenCutscene,
) =>
  JSON.stringify([
    // The same without an edit, so that the first cut to move is no exception.
    [edit?.keys, edit?.paths, edit?.bindings, edit?.texts],
    contentKey(cutscene),
    // The objects are where the cutscene before it leaves them.
    Object.entries(edited).filter(
      ([id, { kind }]) => kind === "cutscene" && id !== script.id,
    ),
  ]);

/** Its rows, with the names and recordings as the project has them. */
export function timelineOf(
  studio: StudioController,
  script: Asset,
  opened: OpenCutscene,
): Timeline {
  const { cutscene, bubbles } = opened,
    { project } = studio,
    known = timelines.get(opened);
  if (known && known.project === project) return known;
  const edits =
      JSON.stringify(
        streamsOf(cutscene).map(
          (stream) => studio.edited["stream:" + stream]?.trim,
        ),
      ) + stageKey(studio, script, opened),
    groups = timelineRows(
      studio.catalog,
      { ...script, texts: opened.texts },
      opened,
      bubbles,
      studio.edited,
    ),
    timeline = {
      project,
      edits,
      groups,
      rows: new Map(
        groups.flatMap(({ rows }) => rows.map((row) => [row.id, row] as const)),
      ),
    };
  timelines.set(opened, timeline);
  return timeline;
}
