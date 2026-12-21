import type { Asset, Catalog } from "../types.ts";
import { requireThat } from "../catalog.ts";

const modes = [
  "frame-word",
  "state-word",
  "data-address",
  "program-offset",
  "literal",
  "return-word",
  "native-index",
];
const operations: Record<number, string> = {
  15: "Jump",
  16: "Conditional branch",
  17: "Conditional branch",
  24: "Push",
  25: "Call",
  26: "Return",
  28: "Stop",
};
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
  return rows.map(([offset, op, wide, values], i) => {
    const args = values.map(([mode, value]) => ({
      mode: modes[mode],
      value,
      text: mode === 2 ? strings[value] : undefined,
    }));
    const branches = [];
    const dest = args.at(-1);
    if ([15, 16, 17, 25].includes(op) && dest?.mode === "program-offset")
      branches.push({
        offset: dest.value,
        when: op === 15 ? "Jump" : op === 25 ? "Internal call" : "Branch taken",
      });
    if (![15, 26, 28].includes(op) && rows[i + 1])
      branches.push({
        offset: rows[i + 1][0],
        when:
          op === 25
            ? "On return"
            : [16, 17].includes(op)
              ? "Branch skipped"
              : "Next",
      });
    const native = op === 25 && dest?.mode === "native-index";
    const handler = native
      ? ({ 1: "1509DD20", 2: "1509DD30" } as Record<number, string>)[dest.value]
      : null;
    return {
      offset,
      op,
      wide,
      args,
      handler,
      meaning: native
        ? "Native call " + dest.value
        : operations[op] || "Operation " + op,
      branches,
      unresolved: native && !handler,
    };
  });
}
function triggers(r: Asset) {
  const result: Command[] = [];
  const push = (
    handler: string,
    meaning: string,
    when: string,
    args: number[],
  ) =>
    result.push({ op: r.type, meaning, when, args, handler, unresolved: true });
  if (r.type === 2)
    push("1000FC18", "Zone action", "State equals 2", [
      r.parameter >>> 16,
      ...r.position,
      r.action,
    ]);
  else if (r.type === 7) {
    push(
      "1000E46C",
      "Event condition",
      "State equals 2 and shape differs from 3",
      [r.mode, 0, r.action, 0],
    );
    push("1000E46C", "Event action", "Previous condition returns nonzero", [
      r.mode,
      100,
      r.parameter,
      0,
    ]);
  } else if (r.type === 6)
    push("150A0D8C", "Strength test", "Enabled volume", [r.angles[1]]);
  else
    push(
      (
        { 8: "151C8674", 9: "1515F270", 10: "151CE51C" } as Record<
          number,
          string
        >
      )[r.type],
      "Zone dispatch",
      "Unresolved gate",
      [r.mode, r.action, r.parameter],
    );
  return result;
}

type CommandSource = Pick<Asset, "kind" | "id"> &
  Partial<Omit<Asset, "events">> & {
    events?: { op: number; arg: number; time: number }[];
  };
export async function commands(
  r: CommandSource,
  read?: (key: string) => Promise<Uint8Array>,
) {
  let rows: Command[] = [];
  if (r.file) {
    const raw = JSON.parse(new TextDecoder().decode(await read!(r.file)));
    switch (r.kind) {
      case "program":
        rows = program(raw);
        break;
      case "behavior":
        rows = (raw as [number, number, number[], number[]][]).map(
          ([offset, op, args, selectors]) => {
            const entry = behavior[op];
            return {
              offset,
              op,
              args,
              selectors,
              meaning: op >= 247 ? "Marker" : entry?.[0] || "Actor command",
              handler: entry?.[1],
              unresolved: op < 247 && !entry,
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
          ([track, position, op, delta, selector, ...args]) => ({
            track,
            position,
            op,
            delta,
            selector,
            args,
            meaning:
              position < 4
                ? "Track header"
                : (
                    {
                      7: [
                        "Open subtitle",
                        "Close subtitle",
                        "Next subtitle page",
                      ][args[0]],
                      8: "Sequence command",
                      11: "Stream command",
                    } as Record<number, string>
                  )[op] || "Script command",
            audio:
              position >= 4 && (op === 11 || op === 8)
                ? (op === 11 ? "stream:" : "sequence:") + selector
                : undefined,
            subtitle:
              position >= 4 && op === 7 && args[0] === 0
                ? r.texts?.[selector]
                : undefined,
            unresolved: position >= 4 && ![7, 8, 11].includes(op),
          }),
        );
        break;
    }
  } else if (r.kind === "trigger") rows = triggers(r as Asset);
  else if (r.callbacks)
    rows = r.callbacks
      .map((address, i) => ({
        meaning: "Model callback " + i,
        args: [r.handler!, r.selector!, r.initialState!],
        handler: address.slice(2),
        unresolved: true,
      }))
      .filter((x) => x.handler !== "00000000");
  else if (r.kind === "route")
    rows = r.events!.map((x) => ({
      ...x,
      args: [x.arg],
      handler: motionHandlers[x.op],
      unresolved: !motionHandlers[x.op] || x.op === 90,
    }));
  return rows.map((row, index) => ({
    ...row,
    index,
    id: r.id + ":command:" + index,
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
  cat: Catalog,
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
  cat.get(id);
  const key = direction === "outgoing" ? "to" : "from",
    seen = new Set([id]),
    edges = [];
  let frontier = [id],
    truncated = false;
  outer: for (let level = 1; level <= depth && frontier.length; level++) {
    const next = [];
    for (const at of frontier)
      for (const edge of cat.refs(at)[direction]) {
        if (edges.length >= 50000) {
          truncated = true;
          break outer;
        }
        const to = edge[key],
          repeated = seen.has(to),
          missing = !cat.records.has(to);
        edges.push({ ...edge, level, repeated, missing });
        if (!repeated && !missing) {
          seen.add(to);
          next.push(to);
        }
      }
    frontier = next;
  }
  const filtered = query
    ? edges.filter((e) =>
        (
          e.role +
          " " +
          e.evidence +
          " " +
          e.from +
          " " +
          e.to +
          " " +
          cat.records.get(e[key])?.label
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
      row.branches.filter((b) => b.offset === edge.to).length === 1
    );
  });
}
