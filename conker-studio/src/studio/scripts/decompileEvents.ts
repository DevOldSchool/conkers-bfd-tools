import { requireThat } from "../catalog.ts";
import type { ValuePlace } from "./eventProgram.ts";
import {
  binaryOperators,
  operationNames,
  unaryOperators,
} from "./eventOperations.ts";

/** Offset, operation, wide flag and [mode, value] operands, as the reader stores them. */
export type StoredRow = [number, number, boolean, number[][]];

export interface NumberExpression {
  kind: "number";
  value: number;
  /** The stored operand that holds it. Missing when nothing does. */
  place?: ValuePlace;
}
export type Expression =
  | NumberExpression
  | { kind: "text"; address: number }
  | { kind: "local"; offset: number }
  | { kind: "state"; offset: number }
  | { kind: "element"; offset: number; index: Expression }
  | { kind: "result" }
  | { kind: "unary"; operator: string; value: Expression }
  | { kind: "binary"; operator: string; left: Expression; right: Expression }
  | CallExpression;
export interface CallExpression {
  kind: "call";
  offset: number;
  native?: number;
  target?: number;
  args: Expression[];
}
export type Statement = { offset: number } & (
  | { kind: "assign"; target: Expression; value: Expression }
  | { kind: "call"; call: CallExpression }
  | { kind: "return"; value?: Expression }
  | {
      kind: "if";
      condition: Expression;
      body: Statement[];
      otherwise: Statement[];
    }
  | {
      kind: "loop";
      test: "before" | "after" | "none";
      condition?: Expression;
      body: Statement[];
    }
  | { kind: "switch"; value: Expression; cases: SwitchCase[] }
  | { kind: "goto" | "label"; target: number }
  | { kind: "break" | "continue" }
);
/** As in C, a case without a break runs on into the next one. */
export interface SwitchCase {
  values: NumberExpression[];
  otherwise: boolean;
  body: Statement[];
}
export interface EventFunction {
  offset: number;
  /** Entry point numbers that start here. Empty for internal functions. */
  entries: number[];
  parameters: number;
  called: boolean;
  body: Statement[];
}

/** One step of straight-line code. A branch names the item it jumps to. */
type Item = { offset: number } & (
  | { kind: "assign"; target: Expression; value: Expression }
  | { kind: "call"; call: CallExpression }
  | { kind: "push"; value: Expression }
  | { kind: "return"; value?: Expression }
  | {
      kind: "branch";
      when: "always" | "zero" | "nonzero";
      condition?: Expression;
      target: number;
    }
);

const LOCAL = 0,
  STATE = 1,
  TEXT = 2,
  PROGRAM = 3,
  LITERAL = 4,
  RESULT = 5,
  NATIVE = 6;
const RESULT_SLOT = "result";
const isBranch = (operation: number) => operation >= 15 && operation <= 17;
/** Queries and arithmetic helpers leave program state alone. Other calls may not. */
const changesState = (value: Expression): boolean => {
  switch (value.kind) {
    case "call":
      return (
        value.native == null ||
        [3, 4, 6].includes(value.native) ||
        value.args.some(changesState)
      );
    case "unary":
      return changesState(value.value);
    case "binary":
      return changesState(value.left) || changesState(value.right);
    case "element":
      return changesState(value.index);
    default:
      return false;
  }
};

/** The function-local values an instruction reads and replaces. */
function usage([, operation, , args]: StoredRow) {
  const reads: string[] = [],
    writes: string[] = [];
  const slot = ([mode, value]: number[]) =>
    mode === LOCAL ? String(value) : mode === RESULT ? RESULT_SLOT : null;
  const read = (arg: number[]) => {
    const name = slot(arg);
    if (name != null) reads.push(name);
  };
  if (operation === 25) writes.push(RESULT_SLOT);
  else if (isBranch(operation) || operation === 24 || operation === 26)
    args.forEach(read);
  else if (operation === 30) args.forEach(read);
  else if (operation !== 27 && operation !== 28) {
    args.slice(1).forEach(read);
    const name = slot(args[0]);
    if (name != null) writes.push(name);
  }
  return { reads, writes };
}

/** Which locals still matter after each instruction. */
function liveAfter(rows: StoredRow[], at: Map<number, number>) {
  const uses = rows.map(usage);
  const before = rows.map(() => new Set<string>()),
    after = rows.map(() => new Set<string>());
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = rows.length - 1; i >= 0; i--) {
      const [, operation, , args] = rows[i];
      const next: number[] = [];
      if (isBranch(operation)) next.push(at.get(args.at(-1)![1])!);
      if (![15, 26, 28].includes(operation) && i + 1 < rows.length)
        next.push(i + 1);
      for (const successor of next)
        for (const name of before[successor]) after[i].add(name);
      const size = before[i].size;
      for (const name of after[i])
        if (!uses[i].writes.includes(name)) before[i].add(name);
      for (const name of uses[i].reads) before[i].add(name);
      changed ||= before[i].size !== size;
    }
  }
  return after;
}

/**
 * Folds compiler temporaries back into expressions. A temporary moves only
 * into the instruction right after it, and only when nothing reads it again.
 * Evaluation order stays the same wherever a call could notice.
 */
function buildItems(rows: StoredRow[]) {
  const at = new Map(rows.map((row, i) => [row[0], i]));
  const targets = new Set<number>();
  for (const [, operation, , args] of rows)
    if (isBranch(operation)) {
      const target = args.at(-1)![1];
      requireThat(at.has(target), "A branch leaves its function");
      targets.add(target);
    }
  const live = liveAfter(rows, at);
  const items: Item[] = [];
  const starts = new Map<number, number>();
  let barrier = 0;

  const places = new Map(
    rows.flatMap(([offset, , , args]) =>
      args.map((arg, operand) => [arg, { offset, operand }] as const),
    ),
  );
  const plain = (arg: number[]): Expression => {
    const [mode, value] = arg;
    switch (mode) {
      case LOCAL:
        return { kind: "local", offset: value };
      case STATE:
        return { kind: "state", offset: value };
      case TEXT:
        return { kind: "text", address: value };
      case RESULT:
        return { kind: "result" };
      case LITERAL:
        return { kind: "number", value, place: places.get(arg) };
      default:
        return { kind: "number", value };
    }
  };
  rows.forEach(([offset, operation, , args], i) => {
    if (targets.has(offset)) {
      barrier = items.length;
      starts.set(offset, items.length);
    }
    let start = offset;
    const { reads, writes } = usage(rows[i]);
    const take = (arg: number[]): Expression => {
      const value = plain(arg),
        last = items.at(-1);
      const name =
        value.kind === "local"
          ? String(value.offset)
          : value.kind === "result"
            ? RESULT_SLOT
            : null;
      if (
        name == null ||
        !last ||
        items.length <= barrier ||
        (live[i].has(name) && !writes.includes(name)) ||
        reads.filter((read) => read === name).length !== 1
      )
        return value;
      const found =
        value.kind === "result" && last.kind === "call"
          ? last.call
          : value.kind === "local" &&
              last.kind === "assign" &&
              last.target.kind === "local" &&
              last.target.offset === value.offset
            ? last.value
            : null;
      if (!found) return value;
      items.pop();
      start = last.offset;
      return found;
    };
    // Operands run left to right, so fold from the right. A call that may
    // change state stays ahead of an earlier operand that reads it.
    const pair = (left: number[], right: number[]) => {
      const last = items.at(-1);
      const mayChange =
        (last?.kind === "assign" && changesState(last.value)) ||
        (last?.kind === "call" && changesState(last.call));
      const second =
        mayChange && [STATE, RESULT].includes(left[0])
          ? plain(right)
          : take(right);
      return [take(left), second];
    };
    const assign = (value: Expression) =>
      items.push({
        kind: "assign",
        offset: start,
        target: plain(args[0]),
        value,
      });
    if (operation in binaryOperators) {
      const [left, right] = pair(args[1], args[2]);
      assign({
        kind: "binary",
        operator: binaryOperators[operation],
        left,
        right,
      });
    } else if (operation in unaryOperators)
      assign({
        kind: "unary",
        operator: unaryOperators[operation],
        value: take(args[1]),
      });
    else
      switch (operation) {
        case 14:
          assign(take(args[1]));
          break;
        case 15:
          items.push({
            kind: "branch",
            offset,
            when: "always",
            target: args[0][1],
          });
          break;
        case 16:
        case 17: {
          const condition = take(args[0]);
          items.push({
            kind: "branch",
            offset: start,
            when: operation === 16 ? "zero" : "nonzero",
            condition,
            target: args[1][1],
          });
          break;
        }
        case 24: {
          const last = items.at(-1);
          const value =
            last?.kind === "assign" && changesState(last.value)
              ? plain(args[0])
              : take(args[0]);
          items.push({ kind: "push", offset: start, value });
          break;
        }
        case 25: {
          const values: Expression[] = [];
          for (let last = items.at(-1); last?.kind === "push";) {
            requireThat(
              items.length > barrier,
              "A branch enters an argument list",
            );
            values.push(last.value);
            start = last.offset;
            items.pop();
            last = items.at(-1);
          }
          const [mode, value] = args[0];
          items.push({
            kind: "call",
            offset: start,
            call: {
              kind: "call",
              offset,
              ...(mode === NATIVE ? { native: value } : { target: value }),
              args: values,
            },
          });
          break;
        }
        case 26: {
          const value = take(args[0]);
          items.push({ kind: "return", offset: start, value });
          break;
        }
        case 27:
          break;
        case 28:
          items.push({ kind: "return", offset });
          break;
        case 29: {
          const index = take(args[2]);
          assign({ kind: "element", offset: args[1][1], index });
          break;
        }
        case 30: {
          const [value, index] = pair(args[0], args[2]);
          items.push({
            kind: "assign",
            offset: start,
            target: { kind: "element", offset: args[1][1], index },
            value,
          });
          break;
        }
      }
  });
  requireThat(
    items.every((item) => item.kind !== "push"),
    "An argument has no call",
  );
  return { items, starts };
}

interface Region {
  /** Where control goes when the region runs off its end. */
  next: number;
  breakTo?: number;
  continueTo?: number;
}

/** Rebuilds loops and conditions from branches. Anything irregular keeps a goto. */
function structure(items: Item[], starts: Map<number, number>) {
  const goal = (item: Item) =>
    item.kind === "branch" ? starts.get(item.target)! : -1;
  const used = new Set<number>();
  const targets = new Map(
    [...starts].map(([offset, index]) => [index, offset]),
  );

  /**
   * The game's compiler put the tests of a switch after its cases: a jump to
   * the tests, the cases, then one backward branch for each value.
   */
  function switchAt(index: number, end: number) {
    const entry = items[index];
    if (entry.kind !== "branch" || entry.when !== "always") return null;
    const tests = goal(entry);
    if (tests <= index + 1 || tests >= end) return null;
    const starts = new Map<number, Omit<SwitchCase, "body">>();
    const starting = (at: number) => {
      if (!starts.has(at)) starts.set(at, { values: [], otherwise: false });
      return starts.get(at)!;
    };
    const inside = (at: number) => at > index && at < tests;
    const seen = new Set<number>();
    let subject: Expression | undefined,
      after = tests;
    for (; after < end; after++) {
      const item = items[after];
      if (item.kind !== "branch" || !inside(goal(item))) break;
      if (item.when === "always") {
        starting(goal(item)).otherwise = true;
        after++;
        break;
      }
      const { condition } = item;
      if (
        item.when !== "nonzero" ||
        condition?.kind !== "binary" ||
        condition.operator !== "==" ||
        condition.right.kind !== "number" ||
        (condition.left.kind !== "state" && condition.left.kind !== "local")
      )
        return null;
      const { left, right } = condition;
      if (
        seen.has(right.value) ||
        (subject && JSON.stringify(subject) !== JSON.stringify(left))
      )
        return null;
      subject = left;
      seen.add(right.value);
      starting(goal(item)).values.push(right);
    }
    const last = items[tests - 1];
    const closed =
      last.kind === "return" ||
      (last.kind === "branch" && last.when === "always");
    const shared = items.some((item, i) => {
      const to = goal(item);
      return i !== index && to >= tests && to < after;
    });
    if (!subject || !closed || shared || !starts.has(index + 1)) return null;
    const cases = [...starts].sort(([a], [b]) => a - b);
    return { subject, cases, tests, after };
  }

  function jump(
    offset: number,
    to: number,
    { breakTo, continueTo }: Region,
  ): Statement {
    if (to === breakTo) return { kind: "break", offset };
    if (to === continueTo) return { kind: "continue", offset };
    used.add(to);
    return { kind: "goto", offset, target: targets.get(to)! };
  }
  function region(start: number, end: number, context: Region): Statement[] {
    const list: Statement[] = [];
    const label = (index: number) => {
      const target = targets.get(index);
      if (target != null)
        list.push({ kind: "label", offset: items[index].offset, target });
    };
    let i = start;
    while (i < end) {
      const item = items[i];
      let back = -1;
      for (let j = end - 1; j >= i; j--)
        if (goal(items[j]) === i && items[j].kind === "branch") {
          back = j;
          break;
        }
      if (back >= 0) {
        const last = items[back] as Item & { kind: "branch" };
        const after = back + 1;
        const conditional =
          last.when === "always" &&
          item.kind === "branch" &&
          item.when === "zero" &&
          goal(item) === after;
        const inside = {
          next: last.when === "always" ? i : back,
          breakTo: after,
          continueTo: last.when === "always" ? i : back,
        };
        const body = region(conditional ? i + 1 : i, back, inside);
        // Without a leading test the body carries the label itself.
        if (conditional) label(i);
        const target = targets.get(back);
        if (target != null && back !== i)
          body.push({ kind: "label", offset: last.offset, target });
        list.push({
          kind: "loop",
          offset: item.offset,
          test: conditional
            ? "before"
            : last.when === "always"
              ? "none"
              : "after",
          condition: conditional
            ? item.condition
            : last.when === "zero"
              ? { kind: "unary", operator: "!", value: last.condition! }
              : last.condition,
          body,
        });
        i = after;
        continue;
      }
      label(i);
      const choice = switchAt(i, end);
      if (choice) {
        const { subject, cases, tests, after } = choice;
        list.push({
          kind: "switch",
          offset: item.offset,
          value: subject,
          cases: cases.map(([start, matches], n) => {
            const next = cases[n + 1]?.[0] ?? tests;
            return {
              ...matches,
              body: region(start, next, { ...context, next, breakTo: after }),
            };
          }),
        });
        i = after;
        continue;
      }
      i++;
      switch (item.kind) {
        case "assign":
        case "call":
        case "return":
          list.push(item);
          break;
        case "branch": {
          const to = goal(item);
          const falls = i < end ? i : context.next;
          if (item.when === "always") {
            if (to !== falls) list.push(jump(item.offset, to, context));
            break;
          }
          const condition: Expression =
            item.when === "zero"
              ? item.condition!
              : { kind: "unary", operator: "!", value: item.condition! };
          const joined = to === context.next ? end : to;
          if (joined < i || joined > end) {
            list.push({
              kind: "if",
              offset: item.offset,
              condition:
                item.when === "zero"
                  ? { kind: "unary", operator: "!", value: item.condition! }
                  : item.condition!,
              body: [jump(item.offset, to, context)],
              otherwise: [],
            });
            break;
          }
          // The jump that ends the first half marks where both halves meet.
          const closing = joined > i ? items[joined - 1] : undefined;
          let meet = joined,
            bodyEnd = joined;
          if (closing?.kind === "branch" && closing.when === "always") {
            const beyond = goal(closing);
            const stop = beyond === context.next ? end : beyond;
            const shared = items
              .slice(i, joined - 1)
              .some((inner) => goal(inner) === joined);
            if (
              stop >= joined &&
              stop <= end &&
              beyond !== context.breakTo &&
              !shared
            ) {
              meet = stop;
              bodyEnd = joined - 1;
            }
          }
          const next = meet < end ? meet : context.next;
          const body = region(i, bodyEnd, { ...context, next });
          const target = targets.get(bodyEnd);
          if (bodyEnd < joined && target != null && closing)
            body.push({ kind: "label", offset: closing.offset, target });
          list.push({
            kind: "if",
            offset: item.offset,
            condition,
            body,
            otherwise: region(joined, meet, { ...context, next }),
          });
          i = meet;
          break;
        }
      }
    }
    return list;
  }
  const body = region(0, items.length, { next: items.length });
  const wanted = new Set([...used].map((index) => targets.get(index)!));
  const reachable = (statement: Statement): boolean => {
    switch (statement.kind) {
      case "label":
        return true;
      case "if":
        return [...statement.body, ...statement.otherwise].some(reachable);
      case "loop":
        return statement.body.some(reachable);
      case "switch":
        return statement.cases.some((item) => item.body.some(reachable));
      default:
        return false;
    }
  };
  /** Nothing runs after a jump until a label that something else jumps to. */
  const afterJumps = (list: Statement[]) => {
    let ended = false;
    return list.filter((statement) => {
      if (ended && !reachable(statement)) return false;
      ended = ["goto", "break", "continue", "return"].includes(statement.kind);
      return true;
    });
  };
  const clean = (list: Statement[]): Statement[] =>
    afterJumps(
      list
        .filter(
          (statement) =>
            statement.kind !== "label" || wanted.has(statement.target),
        )
        .map(tidyStatement),
    );
  function tidyStatement(statement: Statement): Statement {
    if (statement.kind === "loop")
      return { ...statement, body: clean(statement.body) };
    if (statement.kind === "switch")
      return {
        ...statement,
        cases: statement.cases.map((item) => ({
          ...item,
          body: clean(item.body),
        })),
      };
    if (statement.kind !== "if") return statement;
    const tidy = {
      ...statement,
      body: clean(statement.body),
      otherwise: clean(statement.otherwise),
    };
    // Two nested tests with nothing between them read better as one.
    const [inner] = tidy.body;
    return !tidy.otherwise.length &&
      tidy.body.length === 1 &&
      inner.kind === "if" &&
      !inner.otherwise.length
      ? {
          ...tidy,
          condition: {
            kind: "binary" as const,
            operator: "&&",
            left: tidy.condition,
            right: inner.condition,
          },
          body: inner.body,
        }
      : tidy;
  }
  const list = clean(body);
  const last = list.at(-1);
  return last?.kind === "return" && !last.value ? list.slice(0, -1) : list;
}

export function visitExpressions(
  list: Statement[],
  visit: (value: Expression) => void,
) {
  const enter = (value: Expression) => {
    visit(value);
    switch (value.kind) {
      case "unary":
        enter(value.value);
        break;
      case "binary":
        enter(value.left);
        enter(value.right);
        break;
      case "element":
        enter(value.index);
        break;
      case "call":
        value.args.forEach(enter);
        break;
    }
  };
  for (const statement of list)
    switch (statement.kind) {
      case "assign":
        enter(statement.target);
        enter(statement.value);
        break;
      case "call":
        enter(statement.call);
        break;
      case "return":
        if (statement.value) enter(statement.value);
        break;
      case "if":
        enter(statement.condition);
        visitExpressions(statement.body, visit);
        visitExpressions(statement.otherwise, visit);
        break;
      case "switch":
        enter(statement.value);
        for (const item of statement.cases) visitExpressions(item.body, visit);
        break;
      case "loop":
        if (statement.condition) enter(statement.condition);
        visitExpressions(statement.body, visit);
        break;
    }
}

export function decompile(
  rows: StoredRow[],
  entrypoints: number[],
): EventFunction[] {
  const first = rows.flatMap(([, operation], i) =>
    operation === 27 ? [i] : [],
  );
  for (const [, operation] of rows)
    requireThat(operation in operationNames, "Unknown operation " + operation);
  requireThat(first[0] === 0, "The program does not begin with a function");
  const called = new Set(
    rows.flatMap(([, operation, , args]) =>
      operation === 25 && args[0][0] === PROGRAM ? [args[0][1]] : [],
    ),
  );
  const functions = first.map((start, i): EventFunction => {
    const offset = rows[start][0];
    const { items, starts } = buildItems(rows.slice(start, first[i + 1]));
    return {
      offset,
      entries: entrypoints.flatMap((entry, n) => (entry === offset ? [n] : [])),
      parameters: 0,
      called: called.has(offset),
      body: structure(items, starts),
    };
  });
  const byOffset = new Map(functions.map((item) => [item.offset, item]));
  requireThat(
    [...entrypoints, ...called].every((offset) => byOffset.has(offset)),
    "An entry point is inside a function",
  );
  const atLeast = (item: EventFunction, count: number) => {
    item.parameters = Math.max(item.parameters, count);
  };
  for (const item of functions)
    visitExpressions(item.body, (value) => {
      if (value.kind === "local" && value.offset >= 8)
        atLeast(item, (value.offset - 4) / 4);
      if (value.kind === "call" && value.target != null)
        atLeast(byOffset.get(value.target)!, value.args.length);
    });
  return functions;
}
