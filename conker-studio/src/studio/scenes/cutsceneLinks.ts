import type { Asset, Catalog } from "../types.ts";
import { displayText, effectRecord } from "../audio/dialogue.ts";
import { characterModel } from "../scripts/behaviorNames.ts";
import { ACTOR, SCENE_OBJECT } from "../scripts/gameCalls.ts";
import { recordTitle, referenceNames } from "../scripts/referenceNames.ts";
import {
  eventKind,
  isPlaced,
  trackKind,
  type Cutscene,
  type CutsceneTrack,
} from "./cutscene.ts";

/** A record that a cutscene uses. */
export interface CutsceneUse {
  /** Missing if the catalog has no record of it. */
  id?: string;
  name: string;
  /** The first tick that it plays or moves. */
  time: number;
}
export interface CutsceneUses {
  title: string;
  rows: CutsceneUse[];
}
const STARTS = 0;

/** What a cutscene moves and plays, each once and in order of time. */
export function cutsceneUses(
  catalog: Pick<Catalog, "records" | "actors">,
  script: Asset,
  { tracks, events, start, length }: Cutscene,
): CutsceneUses[] {
  const { records, actors } = catalog,
    names = referenceNames(catalog, script);
  const inTime = (rows: CutsceneUse[]) =>
    rows
      .map((row) => ({
        ...row,
        time: Math.max(start, Math.min(row.time, length)),
      }))
      .sort((a, b) => a.time - b.time);

  /** The game keeps the last track of an actor or object. */
  const moved = (kind: number) => [
    ...new Map(
      tracks
        .filter((track) => track.kind === kind && isPlaced(track))
        .map((track) => [track.subject, track]),
    ).values(),
  ];
  const firstKey = ({ index, values }: CutsceneTrack) =>
    Math.min(
      ...[...values.values()].map(([key]) => key[0]),
      ...events.filter(({ track }) => track === index).map(({ time }) => time),
    );
  const characters = moved(trackKind.actor).flatMap((track) => {
    const actor = (actors[script.scene] ?? []).find(
      ({ id }) => id === track.subject,
    );
    if (!actor) return [];
    const [found] = names(ACTOR, track.subject, true),
      model = actor.body === null ? "" : "model:" + characterModel(actor.body);
    return [
      {
        id: found?.asset ?? (records.has(model) ? model : undefined),
        name:
          found?.text ??
          recordTitle(records, model) ??
          `character ${track.subject}`,
        time: firstKey(track),
      },
    ];
  });
  const objects = moved(trackKind.prop).map((track) => {
    const [found] = names(SCENE_OBJECT, track.subject);
    return {
      id: found?.asset,
      name: found?.text ?? `object ${track.subject}`,
      time: firstKey(track),
    };
  });

  /** Each value of the events of some kinds, from when it first starts. */
  function played(
    kinds: number[],
    name: (value: number) => Omit<CutsceneUse, "time">,
  ) {
    const first = new Map<number, number>();
    for (const { kind, value, time, arguments: args } of events) {
      // A single sound effect has no action.
      const starts = kind === eventKind.sound || args[0] === STARTS;
      if (kinds.includes(kind) && starts && !first.has(value))
        first.set(value, time);
    }
    return [...first].map(([value, time]) => ({ ...name(value), time }));
  }
  const known = (id: string) => (records.has(id) ? id : undefined);
  const speech = played([eventKind.speech], (stream) => {
      const id = "stream:" + stream,
        words = records
          .get(id)
          ?.playbacks?.filter((playback) => playback.script === script.id)
          .flatMap(({ lines }) => lines.map(({ text }) => text))
          .join(" ");
      return {
        id: known(id),
        name: words
          ? displayText(words)
          : (recordTitle(records, id) ?? `speech ${stream}`),
      };
    }),
    music = played([eventKind.music], (sequence) => {
      const id = "sequence:" + sequence;
      return {
        id: known(id),
        name: recordTitle(records, id) ?? `music ${sequence}`,
      };
    }),
    effects = played([eventKind.sound, eventKind.loop], (sound) => {
      const id = effectRecord(sound);
      return {
        id: known(id),
        name: records.get(id)?.review?.name ?? `Sound effect ${sound}`,
      };
    });
  return [
    { title: "Characters", rows: characters },
    { title: "Objects", rows: objects },
    { title: "Speech", rows: speech },
    { title: "Music", rows: music },
    { title: "Sound effects", rows: effects },
  ]
    .map(({ title, rows }) => ({ title, rows: inTime(rows) }))
    .filter(({ rows }) => rows.length);
}

/** The scripts that can lead to a cutscene and the one that follows it. */
export function cutsceneNeighbors(
  { records, refs }: Pick<Catalog, "records" | "refs">,
  script: Asset,
) {
  const next =
      script.next == null
        ? undefined
        : records.get(`script:${script.scene}:${script.next}`),
    before = new Set(
      refs(script.id)
        .incoming.map(({ from }) => records.get(from))
        .filter((row) => row?.kind === "program" || row?.kind === "script"),
    ) as Set<Asset>;
  return { next, before: [...before] };
}
