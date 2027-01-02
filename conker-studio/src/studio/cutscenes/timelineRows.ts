import { displayText } from "../audio/dialogue.ts";
import {
  isAnimationChanged,
  isNeverPlayed,
  type AnimationTime,
} from "../scenes/animationTimes.ts";
import {
  animationLabel,
  characterAnimations,
  type AnimationCatalog,
} from "../scenes/characterAnimations.ts";
import {
  channel,
  eventKind,
  isPlaced,
  lookMode,
  shots,
  ticksPerSecond,
  trackKind,
  trackOf,
  valueAt,
  type Cutscene,
  type CutsceneEvent,
  type CutsceneTrack,
} from "../scenes/cutscene.ts";
import {
  eventLabel,
  eventsNotShown,
  trackLabel,
} from "../scenes/cutsceneEvents.ts";
import { isTurningPoint } from "../scenes/cutsceneKeys.ts";
import { cutsceneNames, type NamedRecord } from "../scenes/cutsceneLinks.ts";
import { readMusic, type Score } from "../scenes/cutsceneMusic.ts";
import {
  readSounds,
  repeats,
  soundRecord,
  waveEnd,
  type ClipEdit,
  type CutsceneSound,
} from "../scenes/cutsceneSounds.ts";
import {
  spokenParts,
  spokenSeconds,
  trimmedSeconds,
} from "../scenes/cutsceneSpeech.ts";
import type { Bubble } from "../scenes/cutsceneSubtitles.ts";
import type {
  CutsceneTimes,
  EventGroup,
  Moving,
} from "../scenes/cutsceneTimes.ts";
import { placeChannels, roundPlace } from "../scenes/subtitlePlaces.ts";
import type { Asset, Catalog, CutsceneEdit } from "../types.ts";

/** A key or an event, at its stored time. */
export interface TimelineEntry {
  time: number;
  text: string;
  isKey: boolean;
}
/** All that a row has at one time. */
export interface TimelineMark extends TimelineEntry {
  /** Whether Studio plays none of it. */
  isMissing: boolean;
  /** What dragging it moves. */
  moves?: Moving;
}
export interface TimelineBar {
  from: number;
  to: number;
  text?: string;
  /** What dragging it moves. */
  moves?: EventGroup | AnimationTime;
  /** What starts where it ends, if it lasts until then. */
  until?: AnimationTime;
}
export interface TimelineRow {
  id: string;
  name: string;
  /** The number that the game knows it by, or where a sound comes from. */
  detail?: string;
  /** The first part of the detail, if it tells rows with one name apart. */
  number?: string;
  /** What a model without a name looks like. */
  look?: string;
  /** Its record, if it has one. */
  asset?: string;
  /** What to pick out in the 3D view. */
  tracks: number[];
  subtitle?: Bubble;
  /** Whether the project changes it. */
  isEdited?: boolean;
  /** The subtitle, or each time that the recording or sound plays. */
  groups: EventGroup[];
  bars: TimelineBar[];
  marks: TimelineMark[];
  entries: TimelineEntry[];
}
export interface TimelineGroup {
  title: string;
  rows: TimelineRow[];
}

const placeKey = ({ track, position }: { track: number; position: number }) =>
  `${track}:${position}`;
const at = ({ track, position }: Bubble) => ({ track: track.index, position });
export const trackRow = (track: number) => "track:" + track;
/** By the ID of the event that opens it. */
export const subtitleRow = (id: string) => "subtitle:" + id;
/** By the number of what plays. */
export const playedRow = (part: "speech" | "sound" | "music", value: number) =>
  `${part}:${value}`;

/** How many things a mark names before it only counts them. */
const NAMED = 4;
const channelNames: Record<number, string> = {
  [channel.headRoll]: "head roll",
  [channel.headPitch]: "head pitch",
  [channel.headYaw]: "head yaw",
  [channel.scaleZ]: "depth",
  [channel.scaleY]: "height",
  [channel.scaleX]: "width",
  [channel.roll]: "roll",
  [channel.yaw]: "yaw",
  [channel.pitch]: "pitch",
  [channel.zoom]: "zoom",
  [channel.progress]: "place on its path",
  [channel.height]: "added height",
  [channel.zoomY]: "zoom down",
  [channel.zoomX]: "zoom across",
};
/** What some channels do to a bubble. */
const bubbleChannels: Record<number, string> = {
  [channel.pitch]: "place across",
  [channel.yaw]: "place up",
  [channel.roll]: "lean",
};
const effectKinds = [eventKind.sound, eventKind.loop];
/** These have rows of their own, whatever track they are on. */
const ownRows = [
  eventKind.cut,
  eventKind.speech,
  eventKind.music,
  ...effectKinds,
];

function keysOf(
  { values }: CutsceneTrack,
  names: Record<number, string>,
): TimelineEntry[] {
  const channels = Map.groupBy(
    [...values.values()].flat().filter(isTurningPoint),
    ([time]) => time,
  );
  return [...channels]
    .sort(([a], [b]) => a - b)
    .map(([time, keys]) => ({
      time,
      text:
        "Key: " +
        keys
          .map(([, id]) => names[id] ?? channelNames[id] ?? `value ${id}`)
          .join(", "),
      isKey: true,
    }));
}

/**
 * One row for each camera, character, object, subtitle, recording, tune and
 * sound effect of a cutscene. Every event is on a row or is a cut. What can be
 * changed comes before the rest.
 */
export function timelineRows(
  catalog: AnimationCatalog,
  script: Asset,
  {
    cutscene,
    scores,
    times,
  }: {
    cutscene: Cutscene;
    scores: Map<number, Score>;
    times: Pick<CutsceneTimes, "groups" | "animations">;
  },
  bubbles: Bubble[],
  /** What the project changes. */
  edited: Record<string, ClipEdit>,
): TimelineGroup[] {
  const { tracks, events, start, length } = cutscene,
    names = cutsceneNames(catalog, script),
    missing = new Set(eventsNotShown(cutscene)),
    /** Those that the script does not have. Music starts some speech too. */
    added = (event: CutsceneEvent) => event.position === Infinity;
  const inside = (time: number) => Math.max(start, Math.min(time, length));
  const byFirst = new Map(
      times.groups.map((group) => [placeKey(group.events[0]), group]),
    ),
    byEvent = new Map<string, Moving>([
      ...times.groups.flatMap((group) =>
        group.events.map((event): [string, Moving] => [
          placeKey(event),
          group.events.length === 1 ? group : event,
        ]),
      ),
      ...times.animations.map((one): [string, Moving] => [placeKey(one), one]),
    ]);

  function marksOf(
    entries: (TimelineEntry & { event?: CutsceneEvent })[],
  ): TimelineMark[] {
    // What is stored after the end never happens. The lists of a row have it.
    const reached = entries.filter(({ time }) => time <= length);
    return [...Map.groupBy(reached, ({ time }) => inside(time))]
      .sort(([a], [b]) => a - b)
      .map(([time, all]) => {
        const texts = all.map(({ text }) => text),
          more = texts.length - NAMED,
          movable = all.flatMap(
            ({ event }) => (event && byEvent.get(placeKey(event))) ?? [],
          );
        return {
          time,
          text:
            texts.slice(0, NAMED).join(" · ") +
            (more > 0 ? ` · ${more} more` : ""),
          isKey: all.every(({ isKey }) => isKey),
          isMissing: all.every(({ event }) => event && missing.has(event)),
          // With more than one, it is not clear which is meant.
          moves: movable.length === 1 ? movable[0] : undefined,
        };
      });
  }
  function row(
    fields: Omit<TimelineRow, "bars" | "marks" | "entries" | "groups"> & {
      bars?: TimelineBar[];
    },
    own: CutsceneEvent[] = [],
    keys: TimelineEntry[] = [],
  ): TimelineRow {
    const entries = [
      ...keys,
      ...own.map((event) => ({
        time: event.time,
        text:
          eventLabel(event, script.texts) +
          (missing.has(event) ? " (Studio does not show it)" : ""),
        isKey: false,
        event,
      })),
    ].sort((a, b) => a.time - b.time);
    const bars = (fields.bars ?? [])
      .map((bar) => ({ ...bar, from: inside(bar.from), to: inside(bar.to) }))
      .filter(({ from, to }) => to > from);
    return {
      ...fields,
      bars,
      groups: own.flatMap((event) => byFirst.get(placeKey(event)) ?? []),
      marks: marksOf(entries),
      entries: entries.map(({ time, text, isKey }) => ({ time, text, isKey })),
    };
  }

  /** The characters and objects that some events happen to. */
  const sourcesOf = (own: CutsceneEvent[]) =>
    [...new Set(own.map(({ track }) => track))].filter((track) =>
      ([trackKind.actor, trackKind.prop] as number[]).includes(
        tracks[track]?.kind,
      ),
    );
  function sourceNames(sources: number[]) {
    const [first, ...others] = new Set(
      sources.map((track) => trackFields(tracks[track], track).name),
    );
    return first && first + (others.length ? ` +${others.length}` : "");
  }
  /** A row for each value of the events of some kinds. */
  function played(
    prefix: "speech" | "sound" | "music",
    kinds: number[],
    name: (value: number) => NamedRecord,
    bars: Map<number, TimelineBar[]>,
  ) {
    const byValue = Map.groupBy(
      events.filter(({ kind }) => kinds.includes(kind)),
      ({ value }) => value,
    );
    // Music can play that no event names.
    for (const value of bars.keys())
      if (!byValue.has(value)) byValue.set(value, []);
    return [...byValue]
      .map(([value, own]) => {
        const { id, name: text } = name(value),
          sources = sourcesOf(own),
          isNumbered = text.split(" ").includes(String(value));
        return row(
          {
            id: playedRow(prefix, value),
            name: text,
            detail: isNumbered ? sourceNames(sources) : String(value),
            asset: id,
            tracks: sources,
            bars: bars.get(value),
          },
          own.filter((event) => !added(event)),
        );
      })
      .sort((a, b) => firstTime(a) - firstTime(b));
  }
  const firstTime = ({ bars, marks }: TimelineRow) =>
    Math.min(bars[0]?.from ?? Infinity, marks[0]?.time ?? Infinity);

  const spoken = spokenParts(cutscene, spokenSeconds(catalog.records, edited)),
    speech = Map.groupBy(spoken, ({ stream }) => stream),
    tunes = readMusic(
      cutscene,
      script,
      catalog.records,
      scores,
      spoken,
    ).flatMap(({ sequence, from, volume, channels }) => {
      const isHeard = (level: number, at: number) =>
          level > 0 && channels.some((levels) => levels[at]),
        first = volume.findIndex(isHeard);
      if (first < 0) return [];
      return [
        {
          sequence,
          from: from + first,
          to: from + volume.findLastIndex(isHeard) + 1,
        },
      ];
    }),
    sounds = Map.groupBy(
      readSounds(cutscene, catalog.records),
      ({ number }) => number,
    );
  const mapBars = <T>(all: Map<number, T[]>, bar: (part: T) => TimelineBar) =>
    new Map([...all].map(([value, parts]) => [value, parts.map(bar)]));

  const eventsOf = Map.groupBy(
    events.filter(({ kind }) => !ownRows.includes(kind)),
    ({ track }) => track,
  );
  const onTracks = Map.groupBy(bubbles, ({ track }) => track);
  /** What is on a subtitle's track belongs to the last one that is open. */
  const byBubble = <T extends { time: number }>(
    partsOf: (track: CutsceneTrack) => T[],
  ) =>
    new Map(
      [...onTracks].flatMap(([track, all]) => [
        ...Map.groupBy(
          partsOf(track),
          ({ time }) =>
            all.findLast(({ from }) => from <= inside(time)) ?? all[0],
        ),
      ]),
    );
  const bubbleEvents = byBubble(({ index }) => eventsOf.get(index) ?? []),
    bubbleKeys = byBubble((track) => keysOf(track, bubbleChannels));
  const subtitles = bubbles.map((bubble) =>
    row(
      {
        // It stays the same whatever moves, comes or goes.
        id: subtitleRow(
          byFirst.get(placeKey(at(bubble)))?.events[0].id ??
            placeKey(at(bubble)),
        ),
        name: displayText(bubble.pages.join(" ")),
        tracks: [],
        subtitle: bubble,
        bars: [
          {
            from: bubble.from,
            to: bubble.until,
            moves: byFirst.get(placeKey(at(bubble))),
          },
        ],
      },
      bubbleEvents.get(bubble),
      bubbleKeys.get(bubble),
    ),
  );

  const hasBubbles = new Set(bubbles.map(({ track }) => track.index)),
    list = shots(cutscene);
  function trackFields(track: CutsceneTrack | undefined, index: number) {
    const label = trackLabel(track, index),
      follower = tracks.find(
        ({ kind, subject, target }) =>
          kind === trackKind.camera &&
          subject === lookMode.track &&
          target === index,
      ),
      isUsed =
        !track ||
        !isPlaced(track) ||
        ![trackKind.actor, trackKind.prop].includes(track.kind) ||
        trackOf(cutscene, track.kind, track.subject) === track,
      fieldsOf = ({ id, name, model, look }: NamedRecord) => ({
        name,
        asset: id,
        look,
        // The name of one without a name is its label.
        detail:
          [
            name === label ? model : label,
            !isUsed && "replaced by a later track",
          ]
            .filter(Boolean)
            .join(" · ") || undefined,
      });
    if (track?.kind === trackKind.actor) {
      const named = names.character(track.subject);
      return named
        ? fieldsOf(named)
        : { name: label, detail: "Not in this scene" };
    }
    if (track?.kind === trackKind.prop)
      return fieldsOf(names.object(track.subject));
    if (track?.kind !== trackKind.camera && follower)
      return {
        name: `What camera ${follower.index} looks at`,
        detail: label,
      };
    // It has no character or object, but effects can follow it.
    if (track?.kind === trackKind.none && isPlaced(track))
      return { name: `Moving point ${index}`, detail: label };
    return { name: label };
  }
  function animations({ index, subject }: CutsceneTrack): TimelineBar[] {
    const known = characterAnimations(catalog, script, subject);
    return times.animations
      .filter((one) => one.track === index && !isNeverPlayed(one))
      .map((one, i, all) => ({
        from: one.time,
        to: one.until,
        text: `Animation ${animationLabel(one.animation, known)}`,
        moves: one,
        until: all[i + 1],
      }));
  }
  const indexes = [
    ...new Set([...tracks.map(({ index }) => index), ...eventsOf.keys()]),
  ].filter((index) => !hasBubbles.has(index));
  const moving = indexes.flatMap((index) => {
    const track = tracks[index],
      own = eventsOf.get(index) ?? [];
    if (!own.length && !isPlaced(track)) return [];
    return [
      {
        kind: track?.kind,
        row: row(
          {
            id: trackRow(index),
            tracks: [index],
            ...trackFields(track, index),
            bars:
              track?.kind === trackKind.camera
                ? list.flatMap(({ track, from, to }, shot) =>
                    track === index
                      ? [{ from, to, text: `Shot ${shot + 1}` }]
                      : [],
                  )
                : track?.kind === trackKind.actor
                  ? animations(track)
                  : [],
          },
          own,
          track ? keysOf(track, {}) : [],
        ),
      },
    ];
  });
  const ofKind = (kind: number) =>
    moving.filter((each) => each.kind === kind).map(({ row }) => row);
  const named: number[] = [trackKind.camera, trackKind.actor, trackKind.prop];

  /** Whether the inspector can change something of a row. */
  function canChange({ tracks: [index], groups, id }: TimelineRow) {
    if (groups.length) return true;
    const track = tracks[index];
    if (!track || id !== trackRow(index)) return false;
    return track.kind === trackKind.camera
      ? track.points.length > 0
      : track.kind === trackKind.actor &&
          isPlaced(track) &&
          !!characterAnimations(catalog, script, track.subject);
  }

  return [
    { title: "Cameras", rows: ofKind(trackKind.camera) },
    { title: "Subtitles", rows: subtitles },
    {
      title: "Speech",
      rows: played(
        "speech",
        [eventKind.speech],
        names.speech,
        mapBars(speech, ({ begin, end, ...event }) => ({
          from: begin,
          to: end,
          moves: byFirst.get(placeKey(event)),
        })),
      ),
    },
    {
      title: "Sound effects",
      rows: played(
        "sound",
        effectKinds,
        names.effect,
        mapBars(sounds, (sound) => ({
          from: sound.from,
          to: soundEnd(sound, catalog.records, edited),
          moves: byFirst.get(placeKey(sound)),
        })),
      ),
    },
    // There can be many, and only their animations change.
    { title: "Characters", rows: ofKind(trackKind.actor) },
    { title: "Objects", rows: ofKind(trackKind.prop) },
    {
      title: "Music",
      rows: played(
        "music",
        [eventKind.music],
        names.music,
        mapBars(
          Map.groupBy(tunes, ({ sequence }) => sequence),
          ({ from, to }) => ({ from, to }),
        ),
      ),
    },
    {
      title: "Other",
      rows: moving
        .filter(({ kind }) => !named.includes(kind))
        .map(({ row }) => row),
    },
  ]
    .filter(({ rows }) => rows.length)
    .map(({ title, rows }) => ({
      title,
      rows: rows.toSorted((a, b) => +canChange(b) - +canChange(a)),
    }))
    .map(({ title, rows }) => {
      const numberOf = ({ detail }: TimelineRow) => detail?.split(" · ")[0],
        namesakes = Map.groupBy(rows, ({ name }) => name);
      return {
        title,
        rows: rows.map((row) => {
          const numbers = new Set(namesakes.get(row.name)!.map(numberOf));
          return numbers.size > 1 ? { ...row, number: numberOf(row) } : row;
        }),
      };
    });
}

/**
 * Marks the rows whose keys, events or words an edit changes. Their IDs are the
 * same without it. A key shows no value, so tracks also go by their lists, and
 * a label has no codes, so subtitles go by their pages and their place.
 */
export function markEdited(
  groups: TimelineGroup[],
  original: TimelineGroup[],
  { paths, keys, bindings }: CutsceneEdit,
  /** Some of them, and what ends their runs, can be after the end. */
  {
    animations,
    removedAnimations,
  }: Pick<CutsceneTimes, "animations" | "removedAnimations">,
): TimelineGroup[] {
  const before = new Map(
      original.flatMap(({ rows }) => rows.map((row) => [row.id, row])),
    ),
    tracks = new Set([
      ...[paths, keys, bindings].flatMap((lists) =>
        Object.keys(lists ?? {}).map((track) => trackRow(+track)),
      ),
      ...[...animations.filter(isAnimationChanged), ...removedAnimations].map(
        ({ track }) => trackRow(track),
      ),
    ]),
    contents = ({ entries, subtitle }: Partial<TimelineRow> = {}) =>
      JSON.stringify([
        // Its keys can be others that say the same, for one beside it.
        (entries ?? []).filter(({ isKey }) => !isKey || !subtitle),
        subtitle?.shape,
        subtitle?.pages,
        subtitle &&
          placeChannels.map((id) =>
            roundPlace(valueAt(subtitle.track, id, subtitle.from) ?? 0),
          ),
      ]);
  return groups.map(({ title, rows }) => ({
    title,
    rows: rows.map((row) => ({
      ...row,
      isEdited:
        tracks.has(row.id) || contents(row) !== contents(before.get(row.id)),
    })),
  }));
}

/** When a sound effect has faded or its wave ends, whichever is first. */
function soundEnd(
  sound: CutsceneSound,
  records: Catalog["records"],
  edited: Record<string, ClipEdit>,
) {
  const id = soundRecord(sound.number),
    record = records.get(id)!,
    edit = [edited["sound:" + sound.number], edited[id]].find(
      (edit) => edit?.trim,
    );
  if (sound.held || repeats(record, edit)) return sound.end;
  return Math.min(
    sound.end,
    waveEnd(sound, trimmedSeconds(record, edit?.trim)),
  );
}

/** Ticks between two times on the ruler, so that their labels stay apart. */
export function rulerStep(ticks: number, width: number) {
  const steps = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60].map(
    (seconds) => seconds * ticksPerSecond,
  );
  return (
    steps.find((step) => (step * width) / ticks >= LABEL_WIDTH) ?? steps.at(-1)!
  );
}
const LABEL_WIDTH = 64;
