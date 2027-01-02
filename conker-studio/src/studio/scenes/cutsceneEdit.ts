import { requireThat } from "../catalog.ts";
import {
  applyRuns,
  equal,
  join,
  sum,
  type PatchRun,
  type ScriptPatch,
} from "../scripts/scriptPatch.ts";
import type { Asset, CutsceneEdit, CutsceneRecord } from "../types.ts";
import {
  captionStyles,
  command,
  eventKind,
  lookMode,
  readCutscene,
  trackKind,
  type Cutscene,
  type StoredBinding,
  type StoredCutscene,
  type StoredKey,
} from "./cutscene.ts";
import type { StoredPoint } from "./cutscenePath.ts";
import { jumpsNowhere, startsTune } from "./cutsceneMusic.ts";
import { PAGE_END } from "./cutsceneSubtitles.ts";
import { captionProblem, textProblem } from "./subtitleText.ts";

/** Everything a scene script stores, list by list. */
export interface CutsceneLists {
  paths: StoredPoint[][];
  bindings: StoredBinding[];
  keys: StoredKey[][];
  events: CutsceneRecord[][];
  texts: string[];
  /** What the project keeps of its cameras. It is no part of the script. */
  aims?: CutsceneEdit["aims"];
  /** What the project took away. It is no part of the script either. */
  removed?: CutsceneEdit["removed"];
}

const WORD = 8;
/** Offsets in a script mod are 16-bit numbers. */
const MAX_BYTES = 0xffff;
/** The game's own tables have this many places for each cutscene. */
export const MAX_LISTS = 30;
/** With more, the game can lose its place on a curve that turns back. */
const MAX_POINTS = 256;
/** More than any stored one. The largest has 706. */
const MAX_TEXT = 4096;
/** Studio renders each start and jump of music. The ROM has 3 at most. */
const MAX_TUNES = 100;
/** Studio compares events with each other. The ROM has 415 at most. */
const MAX_EVENTS = 2000;
export const LAST_TICK = 0x7fff;
/** The records that start each list of events. */
const headerKinds = [0, -1, -2, -3];
export const HEADERS = headerKinds.length;
const END = 1;
export const LENGTH = 2;
export const NO_LENGTH = -9999;
const LAST_CHANNEL = 14;
/** The game keeps the place of a look event in a byte, and 255 is none. */
const LAST_LOOK_RECORD = 254;
const LAST_LOOK = 15;

type Range = [min: number, max: number];
const byte: Range = [0, 0xff];
const signedByte: Range = [-0x80, 0x7f];
const half: Range = [0, 0xffff];
const signedHalf: Range = [-0x8000, 0x7fff];
/** What each number of a record can hold. A key's value is not a whole one. */
const ranges = {
  events: [signedByte, byte, signedHalf, signedByte, signedByte, signedHalf],
  keys: [signedHalf, [0, LAST_CHANNEL], null, byte],
  paths: [signedHalf, signedHalf, signedHalf, half],
  bindings: [half, byte, signedByte, signedHalf],
} satisfies Record<string, (Range | null)[]>;
const listNames = {
  events: "event list",
  keys: "value list",
  paths: "path",
  bindings: "binding",
  texts: "text",
};
type ListName = keyof typeof listNames;
const fields = Object.keys(listNames) as ListName[];

export async function loadCutsceneLists(
  { file, tracks, texts }: Pick<Asset, "file" | "tracks" | "texts">,
  read: (key: string) => Promise<Uint8Array>,
): Promise<CutsceneLists> {
  const [stored, bindings, paths, keys]: StoredCutscene = JSON.parse(
    new TextDecoder().decode(await read(file)),
  );
  const events = Array.from({ length: tracks }, (): CutsceneRecord[] => []);
  for (const [track, , ...record] of stored) events[track].push(record);
  return { paths, bindings, keys, events, texts };
}

/** The script with the lists that the project replaces. */
export function withCutsceneEdit(
  lists: CutsceneLists,
  edit: CutsceneEdit,
): CutsceneLists {
  const changed = { ...lists };
  if (edit.aims) changed.aims = edit.aims;
  if (edit.removed) changed.removed = edit.removed;
  for (const field of fields)
    Object.assign(changed, {
      [field]: Object.assign([...lists[field]], edit[field]),
    });
  return changed;
}

/** What a list of events starts with, if it also sets the length. */
export const headersFor = (length: number): CutsceneRecord[] =>
  headerKinds.map((kind, i) => [
    kind,
    0,
    i === END || i === LENGTH ? length : 0,
    0,
    0,
    0,
  ]);

/** How long a script runs in 1/60 s, as the game works it out (1501CE54). */
export function cutsceneLength({ paths, keys, events }: CutsceneLists) {
  const override = events[0]?.[LENGTH]?.[2] ?? NO_LENGTH;
  if (override !== NO_LENGTH) return override;
  const longest = (ends: (number | undefined)[]) =>
    Math.max(0, ...ends.map((end, i) => (paths[i]?.length ? (end ?? 0) : 0)));
  return (
    longest(events.map((list) => list[END]?.[2])) ||
    longest(keys.map((list) => list.at(-1)?.[0]))
  );
}

/** When it starts. The last track that says so wins, or else it is at 0. */
export function cutsceneStart({ events }: CutsceneLists) {
  let start = 0;
  for (const list of events) {
    let time = list[0]?.[2] ?? 0;
    for (const [kind, delay, value] of list.slice(HEADERS)) {
      if (kind === eventKind.time && delay === 0) time = value;
      if (kind === eventKind.command && value === command.start) {
        start = time;
        break;
      }
      time += delay;
    }
  }
  return start;
}

/** The cutscene as the project has it. */
export function editedCutscene(
  row: Pick<Asset, "length" | "start">,
  stored: CutsceneLists,
  edit?: CutsceneEdit,
): Cutscene {
  const lists = edit ? withCutsceneEdit(stored, edit) : stored,
    { bindings, paths, keys, events } = lists;
  return readCutscene(
    edit ? { length: cutsceneLength(lists), start: cutsceneStart(lists) } : row,
    [
      events.flatMap((list, track) =>
        list.map((record, position): StoredCutscene[0][number] => [
          track,
          position,
          ...record,
        ]),
      ),
      bindings,
      paths,
      keys,
    ],
  );
}

/** How long a cutscene is in the project, without reading what it stores. */
export const editedLength = (
  { length }: Pick<Asset, "length">,
  edit?: { events?: CutsceneEdit["events"] },
) => {
  const own = edit?.events?.[0]?.[LENGTH]?.[2] ?? NO_LENGTH;
  return own === NO_LENGTH ? length : own;
};

/** Changes one text. Nothing if everything is as in the ROM then. */
export function setText(
  stored: CutsceneLists,
  edit: CutsceneEdit | undefined,
  index: number,
  text: string,
) {
  const lists = edit ? withCutsceneEdit(stored, edit) : stored;
  return cutsceneEditOf(stored, {
    ...lists,
    texts: lists.texts.with(index, text),
  });
}

/** The lists that differ from the stored ones, or nothing if none do. */
export function cutsceneEditOf(
  stored: CutsceneLists,
  lists: CutsceneLists,
): CutsceneEdit | null {
  const edit: CutsceneEdit = { kind: "cutscene" };
  for (const field of fields) {
    const changed = lists[field].flatMap((list, i) =>
      JSON.stringify(list) === JSON.stringify(stored[field][i])
        ? []
        : [[i, list]],
    );
    if (changed.length)
      Object.assign(edit, { [field]: Object.fromEntries(changed) });
  }
  const aims = Object.entries(lists.aims ?? {}).filter(
    ([track]) => edit.paths?.[track],
  );
  if (aims.length) edit.aims = Object.fromEntries(aims);
  const removed = Object.entries(lists.removed ?? {}).filter(
    ([track, events]) => events.length && edit.events?.[track],
  );
  if (removed.length) edit.removed = Object.fromEntries(removed);
  return Object.keys(edit).length > 1 ? edit : null;
}

/** What could stop the game or make it read the wrong thing. */
function problems(lists: CutsceneLists) {
  const { paths, bindings, keys, events, texts } = lists;
  const found: string[] = [];
  const check = (isFine: boolean, message: string) => {
    if (!isFine) found.push(message);
  };
  check(
    paths.length === bindings.length,
    "Each track needs both a path and a binding.",
  );
  for (const field of ["paths", "keys", "events"] as const)
    check(
      lists[field].length <= MAX_LISTS,
      `The game has room for ${MAX_LISTS} tracks.`,
    );
  bindings.forEach(([kind, index, target], track) =>
    check(
      kind !== trackKind.camera || index !== lookMode.track || target in paths,
      `Track ${track} looks at track ${target}, which is missing.`,
    ),
  );
  paths.forEach((points, track) =>
    check(
      points.length <= MAX_POINTS,
      `Path ${track} has more than ${MAX_POINTS} points.`,
    ),
  );
  keys.forEach((list, track) => {
    const last = new Map<number, number>();
    for (const [time, channel] of list) {
      check(
        time >= (last.get(channel) ?? time),
        `Value list ${track} has values of channel ${channel} out of order.`,
      );
      last.set(channel, time);
    }
  });
  check(
    events.flatMap((list) => list.slice(HEADERS)).length <= MAX_EVENTS,
    `It has more than ${MAX_EVENTS.toLocaleString("en")} events.`,
  );
  const length = cutsceneLength(lists),
    shown = new Set<number>();
  events.forEach((list, track) => {
    if (!list.length) return;
    const name = `Event list ${track}`,
      /** Looping sounds that have not ended yet. */
      open = new Set<number>();
    check(
      headerKinds.every((kind, i) => list[i]?.[0] === kind),
      `${name} needs its four header records.`,
    );
    let now = list[0][2];
    list.forEach(([kind, delay, value, a, b, c], record) => {
      if (record < headerKinds.length) return;
      if (kind === eventKind.time) {
        // With a delay the game takes it for a command without a purpose.
        check(delay === 0, `${name} has a time record with a delay.`);
        check(value >= now, `${name} goes back in time.`);
        now = value;
        return;
      }
      if (kind === eventKind.cut)
        check(
          bindings[value]?.[0] === trackKind.camera,
          `${name} cuts to track ${value}, which is not a camera.`,
        );
      if (kind === eventKind.subtitle && a === 0) {
        const problem = textProblem(texts[value]);
        check(!problem, `Text ${value} ${problem}.`);
        // The game loses the ends of the pages when it shows a text.
        check(
          !shown.has(value) || !texts[value]?.includes(PAGE_END),
          `Text ${value} has pages and is shown twice.`,
        );
        shown.add(value);
      }
      if (
        kind === eventKind.command &&
        value === command.caption &&
        a === 0 &&
        captionStyles.includes(b)
      ) {
        const problem = captionProblem(texts[c], b);
        check(!problem, `Text ${c} ${problem}.`);
      }
      // The game would go on from whatever is in its memory.
      if (kind === eventKind.music)
        check(
          !jumpsNowhere(value, a, c),
          `${name} jumps to marker ${c} of music ${value}, which is missing.`,
        );
      if (kind === eventKind.loop && a === 0 && now < length) open.add(value);
      if (kind === eventKind.loop && a === 1 && now <= length)
        open.delete(value);
      // A player who skips the cutscene waits for these in vain.
      if (
        kind === eventKind.command &&
        (value === command.nextScript || value === command.changeScene)
      )
        check(
          now <= length,
          `${name} goes on to another cutscene or scene after the end, so the game can hang.`,
        );
      // The game writes to the place these name without a check.
      if (
        kind === eventKind.eyes ||
        (kind === eventKind.command && value === command.facePicture)
      )
        check(
          a === 0 || a === 1,
          `${name} changes eye or face picture ${a}. There are two.`,
        );
      if (kind === eventKind.turn)
        check(
          (a === 0 || record <= LAST_LOOK_RECORD) &&
            value >= 0 &&
            value <= LAST_LOOK,
          `${name} has a look event past record ${LAST_LOOK_RECORD} or look ${LAST_LOOK}.`,
        );
      now += delay;
    });
    check(now <= LAST_TICK, `${name} runs past ${LAST_TICK}, the last tick.`);
    for (const sound of open)
      check(false, `${name} never stops looping sound ${sound}.`);
  });
  check(
    events
      .flat()
      .filter(([kind, , , a]) => kind === eventKind.music && startsTune(a))
      .length <= MAX_TUNES,
    `It starts music more than ${MAX_TUNES} times.`,
  );
  check(
    length > 0,
    "It has no length. Set the end of a track that has a path.",
  );
  return found;
}

function numberProblem(limit: Range | null, value: unknown) {
  if (!limit)
    return typeof value === "number" && Number.isFinite(Math.fround(value))
      ? null
      : "is too large.";
  const [min, max] = limit;
  return Number.isInteger(value) &&
    (value as number) >= min &&
    (value as number) <= max
    ? null
    : `must be a whole number from ${min.toLocaleString("en")} to ${max.toLocaleString("en")}.`;
}
function checkRecord(
  name: string,
  field: keyof typeof ranges,
  record: unknown,
) {
  const limits = ranges[field];
  requireThat(
    Array.isArray(record) && record.length === limits.length,
    `${name} needs ${limits.length} numbers`,
    "INVALID_INPUT",
  );
  limits.forEach((limit, i) => {
    const problem = numberProblem(limit, record[i]);
    requireThat(
      !problem,
      `${name} is out of range. Number ${i + 1} ${problem}`,
      "OUT_OF_RANGE",
    );
  });
  // The game takes this for the end of the values.
  requireThat(
    field !== "keys" ||
      (record[0] !== NO_LENGTH && Math.fround(record[2]) !== NO_LENGTH),
    `${name} cannot hold ${NO_LENGTH}`,
    "OUT_OF_RANGE",
  );
}
function checkText(name: string, text: unknown) {
  requireThat(
    typeof text === "string" && /^[\x01-\xff]+$/.test(text),
    `${name} needs text in the game's own characters`,
    "INVALID_INPUT",
  );
  requireThat(
    text.length <= MAX_TEXT,
    `${name} is longer than ${MAX_TEXT} characters`,
    "OUT_OF_RANGE",
  );
}
const isPlain = (value: unknown): value is Record<string, unknown> =>
  !!value && Object.getPrototypeOf(value) === Object.prototype;

function checkList(name: string, field: ListName, value: unknown) {
  if (field === "texts") return checkText(name, value);
  if (field === "bindings") return checkRecord(name, field, value);
  requireThat(Array.isArray(value), `${name} is not a list`, "INVALID_INPUT");
  // Holes in a list are not records either.
  Array.from(value).forEach((record, i) =>
    checkRecord(`${name} record ${i}`, field, record),
  );
}

export function checkCutsceneEdit(
  id: string,
  stored: CutsceneLists,
  edit: CutsceneEdit,
) {
  requireThat(
    isPlain(edit) &&
      edit.kind === "cutscene" &&
      Object.keys(edit).length > 1 &&
      Object.entries(edit).every(
        ([key, lists]) =>
          key === "kind" ||
          ((key === "aims" ||
            key === "removed" ||
            fields.some((field) => field === key)) &&
            isPlain(lists) &&
            Object.keys(lists).length > 0),
      ),
    "Invalid cutscene edit",
    "INVALID_INPUT",
    id,
  );
  for (const field of fields) {
    const lists = edit[field] ?? {};
    let next = stored[field].length;
    // Object keys that are whole numbers come in order.
    for (const [key, value] of Object.entries(lists)) {
      const name = `${id} ${listNames[field]} ${key}`;
      requireThat(
        /^(0|[1-9]\d{0,4})$/.test(key) && Number(key) <= next,
        `${name} does not follow the stored ones`,
        "INVALID_INPUT",
        id,
      );
      if (Number(key) === next) next++;
      checkList(name, field, value);
    }
  }
  for (const [track, aim] of Object.entries(edit.aims ?? {}))
    requireThat(
      edit.paths?.[track] &&
        isPlain(aim) &&
        Object.keys(aim).length === 2 &&
        typeof aim.followsPath === "boolean" &&
        Array.isArray(aim.byHand) &&
        new Set(aim.byHand).size === aim.byHand.length &&
        aim.byHand.every((name) => name === "yaw" || name === "pitch"),
      `${id} aim ${track} does not belong to a changed path`,
      "INVALID_INPUT",
      id,
    );
  for (const [track, events] of Object.entries(edit.removed ?? {})) {
    const count = (stored.events[+track] ?? [])
      .slice(HEADERS)
      .filter(([kind]) => kind !== eventKind.time).length;
    requireThat(
      edit.events?.[track] &&
        Array.isArray(events) &&
        events.length > 0 &&
        events.every(
          (event, i) =>
            Number.isInteger(event) &&
            event > (events[i - 1] ?? -1) &&
            event < count,
        ),
      `${id} removed events ${track} do not belong to a changed event list`,
      "INVALID_INPUT",
      id,
    );
  }
  const edited = withCutsceneEdit(stored, edit);
  // A few stored scripts break a rule themselves, and the game copes.
  const known = new Set(problems(stored)),
    problem = problems(edited).find((message) => !known.has(message));
  requireThat(!problem, `${id} cannot play. ${problem}`, "OUT_OF_RANGE", id);
  requireThat(
    encode(edited).length <= MAX_BYTES,
    `${id} is larger than 64 KB, the most a script mod can hold`,
    "OUT_OF_RANGE",
    id,
  );
}

function records<T extends number[]>(
  list: T[],
  write: (view: DataView, at: number, record: T) => void,
) {
  const view = new DataView(new ArrayBuffer(list.length * WORD));
  list.forEach((record, i) => write(view, i * WORD, record));
  return new Uint8Array(view.buffer);
}
/** Text ends with a zero and fills whole 16-bit words. */
function encodeText(text: string) {
  const bytes = new Uint8Array(text ? text.length + 2 - (text.length % 2) : 0);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/** The bytes of a script: a directory, then each list. */
function encode({ paths, bindings, keys, events, texts }: CutsceneLists) {
  const counts = [paths, keys, events, texts].map((lists) => lists.length);
  const segments = [
    records([counts], (view, at, list) =>
      list.forEach((count, i) => view.setUint16(at + i * 2, count)),
    ),
    ...paths.map((path) =>
      records(path, (view, at, [x, y, z, straight]) => {
        view.setInt16(at, x);
        view.setInt16(at + 2, y);
        view.setInt16(at + 4, z);
        view.setUint16(at + 6, straight);
      }),
    ),
    ...bindings.map((binding) =>
      records([binding], (view, at, [kind, index, target, height]) => {
        view.setUint16(at, kind);
        view.setUint8(at + 2, index);
        view.setInt8(at + 3, target);
        view.setInt16(at + 4, height);
      }),
    ),
    ...keys.map((list) =>
      records(list, (view, at, [time, channel, value, even]) => {
        view.setFloat32(at, value);
        view.setUint8(at + 4, even);
        view.setUint8(at + 5, channel);
        view.setInt16(at + 6, time);
      }),
    ),
    ...events.map((list) =>
      records(list, (view, at, [kind, delay, value, a, b, c]) => {
        view.setInt8(at, kind);
        view.setUint8(at + 1, delay);
        view.setInt16(at + 2, value);
        view.setInt8(at + 4, a);
        view.setInt8(at + 5, b);
        view.setInt16(at + 6, c);
      }),
    ),
    ...texts.map(encodeText),
  ];
  const directory = new DataView(new ArrayBuffer(segments.length * WORD));
  const chunks = [new Uint8Array(directory.buffer)];
  let at = directory.byteLength;
  segments.forEach((segment, i) => {
    const isLast = i === segments.length - 1,
      padding = -segment.length & (WORD - 1);
    directory.setUint32(i * WORD, at);
    directory.setUint32(
      i * WORD + 4,
      segment.length + (isLast ? 0x80000000 : 0),
    );
    chunks.push(segment, new Uint8Array(padding));
    at += segment.length + padding;
  });
  return join(chunks);
}

/** Builds the edited bytes from the longest stretches of the original. */
function findRuns(original: Uint8Array, edited: Uint8Array): PatchRun[] {
  const words = (bytes: Uint8Array) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    return Array.from({ length: bytes.length / WORD }, (_, i) =>
      view.getBigUint64(i * WORD),
    );
  };
  const before = words(original),
    after = words(edited),
    places = Map.groupBy(before.keys(), (i) => before[i]);
  const runs = [{ from: 0, size: 0, start: 0, end: 0 }];
  for (let at = 0; at < after.length;) {
    let from = 0,
      size = 0;
    for (const place of places.get(after[at]) ?? []) {
      let length = 1;
      while (
        place + length < before.length &&
        at + length < after.length &&
        before[place + length] === after[at + length]
      )
        length++;
      if (length > size) [from, size] = [place, length];
    }
    at += size || 1;
    if (size) runs.push({ from, size, start: at, end: at });
    else runs.at(-1)!.end = at;
  }
  return runs
    .filter(({ size, start, end }) => size || end > start)
    .map(({ from, size, start, end }) => ({
      from: from * WORD,
      size: size * WORD,
      added: edited.slice(start * WORD, end * WORD),
    }));
}

/** What to change in the original script. Holds only records that differ. */
export function patchCutscene(
  stored: CutsceneLists,
  { sum: storedSum }: Pick<Asset, "sum">,
  edit: CutsceneEdit,
): ScriptPatch {
  const original = encode(stored),
    edited = encode(withCutsceneEdit(stored, edit));
  requireThat(
    sum(original) === storedSum,
    "Studio cannot rebuild this cutscene from the ROM",
  );
  const runs = findRuns(original, edited);
  requireThat(
    edited.length <= MAX_BYTES && equal(applyRuns(original, runs), edited),
    "The edited cutscene did not read back correctly",
  );
  return {
    oldSize: original.length,
    oldSum: storedSum,
    newSize: edited.length,
    runs,
  };
}

/** Names the lists that an edit replaces, such as "event list 0". */
export const changedLists = (edit: CutsceneEdit) =>
  fields.flatMap((field) =>
    Object.keys(edit[field] ?? {}).map((key) => `${listNames[field]} ${key}`),
  );
