import type { Asset, Catalog } from "../types.ts";
import { requireThat } from "../catalog.ts";
import { withValues } from "../scripts/eventProgram.ts";
import { operationNames } from "../scripts/eventOperations.ts";
import { nativeHandler } from "../scripts/gameCalls.ts";
import { eventKind } from "./cutscene.ts";
import { eventLabel, eventName } from "./cutsceneEvents.ts";
import { soundRecord } from "./cutsceneSounds.ts";

const modes = [
  "frame-word",
  "state-word",
  "data-address",
  "program-offset",
  "literal",
  "return-word",
  "native-index",
];
const behavior: Record<number, string[]> = {
  1: ["Follow path", "15075548"],
  16: ["Follow path", "1507602C"],
  87: ["Follow path", "1507B7BC"],
  102: ["Follow path", "15075650"],
  145: ["Follow path", "15075884"],
  7: ["Approach target", "15075CA0"],
  13: ["Approach target", "15075F40"],
  35: ["Approach target", "15075CCC"],
  107: ["Approach target", "15075D64"],
  111: ["Approach target", "15075B60"],
  201: ["Approach target", "15075D38"],
  203: ["Approach target", "15075D0C"],
  9: ["Move away", "15075E6C"],
};
export const motionHandlers: Record<number, string> = {
  1: "1506BCA0",
  7: "1506BEDC",
  9: "1506BF5C",
  11: "1506CE6C",
  90: "15071D38",
  97: "15071DC8",
  105: "15072DD8",
  106: "15072E38",
  160: "15074840",
};

export interface Command {
  attachments?: import("../types.ts").RouteEvent["attachments"];
  op?: number;
  when?: string;
  meaning?: string;
  handler?: string | null;
  unresolved: boolean;
  offset?: number;
  wide?: boolean;
  args: (string | number | { mode: string; value: number; text?: string })[];
  branches?: { offset: number; when: string }[];
  logical?: number;
  track?: number;
  position?: number;
  delta?: number;
  selector?: number;
  selectors?: number[];
  audio?: string;
  subtitle?: string;
  time?: number;
  target?: string;
}
export interface Branch {
  program: number;
  scene: number;
  from: number;
  to: number;
  op: number;
  count?: number;
}
function program([rows, strings]: [
  [number, number, boolean, number[][]][],
  Record<number, string>,
]) {
  return rows.map(([offset, operation, wide, values], i) => {
    const args = values.map(([mode, value]) => ({
      mode: modes[mode],
      value,
      text: mode === 2 ? strings[value] : undefined,
    }));
    const branches = [];
    const destination = args.at(-1);
    if (
      [15, 16, 17, 25].includes(operation) &&
      destination?.mode === "program-offset"
    )
      branches.push({
        offset: destination.value,
        when:
          operation === 15
            ? "Jump"
            : operation === 25
              ? "Internal call"
              : "Branch taken",
      });
    if (![15, 26, 28].includes(operation) && rows[i + 1])
      branches.push({
        offset: rows[i + 1][0],
        when:
          operation === 25
            ? "On return"
            : [16, 17].includes(operation)
              ? "Branch skipped"
              : "Next",
      });
    const native = operation === 25 && destination?.mode === "native-index";
    // The last value pushed is the first argument. It selects the handler.
    const pushed = rows[i - 1];
    const subject =
      pushed?.[1] === 24 && pushed[3][0][0] === 4 ? pushed[3][0][1] : null;
    const handler = native
      ? nativeHandler(
          destination.value,
          subject == null ? undefined : (subject >>> 12) & 15,
        )
      : null;
    return {
      offset,
      op: operation,
      wide,
      args,
      handler,
      meaning: native
        ? "Native call " + destination.value
        : operationNames[operation] || "Operation " + operation,
      branches,
      unresolved: native && !handler,
    };
  });
}
function triggers(row: Asset) {
  const result: Command[] = [];
  const push = (
    handler: string,
    meaning: string,
    when: string,
    args: number[],
  ) =>
    result.push({
      op: row.type,
      meaning,
      when,
      args,
      handler,
      unresolved: true,
    });
  if (row.type === 2)
    push("1000FC18", "Zone action", "State equals 2", [
      row.parameter >>> 16,
      ...row.position,
      row.action,
    ]);
  else if (row.type === 7) {
    push(
      "1000E46C",
      "Event condition",
      "State equals 2 and shape differs from 3",
      [row.mode, 0, row.action, 0],
    );
    push("1000E46C", "Event action", "Previous condition returns nonzero", [
      row.mode,
      100,
      row.parameter,
      0,
    ]);
  } else if (row.type === 6)
    push("150A0D8C", "Strength test", "Enabled volume", [row.angles[1]]);
  else
    push(
      (
        { 8: "151C8674", 9: "1515F270", 10: "151CE51C" } as Record<
          number,
          string
        >
      )[row.type],
      "Zone dispatch",
      "Unresolved gate",
      [row.mode, row.action, row.parameter],
    );
  return result;
}

/** The record of what an event of a scene script plays. */
function eventAudio(kind: number, value: number) {
  if (kind === eventKind.speech) return "stream:" + value;
  if (kind === eventKind.music) return "sequence:" + value;
  // No sound has the number 0.
  if (value && (kind === eventKind.sound || kind === eventKind.loop))
    return soundRecord(value);
}

type CommandSource = Pick<Asset, "kind" | "id"> &
  Partial<Omit<Asset, "events">> & {
    events?: { op: number; arg: number; time: number }[];
  };
export async function commands(
  source: CommandSource,
  read?: (key: string) => Promise<Uint8Array>,
  /** A project's edit of an event program. */
  edit?: { values?: number[][] },
) {
  let rows: Command[] = [];
  if (source.file) {
    const raw = JSON.parse(new TextDecoder().decode(await read!(source.file)));
    switch (source.kind) {
      case "program":
        rows = program([withValues(raw[0], edit), raw[1]]);
        break;
      case "behavior":
        rows = (raw as [number, number, number[], number[]][]).map(
          ([offset, operation, args, selectors]) => {
            const entry = behavior[operation];
            return {
              offset,
              op: operation,
              args,
              selectors,
              meaning:
                operation >= 247 ? "Marker" : entry?.[0] || "Actor command",
              handler: entry?.[1],
              unresolved: operation < 247 && !entry,
              logical:
                entry && args[0] && (args[3] & 127) !== 127
                  ? args[3] & 127
                  : undefined,
            };
          },
        );
        break;
      case "script":
        rows = (raw[0] as number[][]).map(
          ([track, position, operation, delta, selector, ...args]) => {
            const event = {
              kind: operation,
              value: selector,
              arguments: args as [number, number, number],
            };
            return {
              track,
              position,
              op: operation,
              delta,
              selector,
              args,
              meaning: position < 4 ? "Track header" : eventLabel(event),
              audio: position < 4 ? undefined : eventAudio(operation, selector),
              subtitle:
                position >= 4 && operation === 7 && args[0] === 0
                  ? source.texts?.[selector]
                  : undefined,
              unresolved: position >= 4 && !eventName(event, []),
            };
          },
        );
        break;
    }
  } else if (source.kind === "trigger") rows = triggers(source as Asset);
  else if (source.callbacks)
    rows = source.callbacks
      .map((address, i) => ({
        meaning: "Model callback " + i,
        args: [source.handler!, source.selector!, source.initialState!],
        handler: address.slice(2),
        unresolved: true,
      }))
      .filter((command) => command.handler !== "00000000");
  else if (source.kind === "route")
    rows = source.events!.map((event) => ({
      ...event,
      args: [event.arg],
      handler: motionHandlers[event.op],
      unresolved: !motionHandlers[event.op] || event.op === 90,
    }));
  return rows.map((row, index) => ({
    ...row,
    index,
    id: source.id + ":command:" + index,
    evidence: row.unresolved ? "unresolved" : "decoded",
  }));
}
export function page<T>(list: T[], offset: number, limit: number) {
  const more = offset + limit < list.length;
  return {
    total: list.length,
    offset,
    more,
    next: more ? offset + limit : null,
    results: list.slice(offset, offset + limit),
  };
}
export function walk(
  catalog: Catalog,
  id: string,
  {
    direction = "outgoing",
    depth = 1,
    offset = 0,
    limit = 50,
    query = "",
  }: {
    direction?: "outgoing" | "incoming";
    depth?: number;
    offset?: number;
    limit?: number;
    query?: string;
  } = {},
) {
  requireThat(
    depth >= 1 && depth <= 5 && limit >= 1 && limit <= 100 && offset >= 0,
    "Invalid traversal limits",
  );
  catalog.get(id);
  const key = direction === "outgoing" ? "to" : "from",
    seen = new Set([id]),
    edges = [];
  let frontier = [id],
    truncated = false;
  outer: for (let level = 1; level <= depth && frontier.length; level++) {
    const next = [];
    for (const id of frontier)
      for (const edge of catalog.refs(id)[direction]) {
        if (edges.length >= 50000) {
          truncated = true;
          break outer;
        }
        const to = edge[key],
          repeated = seen.has(to),
          missing = !catalog.records.has(to);
        edges.push({ ...edge, level, repeated, missing });
        if (!repeated && !missing) {
          seen.add(to);
          next.push(to);
        }
      }
    frontier = next;
  }
  const filtered = query
    ? edges.filter((edge) =>
        (
          edge.role +
          " " +
          edge.evidence +
          " " +
          edge.from +
          " " +
          edge.to +
          " " +
          catalog.records.get(edge[key])?.label
        )
          .toLowerCase()
          .includes(query.toLowerCase()),
      )
    : edges;
  return { ...page(filtered, offset, limit), truncated, direction, depth };
}

// Overlay only a witnessed transition whose program, opcode, and exact pair
// of command boundaries agree. A jump and a fallthrough to the same address
// are ambiguous even when the address itself was observed.
export function observedBranches(
  program: Pick<Asset, "kind" | "native">,
  list: { op?: number; offset?: number; branches?: { offset: number }[] }[],
  edges: Branch[] = [],
) {
  if (program.kind !== "program") return [];
  const rows = new Map(list.map((item) => [item.offset, item]));
  return edges.filter((edge) => {
    if (
      edge.program !== program.native ||
      !Number.isInteger(edge.scene) ||
      edge.scene < 0 ||
      edge.scene >= 69
    )
      return false;
    const row = rows.get(edge.from);
    return (
      row &&
      row.op != null &&
      [16, 17].includes(row.op) &&
      row.op === edge.op &&
      rows.has(edge.to) &&
      row.branches?.length === 2 &&
      row.branches.filter((branch) => branch.offset === edge.to).length === 1
    );
  });
}
