import type {
  EventFunction,
  Expression,
  Statement,
  StoredRow,
} from "../src/studio/scripts/decompileEvents.ts";

// Two small machines for the same event program. One steps the stored
// instructions and the other the decompiled statements. Matching traces show
// that the readable form keeps every call, argument, state write and order.
type Trace = string[];
interface Outside {
  trace: Trace;
  state: Map<number, number>;
  /** Stands in for the game: the same call in the same order returns the same value. */
  answer: () => number;
  steps: number;
}
class Halt extends Error {}
const int = (value: number) => value | 0;

function calculate(operator: string, left: number, right: number) {
  switch (operator) {
    case "+":
      return int(left + right);
    case "-":
      return int(left - right);
    case "*":
      return Math.imul(left, right);
    case "/":
      return right ? int(left / right) : 0;
    case "%":
      return right ? int(left % right) : 0;
    case "&":
      return left & right;
    case "|":
      return left | right;
    case "^":
      return left ^ right;
    case "<<":
      return left << right;
    case ">>":
      return left >> right;
    case "<":
      return Number(left < right);
    case ">":
      return Number(left > right);
    case "<=":
      return Number(left <= right);
    case ">=":
      return Number(left >= right);
    case "==":
      return Number(left === right);
    case "!=":
      return Number(left !== right);
  }
  throw new Error("Unknown operator " + operator);
}
const binary = " + - * / % _ _ _ & | ^ << >> _ _ _ _ < > <= >= == !=".split(
  " ",
);

export function outside(seed: number, steps = 3000): Outside {
  let next = seed;
  return {
    trace: [],
    state: new Map(),
    steps,
    answer: () => {
      next = int(Math.imul(next, 1103515245) + 12345);
      const value = (next >>> 16) & 7;
      return value > 4 ? 0 : value;
    },
  };
}
const spend = (world: Outside) => {
  if (--world.steps < 0) throw new Halt();
};
function callGame(world: Outside, native: number, args: number[]) {
  world.trace.push("native " + native + "(" + args + ")");
  return world.answer();
}
function store(world: Outside, offset: number, value: number) {
  world.trace.push("state " + offset + " = " + value);
  world.state.set(offset, value);
}

export function runStored(rows: StoredRow[], entry: number, world: Outside) {
  const at = new Map(rows.map((row, i) => [row[0], i]));
  let result = 0;
  function run(offset: number, args: number[]) {
    const locals = new Map(args.map((value, i) => [8 + 4 * i, value]));
    let pushed: number[] = [];
    let i = at.get(offset)!;
    const read = ([mode, value]: number[]) =>
      mode === 0
        ? (locals.get(value) ?? 0)
        : mode === 1
          ? (world.state.get(value) ?? 0)
          : mode === 5
            ? result
            : value;
    const write = ([mode, value]: number[], next: number) =>
      mode === 0 ? locals.set(value, next) : store(world, value, next);
    for (;;) {
      spend(world);
      const [, operation, , list] = rows[i++];
      if (binary[operation]?.match(/[^_]/))
        write(
          list[0],
          calculate(binary[operation], read(list[1]), read(list[2])),
        );
      else
        switch (operation) {
          case 6:
            write(list[0], int(-read(list[1])));
            break;
          case 7:
            write(list[0], Number(!read(list[1])));
            break;
          case 8:
            write(list[0], ~read(list[1]));
            break;
          case 14:
            write(list[0], read(list[1]));
            break;
          case 15:
            i = at.get(list[0][1])!;
            break;
          case 16:
            if (!read(list[0])) i = at.get(list[1][1])!;
            break;
          case 17:
            if (read(list[0])) i = at.get(list[1][1])!;
            break;
          case 24:
            pushed.unshift(read(list[0]));
            break;
          case 25: {
            const args = pushed;
            pushed = [];
            if (list[0][0] === 6) result = callGame(world, list[0][1], args);
            else run(list[0][1], args);
            break;
          }
          case 26:
            result = read(list[0]);
            return;
          case 27:
            break;
          case 28:
            return;
          case 29:
            write(list[0], read([1, list[1][1] + 4 * read(list[2])]));
            break;
          case 30:
            store(world, list[1][1] + 4 * read(list[2]), read(list[0]));
            break;
          default:
            throw new Error("Unknown operation " + operation);
        }
    }
  }
  return finish(world, () => run(entry, []));
}

type Step =
  | { kind: "do"; statement: Statement }
  | { kind: "jump"; to: { at: number }; unless?: Expression };

/** Lays statements out as steps, because a goto may enter any block. */
function lay(body: Statement[]) {
  const steps: Step[] = [],
    labels = new Map<number, { at: number }>();
  const label = (target: number) => {
    if (!labels.has(target)) labels.set(target, { at: -1 });
    return labels.get(target)!;
  };
  function add(
    list: Statement[],
    breakTo?: { at: number },
    next?: { at: number },
  ) {
    for (const statement of list)
      switch (statement.kind) {
        case "if": {
          const otherwise = { at: -1 },
            end = { at: -1 };
          steps.push({
            kind: "jump",
            to: otherwise,
            unless: statement.condition,
          });
          add(statement.body, breakTo, next);
          steps.push({ kind: "jump", to: end });
          otherwise.at = steps.length;
          add(statement.otherwise, breakTo, next);
          end.at = steps.length;
          break;
        }
        case "loop": {
          const top = { at: steps.length },
            test = { at: -1 },
            end = { at: -1 };
          if (statement.test === "before")
            steps.push({ kind: "jump", to: end, unless: statement.condition });
          add(statement.body, end, statement.test === "after" ? test : top);
          test.at = steps.length;
          if (statement.test === "after")
            steps.push({ kind: "jump", to: end, unless: statement.condition });
          steps.push({ kind: "jump", to: top });
          end.at = steps.length;
          break;
        }
        case "switch": {
          const end = { at: -1 };
          const starts = statement.cases.map(() => ({ at: -1 }));
          statement.cases.forEach((item, i) => {
            for (const { value } of item.values)
              steps.push({
                kind: "jump",
                to: starts[i],
                unless: {
                  kind: "binary",
                  operator: "!=",
                  left: statement.value,
                  right: { kind: "number", value },
                },
              });
          });
          const otherwise = statement.cases.findIndex((item) => item.otherwise);
          steps.push({ kind: "jump", to: starts[otherwise] ?? end });
          statement.cases.forEach((item, i) => {
            starts[i].at = steps.length;
            add(item.body, end, next);
          });
          end.at = steps.length;
          break;
        }
        case "label":
          label(statement.target).at = steps.length;
          break;
        case "goto":
          steps.push({ kind: "jump", to: label(statement.target) });
          break;
        case "break":
          steps.push({ kind: "jump", to: breakTo! });
          break;
        case "continue":
          steps.push({ kind: "jump", to: next! });
          break;
        default:
          steps.push({ kind: "do", statement });
      }
  }
  add(body);
  return steps;
}

export function runReadable(
  functions: EventFunction[],
  entry: number,
  world: Outside,
) {
  const plans = new Map(functions.map((item) => [item.offset, lay(item.body)]));
  let result = 0;
  function run(offset: number, args: number[]) {
    const locals = new Map(args.map((value, i) => [8 + 4 * i, value]));
    const steps = plans.get(offset)!;
    function value(source: Expression): number {
      switch (source.kind) {
        case "number":
          return source.value;
        case "text":
          return source.address;
        case "local":
          return locals.get(source.offset) ?? 0;
        case "state":
          return world.state.get(source.offset) ?? 0;
        case "element":
          return world.state.get(source.offset + 4 * value(source.index)) ?? 0;
        case "result":
          return result;
        case "unary": {
          const inner = value(source.value);
          return source.operator === "-"
            ? int(-inner)
            : source.operator === "!"
              ? Number(!inner)
              : ~inner;
        }
        case "binary": {
          const left = value(source.left);
          if (source.operator === "&&")
            return left ? Number(!!value(source.right)) : 0;
          return calculate(source.operator, left, value(source.right));
        }
        case "call": {
          // The game receives its arguments last to first.
          const args = source.args.map(() => 0);
          for (let i = args.length - 1; i >= 0; i--)
            args[i] = value(source.args[i]);
          if (source.native != null)
            result = callGame(world, source.native, args);
          else run(source.target!, args);
          return result;
        }
      }
    }
    for (let i = 0; i < steps.length;) {
      spend(world);
      const step = steps[i++];
      if (step.kind === "jump") {
        if (step.to.at < 0) throw new Error("A goto has no label");
        if (!step.unless || !value(step.unless)) i = step.to.at;
        continue;
      }
      const { statement } = step;
      switch (statement.kind) {
        case "assign": {
          const next = value(statement.value),
            { target } = statement;
          if (target.kind === "local") locals.set(target.offset, next);
          else if (target.kind === "state") store(world, target.offset, next);
          else if (target.kind === "element")
            store(world, target.offset + 4 * value(target.index), next);
          break;
        }
        case "call":
          value(statement.call);
          break;
        case "return":
          if (statement.value) result = value(statement.value);
          return;
      }
    }
  }
  return finish(world, () => run(entry, []));
}

function finish(world: Outside, run: () => void) {
  try {
    run();
    return { trace: world.trace, complete: true };
  } catch (error) {
    if (!(error instanceof Halt)) throw error;
    return { trace: world.trace, complete: false };
  }
}
