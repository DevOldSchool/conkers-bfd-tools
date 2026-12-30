import type { StudioController } from "../controller/StudioController.ts";
import { readViewerBytes } from "../desktopViewer.ts";
import { readCutscene, type Cutscene } from "../scenes/cutscene.ts";
import { loadMusic, type Score } from "../scenes/cutsceneMusic.ts";
import { streamsOf } from "../scenes/cutsceneSpeech.ts";
import { readBubbles, type Bubble } from "../scenes/cutsceneSubtitles.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset, Project } from "../types.ts";
import { useResource } from "../useResource.ts";
import {
  timelineRows,
  type TimelineGroup,
  type TimelineRow,
} from "./timelineRows.ts";

export interface OpenCutscene {
  cutscene: Cutscene;
  scores: Map<number, Score>;
  bubbles: Bubble[];
}
export interface Timeline {
  project: Project | undefined;
  /** What tells one set of edits to the speech from another. */
  edits: string;
  groups: TimelineGroup[];
  rows: Map<string, TimelineRow>;
}

// The workspace and the side panel show the same cutscene.
const files = new WeakMap<Asset, Promise<OpenCutscene>>();
const timelines = new WeakMap<OpenCutscene, Timeline>();

async function load(
  { catalog }: StudioController,
  script: Asset,
): Promise<OpenCutscene> {
  const bytes = await readViewerBytes(script.file),
    { cutscene, scores } = await loadMusic(
      readCutscene(script, JSON.parse(new TextDecoder().decode(bytes))),
      script,
      catalog.records,
      readViewerBytes,
    );
  return { cutscene, scores, bubbles: readBubbles(cutscene, script.texts) };
}

/** Reads a cutscene once. It is read again if that fails. */
export function useCutscene(script: Asset) {
  const studio = useStudio();
  return useResource(() => {
    let file = files.get(script);
    if (!file) {
      file = load(studio, script);
      files.set(script, file);
      file.catch(() => files.delete(script));
    }
    return file;
  }, [script]);
}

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
  const edits = JSON.stringify(
      streamsOf(cutscene).map(
        (stream) => studio.edited["stream:" + stream]?.trim,
      ),
    ),
    groups = timelineRows(
      studio.catalog,
      script,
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
