import type { CutsceneRecord } from "../types.ts";
import {
  captionStyles,
  channel,
  command,
  eventKind,
  trackKind,
  type StoredBinding,
  type StoredKey,
} from "./cutscene.ts";
import type { CutsceneLists } from "./cutsceneEdit.ts";
import type { StoredPoint } from "./cutscenePath.ts";
import { subtitleAction } from "./cutsceneSubtitles.ts";

/**
 * How a project tells the subtitles, pages, recordings and sounds that it adds
 * from those of the ROM. Each has a number, which is below 0 in a field that
 * the game does not read for that event (1502460C, 15029BB8, 150265CC). The ROM
 * has nothing below 0 there.
 */
export type NewPart = "subtitle" | "page" | "speech" | "sound" | "loop";

const VALUE = 2,
  ACTION = 3,
  OPTION = 4,
  LAST = 5;
/** Sounds with this action take another way through the mixer. */
const OTHER_WAY = 2;
export const loopAction = { start: 0, end: 1 };

interface Mark {
  part: NewPart;
  /** Which number of the record has it. */
  field: typeof VALUE | typeof ACTION | typeof OPTION | typeof LAST;
  /** The largest that the field can hold. */
  most: number;
}
const SMALL = 0x7f,
  LARGE = 0x7fff;

/** Where a record of a new part has its number. Others have no room for one. */
function markOf([kind, , , action]: CutsceneRecord): Mark | null {
  if (kind === eventKind.subtitle) {
    const isTurn =
      action !== subtitleAction.open && action !== subtitleAction.close;
    return isTurn
      ? { part: "page", field: VALUE, most: LARGE }
      : { part: "subtitle", field: LAST, most: LARGE };
  }
  if (kind === eventKind.speech && action === 0)
    return { part: "speech", field: OPTION, most: SMALL };
  if (kind === eventKind.sound && action !== OTHER_WAY)
    return { part: "sound", field: ACTION, most: SMALL };
  // Its start has no room, and goes by the end that it has to have.
  return kind === eventKind.loop && action === loopAction.end
    ? { part: "loop", field: LAST, most: LARGE }
    : null;
}

/** The number of a part that the project added, or null for any other. */
export function newNumber(record: CutsceneRecord) {
  const mark = markOf(record);
  return mark && record[mark.field] < 0 ? -record[mark.field] : null;
}
export function withNumber(record: CutsceneRecord, number: number) {
  const mark = markOf(record);
  if (!mark) return record;
  if (number > mark.most)
    throw Error(
      `A cutscene can have ${mark.most} new ones of this kind at most`,
    );
  return record.with(mark.field, -number) as CutsceneRecord;
}
export const newPartOf = (record: CutsceneRecord) =>
  markOf(record)?.part ?? null;
/** How many new ones there can be of the part that a record starts. */
export const mostNew = (record: CutsceneRecord) => markOf(record)?.most ?? 0;

/** A track for new subtitles, as most in the ROM are. It is at no place. */
export const newTrack = {
  binding: [trackKind.none, 0, 0, 0] as StoredBinding,
  path: [[0, 0, 0, 0]] as StoredPoint[],
};
/** Its values before it has any for a bubble. */
export const newTrackKeys: StoredKey[] = [[0, channel.progress, 0, 1]];
/** Whether a track is one of those, and has nothing on it. */
export const isSpareTrack = (
  { bindings, paths, events }: CutsceneLists,
  track: number,
) =>
  !events[track]?.length &&
  JSON.stringify([bindings[track], paths[track]]) ===
    JSON.stringify([newTrack.binding, newTrack.path]);

/** The texts that a subtitle or caption shows, by number. */
export const usedTexts = (events: CutsceneRecord[][]) =>
  new Set(
    events.flat().flatMap(([kind, , value, action, style, last]) => {
      if (action !== subtitleAction.open) return [];
      if (kind === eventKind.subtitle) return value;
      return kind === eventKind.command &&
        value === command.caption &&
        captionStyles.includes(style)
        ? last
        : [];
    }),
  );

/** Takes away new texts and tracks at the end that nothing uses any more. */
export function withoutUnused(
  stored: CutsceneLists,
  lists: CutsceneLists,
): CutsceneLists {
  const { texts, paths, bindings, keys, events } = lists,
    lastText = Math.max(...usedTexts(events), stored.texts.length - 1);
  let tracks = bindings.length;
  while (tracks > stored.bindings.length && isSpareTrack(lists, tracks - 1))
    tracks--;
  const lastKeys = keys.findLastIndex(
    (list, track) => track < tracks && list.length > 0,
  );
  return {
    ...lists,
    texts: texts.slice(0, lastText + 1),
    paths: paths.slice(0, tracks),
    bindings: bindings.slice(0, tracks),
    keys: keys
      .slice(0, Math.max(stored.keys.length, lastKeys + 1))
      .map((list, track) =>
        track >= tracks && track < bindings.length
          ? (stored.keys[track] ?? [])
          : list,
      ),
  };
}
