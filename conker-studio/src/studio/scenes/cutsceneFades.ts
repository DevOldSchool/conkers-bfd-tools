import {
  command,
  eventKind,
  type Cutscene,
  type CutsceneEvent,
} from "./cutscene.ts";

type Color = [red: number, green: number, blue: number];

/** The colors that a fade can have (gCutsceneFadeColors). */
const colors: { name: string; color: Color }[] = [
  { name: "black", color: [0, 0, 0] },
  { name: "white", color: [255, 255, 255] },
];
const colorOf = (index: number) => colors[index] ?? colors[0];

/** The first number of an event that starts a fade. Others only end one. */
const START = 0;
/** What the third number of a start says. All else is a fade from a color. */
const TO_COLOR = 0;

const isFade = ({ kind, value }: Pick<CutsceneEvent, "kind" | "value">) =>
  kind === eventKind.command && value === command.fade;
const isStart = ({ arguments: [action] }: CutsceneEvent) => action === START;

export const fadeLabel = ([action, color, way]: CutsceneEvent["arguments"]) =>
  action === START
    ? `Fade ${way === TO_COLOR ? "to" : "from"} ${colorOf(color).name}`
    : "End of fade";

export interface Fade {
  name: string;
  color: Color;
  /** How much of the picture it covers, from 0 to 1. */
  opacity: number;
}

/**
 * The color over the picture of a cutscene, also over its subtitles. Nothing
 * from before counts: no stored cutscene that follows one ending in a color
 * shows its picture without a fade of its own.
 */
export function fadeAt(
  { tracks, events, late, start, length }: Cutscene,
  time: number,
): Fade | null {
  // The game looks for the next event also among those after the end.
  const fades = [...events, ...late].filter(isFade);
  if (!fades.length) return null;
  let fade = { index: 0, isToColor: false, from: start, ticks: 0 };
  /** Does nothing if the last one went the same way and is over (1517EE40). */
  function begin(
    { arguments: [, index] }: CutsceneEvent,
    isToColor: boolean,
    from: number,
    ticks: number,
  ) {
    if (isToColor === fade.isToColor && from - fade.from >= fade.ticks) return;
    fade = { index, isToColor, from, ticks };
  }
  // A cutscene opens in the color that its first fade comes from (1501DAAC).
  let first = Infinity;
  for (const { index } of tracks) {
    const own = fades.find((event) => event.track === index && isStart(event));
    if (!own || own.time >= first) continue;
    first = own.time;
    begin(own, own.arguments[2] === 1, start, 0);
  }
  const due = fades
    .filter((event) => isStart(event) && event.time <= Math.min(time, length))
    // On one tick, the game runs the last one first (150241B4).
    .sort(
      (a, b) => a.time - b.time || b.track - a.track || b.position - a.position,
    );
  for (const event of due) {
    const next = fades.find(
      ({ track, position }) =>
        track === event.track && position > event.position,
    );
    begin(
      event,
      event.arguments[2] === TO_COLOR,
      // Those before the start all run on the first frame.
      Math.max(start, event.time),
      (next?.time ?? length) - event.time,
    );
  }
  const { ticks } = fade,
    part = ticks
      ? Math.min(255, Math.floor(((time - fade.from) * 255) / ticks)) / 255
      : 1,
    opacity = fade.isToColor ? part : 1 - part;
  return opacity > 0 ? { ...colorOf(fade.index), opacity } : null;
}
