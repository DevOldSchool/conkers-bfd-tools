import type { Asset, Catalog } from "../types.ts";
import { displayText, effectRecord } from "../audio/dialogue.ts";
import { characterModel } from "../scripts/behaviorNames.ts";
import { ACTOR, SCENE_OBJECT } from "../scripts/gameCalls.ts";
import {
  NO_MODEL,
  recordTitle,
  referenceNames,
} from "../scripts/referenceNames.ts";
import {
  eventKind,
  isPlaced,
  trackKind,
  type Cutscene,
  type CutsceneTrack,
} from "./cutscene.ts";

export interface NamedRecord {
  /** Missing if the catalog has no record of it. */
  id?: string;
  name: string;
  /** What is known of a model that has no name, and what it looks like. */
  model?: string;
  look?: string;
}
/** A record that a cutscene uses. */
export interface CutsceneUse extends NamedRecord {
  /** The first tick that it plays or moves. */
  time: number;
}
export interface CutsceneUses {
  title: string;
  rows: CutsceneUse[];
}
const STARTS = 0;
type Names = Pick<Catalog, "records" | "actors">;

/** What the numbers in a cutscene stand for. */
export function cutsceneNames(catalog: Names, script: Asset) {
  const { records, actors } = catalog,
    names = referenceNames(catalog, script);
  const known = (id: string) => (records.has(id) ? id : undefined);
  /** The name of a model, or what the timeline calls one that has none. */
  function modelName(key: string, unnamed: string, unknown?: string) {
    const id = "model:" + key,
      record = records.get(id),
      name = recordTitle(records, id);
    return record && name !== key
      ? { name: name! }
      : {
          name: unnamed,
          model: record ? key : unknown,
          look: record?.nameHint,
        };
  }
  return {
    /** Nothing if the scene has no such character. The game skips it. */
    character(subject: number): NamedRecord | null {
      const actor = (actors[script.scene] ?? []).find(
        ({ id }) => id === subject,
      );
      if (!actor) return null;
      const [found] = names(ACTOR, subject, true),
        { character, body } = actor,
        id =
          found?.asset ??
          (body === null ? undefined : known("model:" + characterModel(body))),
        unnamed = `Actor ${subject}`;
      if (character === null) {
        const name = found?.text ?? unnamed;
        return { id, name: name[0].toUpperCase() + name.slice(1) };
      }
      return character === NO_MODEL
        ? { id, name: unnamed, model: "No model" }
        : {
            id,
            ...modelName(
              characterModel(character),
              unnamed,
              `Character ${character}`,
            ),
          };
    },
    object(subject: number): NamedRecord {
      const [found] = names(SCENE_OBJECT, subject);
      return {
        id: found?.asset,
        ...modelName(
          records.get(found?.asset ?? "")?.model ?? "",
          `Object ${subject}`,
        ),
      };
    },
    /** Nothing for one that is no character or object. */
    ofTrack({ kind, subject }: Pick<CutsceneTrack, "kind" | "subject">) {
      if (kind === trackKind.actor) return this.character(subject);
      return kind === trackKind.prop ? this.object(subject) : null;
    },
    speech(stream: number): NamedRecord {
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
    },
    music(sequence: number): NamedRecord {
      const id = "sequence:" + sequence;
      return {
        id: known(id),
        name: recordTitle(records, id) ?? `music ${sequence}`,
      };
    },
    effect(sound: number): NamedRecord {
      const id = effectRecord(sound);
      return {
        id: known(id),
        name: records.get(id)?.review?.name ?? `Sound effect ${sound}`,
      };
    },
  };
}

/** What a cutscene moves and plays, each once and in order of time. */
export function cutsceneUses(
  catalog: Names,
  script: Asset,
  { tracks, events, start, length }: Cutscene,
): CutsceneUses[] {
  const names = cutsceneNames(catalog, script);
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
    const named = names.character(track.subject);
    return named ? [{ ...named, time: firstKey(track) }] : [];
  });
  const objects = moved(trackKind.prop).map((track) => ({
    ...names.object(track.subject),
    time: firstKey(track),
  }));

  /** Each value of the events of some kinds, from when it first starts. */
  function played(kinds: number[], name: (value: number) => NamedRecord) {
    const first = new Map<number, number>();
    for (const { kind, value, time, arguments: args } of events) {
      // A single sound effect has no action.
      const starts = kind === eventKind.sound || args[0] === STARTS;
      if (kinds.includes(kind) && starts && !first.has(value))
        first.set(value, time);
    }
    return [...first].map(([value, time]) => ({ ...name(value), time }));
  }
  return [
    { title: "Characters", rows: characters },
    { title: "Objects", rows: objects },
    { title: "Speech", rows: played([eventKind.speech], names.speech) },
    { title: "Music", rows: played([eventKind.music], names.music) },
    {
      title: "Sound effects",
      rows: played([eventKind.sound, eventKind.loop], names.effect),
    },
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
