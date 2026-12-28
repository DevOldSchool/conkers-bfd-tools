import { requireThat } from "../catalog.ts";
import type { Asset, ScriptEdit } from "../types.ts";
import type { StoredRow } from "./decompileEvents.ts";
import { operandCount, operationNames } from "./eventOperations.ts";

/** An event program as the reader stores it. */
export interface StoredProgram {
  rows: StoredRow[];
  /** The constant texts by their offset. */
  strings: Record<number, string>;
}
type Header = Pick<Asset, "flags" | "stateBytes" | "entrypoints" | "sum">;
/** Where a value sits: the offset of its command and the operand's index. */
export interface ValuePlace {
  offset: number;
  operand: number;
}

const HEADER_BYTES = 32,
  WIDE = 0x40;
const PROGRAM = 3,
  LITERAL = 4,
  NATIVE = 6;
/** Offsets are signed 16-bit numbers. */
const MAX_CODE = 0x7fff;
/** The game stops responding when it runs out of memory for a program. */
const MAX_GROWTH = 1024;
export const maxValues = 4096;
const small = (value: number) => value >= -0x8000 && value <= 0x7fff;
const bySize = (mode: number) =>
  mode === PROGRAM || mode === LITERAL || mode === NATIVE;
/** Only the first of these operands can hold a 32-bit number. */
const wideOperand = ([, , , args]: StoredRow) =>
  args.findIndex(([mode]) => bySize(mode));

const placeKey = ({ offset, operand }: ValuePlace) => offset + ":" + operand;
const rowAt = (rows: StoredRow[], offset: number) =>
  rows.find((row) => row[0] === offset);

export async function loadProgram(
  { file }: { file?: string },
  read: (key: string) => Promise<Uint8Array>,
): Promise<StoredProgram> {
  const [rows, strings] = JSON.parse(
    new TextDecoder().decode(await read(file!)),
  );
  return { rows, strings };
}

/** Says which numbers a value can hold, or null if this one is fine. */
export function valueProblem(
  row: StoredRow,
  operand: number,
  value: number,
): string | null {
  const isWide = wideOperand(row) === operand;
  const [min, max] = isWide ? [-(2 ** 31), 2 ** 31 - 1] : [-0x8000, 0x7fff];
  return Number.isInteger(value) && value >= min && value <= max
    ? null
    : `Enter a whole number from ${min.toLocaleString("en")} to ${max.toLocaleString("en")}.`;
}

export function checkScriptEdit(
  id: string,
  { rows }: StoredProgram,
  edit: ScriptEdit,
) {
  const { values } = edit;
  requireThat(
    Object.keys(edit).every((key) => ["kind", "values"].includes(key)) &&
      edit.kind === "script" &&
      Array.isArray(values) &&
      values.length > 0 &&
      values.length <= maxValues,
    "Invalid script edit",
    "INVALID_INPUT",
    id,
  );
  const stored = new Map(rows.map((row) => [row[0], row]));
  const seen = new Set<string>();
  for (const item of values) {
    requireThat(
      Array.isArray(item) && item.length === 3,
      "Invalid script value",
      "INVALID_INPUT",
      id,
    );
    const [offset, operand, value] = item;
    const row = stored.get(offset),
      place = `${id} 0x${Number(offset).toString(16).toUpperCase()}`;
    requireThat(
      row?.[3][operand]?.[0] === LITERAL,
      `${place} has no number at operand ${operand}`,
      "INVALID_INPUT",
      id,
    );
    const problem = valueProblem(row, operand, value);
    requireThat(
      !problem,
      `${place} is out of range. ${problem}`,
      "OUT_OF_RANGE",
      id,
    );
    const key = placeKey({ offset, operand });
    requireThat(!seen.has(key), `${place} is edited twice`, "CONFLICT", id);
    seen.add(key);
  }
}

/**
 * The commands with the project's values. Offsets stay those of the original,
 * so they still name the same command.
 */
export function withValues(rows: StoredRow[], edit?: { values?: number[][] }) {
  if (!edit?.values?.length) return rows;
  const values = new Map(
    edit.values.map(([offset, operand, value]) => [
      placeKey({ offset, operand }),
      value,
    ]),
  );
  return rows.map(([offset, operation, wide, args]): StoredRow => {
    let changed = false;
    const next = args.map((arg, operand) => {
      const value = values.get(placeKey({ offset, operand }));
      if (value === undefined) return arg;
      changed = true;
      return [arg[0], value];
    });
    if (!changed) return rowAt(rows, offset)!;
    const first = wideOperand([offset, operation, wide, args]);
    return [
      offset,
      operation,
      wide || (first >= 0 && !small(next[first][1])),
      next,
    ];
  });
}

/**
 * The edit with one value changed. Putting the original number back removes
 * it, and null means that nothing is left to change.
 */
export function editValue(
  rows: StoredRow[],
  edit: { values?: number[][] } | undefined,
  { offset, operand }: ValuePlace,
  value: number,
): ScriptEdit | null {
  const values = (edit?.values ?? []).filter(
    ([at, index]) => at !== offset || index !== operand,
  );
  if (rowAt(rows, offset)?.[3][operand]?.[1] !== value)
    values.push([offset, operand, value]);
  values.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return values.length ? { kind: "script", values } : null;
}

/** The bytes of a program: its header, each command, then its texts. */
function encode({ rows, strings }: StoredProgram, header: Header) {
  const moved = new Map<number, number>();
  let end = HEADER_BYTES;
  for (const [offset, , wide, args] of rows) {
    moved.set(offset, end);
    end += 2 + 2 * args.length + (wide ? 2 : 0);
  }
  const text = Object.entries(strings)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([, value]) => value + "\0")
    .join("");
  const constants = new Uint8Array(
    text ? text.length + 4 - (text.length % 4) : 0,
  );
  constants.set(new TextEncoder().encode(text));
  const size = end + constants.length;
  requireThat(
    end <= MAX_CODE && size <= 0xffff,
    "The edited script is too large",
    "OUT_OF_RANGE",
  );

  const words = new DataView(new ArrayBuffer(HEADER_BYTES));
  [
    header.flags,
    0,
    size,
    header.stateBytes,
    constants.length ? end : 0,
    0,
    0,
    ...header.entrypoints.slice(1).map((offset) => moved.get(offset)!),
  ].forEach((word, i) => words.setUint16(i * 2, word));

  const commands = rows.map((row) => {
    const [, operation, wide, args] = row,
      wideAt = wide ? wideOperand(row) : -1;
    const bytes = new DataView(
      new ArrayBuffer(2 + 2 * args.length + (wide ? 2 : 0)),
    );
    let word = operation | (wide ? WIDE : 0),
      position = 2;
    args.forEach(([mode, stored], i) => {
      word |= mode << (13 - 3 * i);
      const value = mode === PROGRAM ? moved.get(stored)! : stored;
      if (i === wideAt) bytes.setInt32(position, value);
      else {
        requireThat(small(value), "A script value does not fit");
        bytes.setInt16(position, value);
      }
      position += i === wideAt ? 4 : 2;
    });
    bytes.setUint16(0, word);
    return new Uint8Array(bytes.buffer);
  });
  return [new Uint8Array(words.buffer), ...commands, constants];
}
const join = (chunks: Uint8Array[]) => {
  const bytes = new Uint8Array(chunks.reduce((n, item) => n + item.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
};

/** Reads encoded commands back, to check them before they reach the game. */
function decode(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const end = view.getUint16(8) || bytes.length;
  const rows: StoredRow[] = [];
  let at = HEADER_BYTES;
  while (at < end) {
    const offset = at,
      word = view.getUint16(at),
      operation = word & 63;
    requireThat(operation in operationNames, "Unknown operation " + operation);
    let wide = !!(word & WIDE);
    at += 2;
    const args: number[][] = [];
    for (let i = 0; i < operandCount(operation); i++) {
      const mode = (word >> (13 - 3 * i)) & 7;
      const isWide = wide && bySize(mode);
      args.push([mode, isWide ? view.getInt32(at) : view.getInt16(at)]);
      at += isWide ? 4 : 2;
      if (isWide) wide = false;
    }
    rows.push([offset, operation, !!(word & WIDE), args]);
  }
  requireThat(at === end, "Truncated script");
  return rows;
}
const equal = (left: Uint8Array, right: Uint8Array) =>
  left.length === right.length && left.every((byte, i) => byte === right[i]);
/** The loader computes this over the program it finds before it changes it. */
const sum = (bytes: Uint8Array) =>
  bytes.reduce((total, byte) => (Math.imul(total, 31) + byte) >>> 0, 0);

/** Copies part of the original program, then adds new bytes after it. */
export interface PatchRun {
  from: number;
  size: number;
  added: Uint8Array;
}
export interface ProgramPatch {
  oldSize: number;
  oldSum: number;
  newSize: number;
  runs: PatchRun[];
}

/** What to change in the original program. Holds none of its other bytes. */
export function patchProgram(
  program: StoredProgram,
  header: Header,
  edit: ScriptEdit,
): ProgramPatch {
  const rows = withValues(program.rows, edit);
  const before = encode(program, header),
    after = encode({ ...program, rows }, header);
  const original = join(before),
    edited = join(after);
  requireThat(
    sum(original) === header.sum,
    "Studio cannot rebuild this script from the ROM",
  );
  requireThat(
    edited.length <= original.length + MAX_GROWTH,
    `The edited script is more than ${MAX_GROWTH.toLocaleString("en")} bytes larger than the original`,
    "OUT_OF_RANGE",
  );

  const runs: PatchRun[] = [{ from: 0, size: 0, added: new Uint8Array() }];
  let at = 0;
  before.forEach((chunk, i) => {
    const last = runs.at(-1)!;
    if (!equal(chunk, after[i])) last.added = join([last.added, after[i]]);
    else if (!last.added.length && last.from + last.size === at)
      last.size += chunk.length;
    else if (chunk.length)
      runs.push({ from: at, size: chunk.length, added: new Uint8Array() });
    at += chunk.length;
  });

  const applied = join(
    runs.flatMap(({ from, size, added }) => [
      original.subarray(from, from + size),
      added,
    ]),
  );
  const decoded = decode(applied);
  const moved = new Map(rows.map((row, i) => [row[0], decoded[i]?.[0]]));
  requireThat(
    equal(applied, edited) &&
      decoded.length === rows.length &&
      rows.every(([, operation, wide, args], i) => {
        const [, foundOperation, foundWide, found] = decoded[i];
        return (
          operation === foundOperation &&
          wide === foundWide &&
          args.every(
            ([mode, value], n) =>
              found[n][0] === mode &&
              found[n][1] === (mode === PROGRAM ? moved.get(value) : value),
          )
        );
      }),
    "The edited script did not read back correctly",
  );
  return {
    oldSize: original.length,
    oldSum: header.sum,
    newSize: edited.length,
    runs,
  };
}
