import { valueAt, type StoredKey } from "./cutscene.ts";

/** The time that a camera is live, up to the tick of the next cut. */
export interface Stretch {
  from: number;
  to: number;
}
/** Any other number makes the way to the next key a straight one. */
const CURVED = 0,
  STRAIGHT = 1,
  /**
   * Straight too. No stored camera has these numbers, and the game takes them
   * like any other. Fillers only give a value its shape. A holding key was
   * added where it changes nothing, and nothing around it changed since.
   */
  FILLER = 89,
  HOLDING = 82;
/** How far a curve can be off after straight pieces take its place. */
const CLOSE = 0.02;
/** A view that differs by less is the same. */
export const SAME = 0.045;

/** Whether a key is one to come from and go to, and not a filler. */
export const isTurningPoint = ([, , , straight]: StoredKey) =>
  straight !== FILLER;
export const filler = (time: number, id: number, value: number): StoredKey => [
  time,
  id,
  Math.fround(value),
  FILLER,
];

export const isSame = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** The keys of one channel, in the order of time. */
export const keysOf = (keys: StoredKey[], id: number) =>
  keys.filter((key) => key[1] === id);
/** What a channel says at a time. Without a key it is 0. */
export const readKeys = (own: StoredKey[], id: number, time: number) =>
  valueAt({ values: new Map(own.length ? [[id, own]] : []) }, id, time) ?? 0;

/** Puts other keys in the place of a channel's. */
export function withKeys(
  keys: StoredKey[],
  id: number,
  next: StoredKey[],
  stored: StoredKey[],
) {
  const rest = keys.filter((key) => key[1] !== id),
    first = keys.findIndex((key) => key[1] === id),
    // The last value of a list can set the length, so its channel stays last.
    at = keys.at(-1)?.[1] === id ? rest.length : Math.max(0, first),
    list = rest.toSpliced(at, 0, ...next);
  // The order of channels says nothing, so it is no change by itself.
  const channels = new Set([...list, ...stored].map(([, id]) => id));
  return [...channels].every((id) =>
    isSame(keysOf(list, id), keysOf(stored, id)),
  )
    ? stored
    : list;
}

/** The keys between two others with which straight pieces follow a function. */
function straighten(
  from: StoredKey,
  to: StoredKey,
  read: (time: number) => number,
) {
  const pieces = [from, to];
  for (;;) {
    let worst: number | null = null,
      most = CLOSE,
      piece = 0;
    for (let time = from[0] + 1; time < to[0]; time++) {
      while (pieces[piece + 1][0] < time) piece++;
      const [a, , value] = pieces[piece],
        [b, , end] = pieces[piece + 1],
        off = Math.abs(
          value + ((end - value) * (time - a)) / (b - a) - read(time),
        );
      if (off <= most) continue;
      most = off;
      worst = time;
    }
    if (worst === null) return pieces.slice(1, -1);
    pieces.splice(
      pieces.findIndex(([time]) => time > worst!),
      0,
      filler(worst, from[1], read(worst)),
    );
  }
}
/** The way to the next key is no curve now. */
const straight = ([time, id, value, kind]: StoredKey): StoredKey => [
  time,
  id,
  value,
  kind || STRAIGHT,
];

/** Whether the way from a time to the next key is a curve. */
function isCurvedAt(own: StoredKey[], time: number) {
  const at = own.findLastIndex((key) => key[0] <= time);
  return own[at]?.[3] === CURVED && at + 1 < own.length;
}

/**
 * Adds something to a value, which has to change evenly between the breaks. A
 * curve depends on the keys around it, so one next to a new key or a change
 * becomes straight pieces that follow it.
 */
function reshape(
  own: StoredKey[],
  id: number,
  breaks: number[],
  added: (time: number) => number,
  /** Keys that go away afterwards. */
  isGoing: (time: number) => boolean = () => false,
) {
  const read = (time: number) => readKeys(own, id, time),
    byTime = new Map(own.map((key) => [key[0], key]));
  for (const time of breaks)
    if (Number.isFinite(time) && !byTime.has(time))
      byTime.set(time, filler(time, id, read(time)));
  const list = [...byTime.values()].sort(([a], [b]) => a - b);
  const next = list.map((key): StoredKey => {
    const [time, , value, kind] = key,
      by = added(time);
    return by ? [time, id, Math.fround(value + by), kind] : key;
  });
  const isKept = list.map((key, i) => {
    if (i + 1 === list.length || !isCurvedAt(own, key[0])) return true;
    const around = list.slice(Math.max(0, i - 1), i + 3),
      first = own.indexOf(around[0]);
    return (
      first >= 0 &&
      around.every((each, j) => own[first + j] === each) &&
      (i > 0 || first === 0) &&
      (i + 2 < list.length || own.at(-1) === list[i + 1]) &&
      new Set(around.map(([time]) => added(time))).size === 1 &&
      !around.some(([time]) => isGoing(time))
    );
  });
  const between: StoredKey[][] = list.map(() => []),
    left = [...isKept.keys()].filter((i) => !isKept[i]);
  // New keys in one curve change the curves beside it.
  for (const i of left) {
    between[i] = straighten(
      next[i],
      next[i + 1],
      (time) => read(time) + added(time),
    );
    if (!between[i].length) continue;
    for (const beside of [i - 1, i + 1])
      if (
        beside >= 0 &&
        beside + 1 < list.length &&
        isKept[beside] &&
        isCurvedAt(own, list[beside][0])
      ) {
        isKept[beside] = false;
        left.push(beside);
      }
  }
  return next.flatMap((key, i) => {
    const isLast = i + 1 === next.length,
      isCurve = isKept[i] && isCurvedAt(own, key[0]);
    return isLast || isCurve ? [key] : [straight(key), ...between[i]];
  });
}

/** Whether a value looks the same wherever its camera is live. */
export const isSameView = (
  a: StoredKey[],
  b: StoredKey[],
  id: number,
  all: Stretch[],
) =>
  isSame(a, b) ||
  (all.length > 0 &&
    all.every(({ from, to }) => {
      for (let time = from; time <= to; time++)
        if (Math.abs(readKeys(a, id, time) - readKeys(b, id, time)) > SAME)
          return false;
      return true;
    }));

/**
 * The time in which keys only matter to one shot. It ends between the shots of
 * a camera, so that a cut can still move a little.
 */
export function landOf(all: Stretch[], shot: Stretch): Stretch {
  const before = all.findLast(({ from }) => from < shot.from),
    after = all.find(({ from }) => from > shot.from),
    // Another shot is live at the tick on which one ends.
    lastOf = (one: Stretch, next: Stretch) =>
      one.to >= next.from
        ? next.from - 1
        : Math.min(next.from - 1, Math.floor((one.to + next.from) / 2));
  return {
    from: before ? lastOf(before, shot) + 1 : -Infinity,
    to: after ? lastOf(shot, after) : Infinity,
  };
}
const isIn = (time: number, { from, to }: Stretch) =>
  time >= from && time <= to;
const edgesOf = ({ from, to }: Stretch) => [from - 1, from, to, to + 1];

/** Adds as much to all that is in a stretch. */
export function shiftKeys(
  own: StoredKey[],
  id: number,
  by: number,
  land: Stretch,
  start: number,
): StoredKey[] {
  const list = reshape(own, id, edgesOf(land), (time) =>
    isIn(time, land) ? by : 0,
  );
  return list.length ? list : [filler(start, id, by)];
}

/**
 * How much of a change at one time there is at others. It comes from the key
 * before, or the start of the shot, and goes on to the next key. Without one,
 * it lasts for the rest of the shot.
 */
export function momentOf(
  own: StoredKey[],
  time: number,
  shot: Stretch,
  land: Stretch,
) {
  const points = own
      .filter((key) => isTurningPoint(key) && isIn(key[0], land))
      .map(([time]) => time),
    before = points.findLast((each) => each < time),
    from =
      time > shot.from
        ? Math.max(shot.from, before ?? shot.from)
        : (before ?? land.from),
    to = points.find((each) => each > time) ?? land.to,
    isFromStart = time <= shot.from && before === undefined,
    isToEnd = !points.some((each) => each > time);
  return {
    from,
    to,
    isFromStart,
    isToEnd,
    share(at: number) {
      if (at === time) return 1;
      if (at < time)
        return isFromStart
          ? +(at >= from)
          : Math.max(0, (at - from) / (time - from));
      return isToEnd ? +(at <= to) : Math.max(0, (to - at) / (to - time));
    },
  };
}

/** Changes the value at one time, with a key of its own. */
export function setKey(
  own: StoredKey[],
  id: number,
  time: number,
  by: number,
  shot: Stretch,
  land: Stretch,
): StoredKey[] {
  const { from, to, share } = momentOf(own, time, shot, land),
    // A key that only holds the value changes nothing around it.
    breaks = by ? [...edgesOf(land), from, to, time] : [time];
  return reshape(own, id, breaks, (at) => by * share(at)).map((key) =>
    key[0] === time && (by || !isTurningPoint(key))
      ? [time, id, key[2], by ? nowMoved(key) : HOLDING]
      : by && key[3] === HOLDING
        ? [key[0], id, key[2], STRAIGHT]
        : key,
  );
}
const nowMoved = ([, , , kind]: StoredKey) =>
  kind === FILLER || kind === HOLDING ? STRAIGHT : kind;

/** An original without the keys that were taken away from it since. */
const without = (original: StoredKey[], own: StoredKey[], time?: number) => {
  const points = new Set(own.filter(isTurningPoint).map(([at]) => at));
  return original.filter(
    (key) => !isTurningPoint(key) || (key[0] !== time && points.has(key[0])),
  );
};

/**
 * How much of a value's shape an original does not explain. A change by hand
 * adds straight lines from key to key, so what is left is another shape.
 */
export function strangeness(
  own: StoredKey[],
  original: StoredKey[],
  id: number,
  all: Stretch[],
) {
  const kept = without(original, own),
    off = (at: number) => readKeys(own, id, at) - readKeys(kept, id, at);
  let sum = 0;
  for (const { from, to } of all) {
    const stops = [
      ...own
        .filter((key) => isTurningPoint(key) && key[0] > from && key[0] < to)
        .map(([time]) => time),
      to - 1,
    ];
    let start = from;
    for (const stop of stops) {
      const [first, last] = [off(start), off(stop)];
      for (let at = start + 1; at < stop; at++)
        sum += Math.abs(
          off(at) - first - ((last - first) * (at - start)) / (stop - start),
        );
      start = stop;
    }
  }
  return sum;
}

/**
 * Takes away the key at a time. Between the keys beside it, the value is again
 * as in the original, moved to where those keys are now.
 */
export function dropKey(
  own: StoredKey[],
  id: number,
  time: number,
  original: StoredKey[],
  shot: Stretch,
  land: Stretch,
): StoredKey[] {
  if (own.some((key) => key[0] === time && key[3] === HOLDING))
    return own.map((key) => (key[0] === time ? filler(time, id, key[2]) : key));
  const { from, to, isFromStart, isToEnd } = momentOf(own, time, shot, land),
    kept = without(original, own, time),
    off = (at: number) => readKeys(own, id, at) - readKeys(kept, id, at),
    // At the start, its only key is all that was changed in the shot.
    first = isFromStart ? (isToEnd ? 0 : off(to)) : off(from),
    last = isToEnd ? first : off(to);
  const value = (at: number) => {
    const share =
      isFromStart || isToEnd ? +isFromStart : (at - from) / (to - from);
    return readKeys(kept, id, at) + first + (last - first) * share;
  };
  const isGone = (at: number) =>
    (at > from || (isFromStart && at === from)) &&
    (at < to || (isToEnd && at === to));
  const outside = reshape(
      own,
      id,
      [...(isToEnd || isFromStart ? edgesOf(land) : []), from, to],
      () => 0,
      isGone,
    ).filter(([at]) => !isGone(at)),
    before = outside.filter(([at]) => at < time),
    after = outside.filter(([at]) => at > time);
  const inside = [
    ...new Set([
      ...(isFromStart && Number.isFinite(from) ? [from] : []),
      ...kept.map(([at]) => at).filter(isGone),
      ...(isToEnd && Number.isFinite(to) ? [to] : []),
    ]),
  ]
    .sort((a, b) => a - b)
    .map((at) => filler(at, id, value(at)));
  // From the key before to the key after, but not past the edge of the shot.
  const start = isFromStart ? [] : before.slice(-1),
    end = isToEnd ? [] : after.slice(0, 1),
    way = [...start, ...inside, ...end],
    list = way.flatMap((key, i) =>
      i + 1 === way.length
        ? [key]
        : [
            straight(key),
            ...(isCurvedAt(kept, key[0])
              ? straighten(key, way[i + 1], value)
              : []),
          ],
    );
  return [
    ...before.slice(0, before.length - start.length),
    ...list,
    ...after.slice(end.length),
  ];
}
