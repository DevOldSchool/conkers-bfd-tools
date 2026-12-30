import {
  decompile,
  visitExpressions,
  type EventFunction,
  type CallExpression,
  type Expression,
  type NumberExpression,
  type Statement,
  type StoredRow,
} from "./decompileEvents.ts";
import {
  ACTOR,
  CUTSCENE,
  actorOnly,
  cutsceneScene,
  gameCall,
  plainNatives,
  referenceClasses,
  type ArgumentForm,
  type Evidence,
} from "./gameCalls.ts";
import type { ValuePlace } from "./eventProgram.ts";
import {
  nameScenes,
  type ReferenceName,
  type ReferenceNames,
} from "./referenceNames.ts";
import {
  isNamedForm,
  type ActorSource,
  type ValueNames,
} from "./valueNames.ts";

export type NameEvidence = Evidence | "unknown";
/** A stored number that a script edit can replace. */
export interface EditableValue extends ValuePlace {
  value: number;
  form?: ArgumentForm;
  /** Set when the number asks for a new record. Actors are spawned by ID. */
  spawning?: boolean;
  /** Set when a cutscene is not one of the loaded scene. Null is not known. */
  scene?: number | null;
  /** The actors a behavior is for. */
  actors?: ActorSource[];
  /** What the script uses the number for, such as the call it is given to. */
  use?: string;
  /** Set when a wrong number can break the script, such as a loop's limit. */
  isControl?: boolean;
}
/** A run of text. Names carry their evidence and links carry a record ID. */
export interface CodePart {
  text: string;
  edit?: EditableValue;
  /** Text added to explain a number. The program does not hold it. */
  note?: boolean;
  /** The scenes a note applies to. */
  scenes?: string;
  evidence?: NameEvidence;
  asset?: string;
}
export interface CodeLine {
  /** The first stored command this line came from. Closing braces have none. */
  offset?: number;
  depth: number;
  parts: CodePart[];
}
export interface ReadableFunction {
  offset: number;
  name: string;
  /** When the game runs it. Empty for internal functions. */
  runs: string[];
  called: boolean;
  lines: CodeLine[];
}

/** Names a number by its kind and use, such as "setDrunk value". */
export function valueTitle({ form, value, spawning, use }: EditableValue) {
  if (form !== "scene" && form !== "reference") return use ?? "Value";
  let kind = "Scene";
  if (form === "reference")
    kind =
      (referenceClasses[referenceClass(value)] ?? "record")
        .replace(/[A-Z]/g, (letter) => " " + letter.toLowerCase())
        .replace(/^./, (letter) => letter.toUpperCase()) +
      (spawning ? " ID" : " number");
  return use ? kind + " · " + use : kind;
}
/** Records what numbers are used for. The nearest use to a number wins. */
const describe = (parts: CodePart[], use: string, isControl?: boolean) =>
  parts.map((part) =>
    part.edit && part.edit.use === undefined
      ? { ...part, edit: { ...part.edit, use, isControl } }
      : part,
  );

/** Stored in place of a number that a call should leave alone. */
export const keepValues: Partial<Record<ArgumentForm, number>> = {
  keep: 0x7fffffff,
  fixed: 0x78000000,
};
const CREATE = 3,
  QUERY = 5,
  ACT = 6;
/** Records whose number is also a catalog ID. */
const classAssets: Record<number, string> = {
  5: "program:",
  7: "sound:",
  10: "sequence:",
};
// The game picks an entry point by number: 150A3A70 passes 0 to 4.
const entryNames = [
  "When the event loads",
  "First update after loading",
  "Every update",
  "When the event ends",
  "When an already completed event loads",
];
const precedence: Record<string, number> = {
  "*": 10,
  "/": 10,
  "%": 10,
  "+": 9,
  "-": 9,
  "<<": 8,
  ">>": 8,
  "<": 7,
  ">": 7,
  "<=": 7,
  ">=": 7,
  "==": 6,
  "!=": 6,
  "&": 5,
  "^": 4,
  "|": 3,
  "&&": 2,
};
const opposite: Record<string, string> = {
  "<": ">=",
  ">": "<=",
  "<=": ">",
  ">=": "<",
  "==": "!=",
  "!=": "==",
};

const hex = (value: number) => value.toString(16).toUpperCase();
export const referenceClass = (value: number) => (value >>> 12) & 15;
const onlyActorsHandle = (native: number | undefined, value?: Expression) =>
  native != null && value?.kind === "number" && actorOnly(native, value.value);
const plain = (text: string): CodePart => ({ text });
const label = (offset: number) => "label_" + hex(offset);
const localName = (offset: number) =>
  offset >= 8 ? "arg" + (offset - 8) / 4 : "local_" + hex(-offset);

/**
 * Finds the values each local can hold where it is read. The compiler reuses a
 * local for unrelated values, so its other assignments say nothing here.
 */
function reachingValues(functions: EventFunction[]) {
  const held = new Map<Expression, Expression[]>();
  type Known = Map<number, Expression[]>;
  function note(value: Expression | undefined, known: Known) {
    if (!value) return;
    if (value.kind === "local" && known.has(value.offset))
      held.set(value, known.get(value.offset)!);
    children(value).forEach((child) => note(child, known));
  }
  /** Adds what a body that may run, or run again, can leave in each local. */
  function mayRun(known: Known, body: Statement[]) {
    visitStatements(body, (inner) => {
      if (inner.kind !== "assign" || inner.target.kind !== "local") return;
      const { offset } = inner.target;
      if (known.has(offset))
        known.set(offset, [...known.get(offset)!, inner.value]);
    });
  }
  function follow(body: Statement[], known: Known) {
    for (const statement of body)
      switch (statement.kind) {
        case "assign":
          note(statement.value, known);
          note(statement.target, known);
          if (statement.target.kind === "local")
            known.set(statement.target.offset, [statement.value]);
          break;
        case "call":
          note(statement.call, known);
          break;
        case "return":
          note(statement.value, known);
          break;
        case "if":
          note(statement.condition, known);
          follow(statement.body, new Map(known));
          follow(statement.otherwise, new Map(known));
          mayRun(known, statement.body);
          mayRun(known, statement.otherwise);
          break;
        case "loop":
          mayRun(known, statement.body);
          note(statement.condition, known);
          follow(statement.body, new Map(known));
          break;
        case "switch":
          note(statement.value, known);
          for (const item of statement.cases) mayRun(known, item.body);
          for (const item of statement.cases) follow(item.body, new Map(known));
          break;
        case "label":
          // A jump can arrive here with other values.
          known.clear();
      }
  }
  for (const { body } of functions) follow(body, new Map());
  return held;
}
const children = (value: Expression): Expression[] =>
  value.kind === "call"
    ? value.args
    : value.kind === "binary"
      ? [value.left, value.right]
      : value.kind === "unary"
        ? [value.value]
        : value.kind === "element"
          ? [value.index]
          : [];

/**
 * Works out what kind of record each variable refers to. Every value stored in
 * it must agree: a spawn result, a written reference or another such variable.
 * A variable whose values are unclear is an actor when the program asks it for
 * something that only actors handle.
 */
function referenceKinds(functions: EventFunction[]) {
  const sources = new Map<string, [string, Expression][]>();
  const usedAsActor = new Set<string>();
  const held = reachingValues(functions);
  const slot = (scope: string, target: Expression) =>
    target.kind === "local"
      ? scope + ":" + target.offset
      : target.kind === "state" || target.kind === "element"
        ? "state:" + target.offset
        : undefined;
  const add = (key: string, scope: string, value: Expression) => {
    if (!sources.has(key)) sources.set(key, []);
    sources.get(key)!.push([scope, value]);
  };
  for (const item of functions) {
    const scope = String(item.offset);
    visitStatements(item.body, (statement) => {
      if (statement.kind === "assign")
        add(slot(scope, statement.target)!, scope, statement.value);
      if (statement.kind === "return" && statement.value)
        add("return:" + scope, scope, statement.value);
    });
    visitCalls(item.body, (call) => {
      const [subject, operation] = call.args;
      const used = subject && slot(scope, subject);
      if (used && onlyActorsHandle(call.native, operation))
        usedAsActor.add(used);
      if (call.target != null)
        call.args.forEach((value, i) =>
          add(call.target + ":" + (8 + 4 * i), scope, value),
        );
    });
  }
  const known = new Map<string, number | undefined>();
  /** The class these values share. "mixed" when two of them differ. */
  function agree(list: [string, Expression][], path: Set<unknown>) {
    let found: number | null = null,
      unclear = !list.length;
    for (const [scope, value] of list) {
      const next = classOf(scope, value, path);
      if (next === null) continue;
      if (next === undefined) unclear = true;
      else if (found !== null && found !== next) return "mixed";
      else found = next;
    }
    return { found, unclear };
  }
  /** A class, null when the value says nothing, or undefined when unclear. */
  function classOf(
    scope: string,
    value: Expression,
    path: Set<unknown>,
  ): number | null | undefined {
    switch (value.kind) {
      case "number":
        // Small and negative numbers mark an empty variable.
        return value.value < 0x1000 || value.value > 0xffff
          ? null
          : referenceClass(value.value);
      case "call": {
        const [first, operation] = value.args;
        if (value.target != null)
          return slotClass("return:" + value.target, path);
        if (!first) return undefined;
        // Creating something returns a reference of the kind asked for.
        if (value.native === CREATE) return classOf(scope, first, path);
        if (value.native !== QUERY || operation?.kind !== "number")
          return undefined;
        const asked = onlyActorsHandle(QUERY, operation)
          ? ACTOR
          : classOf(scope, first, path);
        return asked == null
          ? undefined
          : gameCall(QUERY, asked, operation.value)?.refersTo;
      }
      case "binary": {
        // An index added to a reference stays the same kind of reference.
        const { operator, left, right } = value;
        const [first, second] = [left, right].map((side) =>
          classOf(scope, side, path),
        );
        // Adding small numbers still says nothing, as in a loop that counts up.
        if (first === null && second === null) return null;
        if (operator === "+" || operator === "|") {
          // A written reference gives its class to whatever is added to it.
          if (left.kind === "number" && first != null) return first;
          if (right.kind === "number" && second != null) return second;
          return first == null || second == null
            ? (first ?? second ?? undefined)
            : undefined;
        }
        if (operator === "-") return second == null ? first : undefined;
        // Masking with 0xFFFF only drops the sign.
        return operator === "&" &&
          right.kind === "number" &&
          (right.value & 0xffff) === 0xffff
          ? first
          : undefined;
      }
      case "local":
      case "state":
      case "element": {
        if (path.has(value)) return null;
        const values = held.get(value);
        const now =
          values &&
          agree(
            values.map((item) => [scope, item]),
            new Set(path).add(value),
          );
        return now && now !== "mixed" && !now.unclear && now.found !== null
          ? now.found
          : slotClass(slot(scope, value)!, path);
      }
      default:
        return undefined;
    }
  }
  function slotClass(
    key: string,
    path: Set<unknown>,
  ): number | null | undefined {
    if (path.has(key)) return null;
    if (known.has(key)) return known.get(key);
    const all = agree(sources.get(key) ?? [], new Set(path).add(key));
    if (all === "mixed") return undefined;
    if (usedAsActor.has(key))
      return all.found === null || all.found === ACTOR ? ACTOR : undefined;
    return all.unclear ? undefined : all.found;
  }
  for (const key of new Set([...sources.keys(), ...usedAsActor]))
    known.set(key, slotClass(key, new Set()) ?? undefined);
  /** How each actor a value can hold was chosen. Undefined when unclear. */
  function actorsOf(
    scope: string,
    value: Expression,
    path: Set<unknown> = new Set(),
  ): ActorSource[] | undefined {
    const all = (list: [string, Expression][], key: unknown) => {
      const next = new Set(path).add(key);
      const found = list.map(([from, item]) => actorsOf(from, item, next));
      return found.length && found.every((item) => item !== undefined)
        ? found.flat()
        : undefined;
    };
    switch (value.kind) {
      case "number":
        return referenceClass(value.value) === ACTOR && value.value <= 0xffff
          ? [{ index: value.value & 0xfff, spawning: false }]
          : // Anything else marks an empty variable.
            [];
      case "call": {
        const [first] = value.args;
        if (value.target != null) {
          const key = "return:" + value.target;
          return path.has(key) ? [] : all(sources.get(key) ?? [], key);
        }
        const operation = value.args[1];
        const isById =
          value.native === CREATE ||
          (value.native === QUERY &&
            operation?.kind === "number" &&
            gameCall(QUERY, ACTOR, operation.value)?.byId);
        return isById && first
          ? actorsOf(scope, first, path)?.map(({ index }) => ({
              index,
              spawning: true,
            }))
          : undefined;
      }
      case "binary": {
        // An actor's class is added to its position to make a reference.
        const { operator, left, right } = value;
        return ["|", "+"].includes(operator) &&
          right.kind === "number" &&
          right.value === ACTOR << 12
          ? actorsOf(scope, left, path)
          : undefined;
      }
      case "local":
      case "state":
      case "element": {
        const key = slot(scope, value)!;
        if (path.has(value) || path.has(key)) return [];
        const values = held.get(value);
        return (
          (values &&
            all(
              values.map((item) => [scope, item]),
              value,
            )) ??
          all(sources.get(key) ?? [], key)
        );
      }
      default:
        return undefined;
    }
  }
  return {
    kindOf: (scope: string, value: Expression) =>
      classOf(scope, value, new Set()) ?? undefined,
    actorsOf: (scope: string, value: Expression) => actorsOf(scope, value),
  };
}

function visitStatements(
  list: Statement[],
  visit: (statement: Statement) => void,
) {
  for (const statement of list) {
    visit(statement);
    if (statement.kind === "if" || statement.kind === "loop")
      visitStatements(statement.body, visit);
    if (statement.kind === "if") visitStatements(statement.otherwise, visit);
    if (statement.kind === "switch")
      for (const item of statement.cases) visitStatements(item.body, visit);
  }
}
function visitCalls(list: Statement[], visit: (call: CallExpression) => void) {
  visitExpressions(list, (value) => {
    if (value.kind === "call") visit(value);
  });
}

/** Turns one stored event program into readable functions. */
export function readableProgram(
  rows: StoredRow[],
  strings: Record<number, string>,
  entrypoints: number[],
  names: ReferenceNames = () => [],
  values?: ValueNames,
): ReadableFunction[] {
  const functions = decompile(rows, entrypoints);
  const { kindOf, actorsOf } = referenceKinds(functions);
  // A switch on one of these picks what the script does next.
  const switched = new Set<string>();
  const variable = (scope: string, value: Expression) =>
    value.kind === "state"
      ? "state:" + value.offset
      : value.kind === "local"
        ? scope + ":" + value.offset
        : undefined;
  for (const item of functions)
    visitStatements(item.body, (statement) => {
      const name =
        statement.kind === "switch" &&
        variable(String(item.offset), statement.value);
      if (name) switched.add(name);
    });

  function readable(item: EventFunction): ReadableFunction {
    const scope = String(item.offset);
    const lines: CodeLine[] = [];

    /** What a reference stands for, such as a character. Empty if unknown. */
    const notes = (value: number, spawning?: boolean, other?: number | null) =>
      comment(names(referenceClass(value), value & 0xfff, spawning, other));
    const comment = (list: ReferenceName[]): CodePart[] =>
      list.flatMap((name, i, all) => [
        { text: i ? " or " : " /* ", note: true },
        {
          text: name.text,
          note: true,
          asset: name.asset,
          scenes: nameScenes(name),
        },
        ...(i === all.length - 1 ? [{ text: " */", note: true }] : []),
      ]);
    const editable = (
      { value, place }: NumberExpression,
      form?: ArgumentForm,
      spawning?: boolean,
      scene?: number | null,
    ): Pick<CodePart, "edit"> | undefined =>
      place && { edit: { ...place, value, form, spawning, scene } };
    /** `actor(3)`, or null when the number holds no reference. */
    function reference(
      stored: NumberExpression,
      spawning?: boolean,
      other?: number | null,
    ): CodePart[] | null {
      const { value } = stored;
      if (value < 0x1000 || value > 0xffff) return null;
      const kind = referenceClass(value),
        index = value & 0xfff;
      const name = referenceClasses[kind];
      const start = (name ?? "class" + kind) + "(";
      const known = notes(value, spawning, other),
        edit = editable(stored, "reference", spawning, other);
      if (known.length)
        return [
          plain(start),
          { text: String(index), ...edit },
          ...known,
          plain(")"),
        ];
      return [
        {
          text: start + index + ")",
          ...edit,
          evidence: name ? undefined : "unknown",
          asset: classAssets[kind] && classAssets[kind] + index,
        },
      ];
    }
    function number(
      stored: NumberExpression,
      form?: ArgumentForm,
      actors?: ActorSource[],
    ): CodePart[] {
      const { value } = stored,
        edit = editable(stored, form);
      if (isNamedForm(form))
        return [
          {
            text: String(value),
            ...(edit && { edit: { ...edit.edit!, actors } }),
          },
          ...comment(values?.names(form, value, actors) ?? []),
        ];
      if (form && keepValues[form] === value)
        return [{ text: "keep", ...edit }];
      if (form === "fixed")
        return [{ text: String(+(value / 65536).toFixed(4)), ...edit }];
      if (form === "hex") return [{ text: "0x" + hex(value >>> 0), ...edit }];
      if (form === "scene")
        return [{ text: String(value), asset: "scene:" + value, ...edit }];
      return (
        (form === "reference" && reference(stored)) || [
          { text: String(value), ...editable(stored) },
        ]
      );
    }
    /** Arguments of a call. `before` counts the ones already written. */
    const list = (
      name: string,
      values: Expression[],
      forms: ArgumentForm[] = [],
      before = 0,
      actors?: ActorSource[],
    ) =>
      values.flatMap((value, i) => {
        const total = before + values.length;
        return [
          ...(i ? [plain(", ")] : []),
          ...describe(
            print(value, forms[i], 0, actors),
            name +
              " value" +
              (total > 1 ? ` ${before + i + 1} of ${total}` : ""),
          ),
        ];
      });
    const named = (
      name: string,
      evidence: NameEvidence,
      args: CodePart[],
    ): CodePart[] => [
      { text: name, evidence },
      plain("("),
      ...args,
      plain(")"),
    ];

    /** What a create, remove, query or action call asks of which record. */
    function resolve({ native, args: [subject, operation] }: CallExpression) {
      if (native == null || native < CREATE || native > ACT || !subject)
        return undefined;
      const literal = subject.kind === "number";
      const kind = literal
        ? referenceClass(subject.value)
        : (kindOf(scope, subject) ??
          (onlyActorsHandle(native, operation) ? ACTOR : undefined));
      const number = operation?.kind === "number" ? operation.value : undefined;
      return {
        literal,
        number,
        known:
          kind == null
            ? undefined
            : gameCall(
                native,
                kind,
                number,
                literal ? subject.value & 0xfff : undefined,
              ),
      };
    }
    function call(value: CallExpression): CodePart[] {
      const { native, args } = value;
      if (native == null) {
        const name = "sub_" + hex(value.target!);
        return [plain(name + "("), ...list(name, args), plain(")")];
      }
      const [subject] = args;
      const resolved = resolve(value);
      if (!resolved) {
        const known = plainNatives[native];
        const name = known?.name ?? "native" + native;
        return named(
          name,
          known?.evidence ?? "unknown",
          list(name, args, known?.forms),
        );
      }
      const { literal, number, known } = resolved;
      const acts = native === QUERY || native === ACT;
      // A variable's kind is worked out, so its call names are too.
      const evidence = known
        ? literal
          ? known.evidence
          : "inferred"
        : "unknown";
      const plays =
          native === ACT &&
          subject.kind === "number" &&
          referenceClass(subject.value) === CUTSCENE,
        other = plays
          ? cutsceneScene(
              number ?? null,
              args
                .slice(2)
                .map((item) => (item.kind === "number" ? item.value : null)),
            )
          : undefined;
      const target =
        (subject.kind === "number" && reference(subject, known?.byId, other)) ||
        print(subject, "reference", acts || !known ? 11 : 0);
      if (!acts) {
        if (!known) {
          const verb = native === CREATE ? "create" : "remove";
          return [
            ...describe(target, verb),
            plain("."),
            ...named(verb, "unknown", list(verb, args.slice(1))),
          ];
        }
        const first =
          subject.kind === "number"
            ? [
                {
                  text: String(subject.value & 0xfff),
                  ...editable(subject, "reference", native === CREATE),
                },
                ...notes(subject.value, native === CREATE),
              ]
            : target;
        const rest = list(known.name, args.slice(1), known.forms, 1);
        return named(known.name, evidence, [
          ...describe(first, known.name),
          ...(rest.length ? [plain(", "), ...rest] : []),
        ]);
      }
      const rest = args.slice(2);
      if (known)
        return [
          ...(known.global && literal
            ? []
            : [...describe(target, known.name), plain(".")]),
          ...named(
            known.name,
            evidence,
            list(known.name, rest, known.forms, 0, actorsOf(scope, subject)),
          ),
        ];
      const verb = (native === QUERY ? "query" : "action") + (number ?? "");
      return [
        ...describe(target, verb),
        plain("."),
        ...named(
          verb,
          "unknown",
          list(verb, number != null ? rest : args.slice(1)),
        ),
      ];
    }

    /** A number beside a query is shown the way its answer is stored. */
    function answerForm(operator: string, other: Expression) {
      if (
        other.kind !== "call" ||
        ["*", "/", "%", "<<", ">>"].includes(operator)
      )
        return undefined;
      const form = resolve(other)?.known?.answer;
      // Only a whole answer has a name.
      return isNamedForm(form) && !["==", "!="].includes(operator)
        ? undefined
        : form;
    }
    const answerActors = (other: Expression) =>
      other.kind === "call" && other.args.length
        ? actorsOf(scope, other.args[0])
        : undefined;
    function print(
      value: Expression,
      form?: ArgumentForm,
      within = 0,
      actors?: ActorSource[],
    ): CodePart[] {
      switch (value.kind) {
        case "number":
          return number(value, form, actors);
        case "text":
          return [plain(JSON.stringify(strings[value.address] ?? ""))];
        case "local":
          return [plain(localName(value.offset))];
        case "state":
          return [plain("state_" + hex(value.offset))];
        case "element":
          return [
            plain("state_" + hex(value.offset) + "["),
            ...describe(print(value.index), "List position", true),
            plain("]"),
          ];
        case "result":
          return [plain("result")];
        case "call":
          return call(value);
        case "unary": {
          const inner = value.value;
          if (value.operator === "!") {
            if (inner.kind === "binary" && opposite[inner.operator])
              return print(
                { ...inner, operator: opposite[inner.operator] },
                undefined,
                within,
              );
          }
          return [plain(value.operator), ...print(inner, undefined, 11)];
        }
        case "binary": {
          const level = precedence[value.operator];
          const { left, right } = value;
          // Part of a sum is not the number that a name belongs to.
          const outer = isNamedForm(form) ? undefined : form;
          const parts = [
            ...print(
              left,
              outer ?? answerForm(value.operator, right),
              level,
              answerActors(right),
            ),
            plain(" " + value.operator + " "),
            ...print(
              right,
              outer ?? answerForm(value.operator, left),
              level + 1,
              answerActors(left),
            ),
          ];
          return level < within ? [plain("("), ...parts, plain(")")] : parts;
        }
      }
    }
    /** A test only cares about zero, so a double negation adds nothing. */
    const test = (value: Expression): CodePart[] =>
      value.kind === "unary" &&
      value.operator === "!" &&
      value.value.kind === "unary" &&
      value.value.operator === "!"
        ? test(value.value.value)
        : print(value);

    function write(body: Statement[], depth: number) {
      const line = (offset: number | undefined, ...parts: CodePart[]) =>
        lines.push({ offset, depth, parts });
      for (const statement of body) {
        const { offset } = statement;
        switch (statement.kind) {
          case "assign": {
            const { target, value } = statement;
            const stored =
              value.kind === "number" && kindOf(scope, target) != null
                ? print(value, "reference")
                : print(value);
            const written = print(target),
              name = written.map((part) => part.text).join("");
            // A counter that a loop moves on, such as local_4 = local_4 + 1.
            const isStep =
              target.kind === "local" &&
              value.kind === "binary" &&
              ["+", "-"].includes(value.operator) &&
              value.left.kind === "local" &&
              value.left.offset === target.offset;
            line(
              offset,
              ...written,
              plain(" = "),
              ...describe(
                stored,
                (isStep ? "Step of " : "Value of ") + name,
                isStep || switched.has(variable(scope, target)!),
              ),
            );
            break;
          }
          case "call":
            line(offset, ...call(statement.call));
            break;
          case "return":
            line(
              offset,
              plain(statement.value ? "return " : "return"),
              ...(statement.value
                ? describe(print(statement.value), "Returned value")
                : []),
            );
            break;
          case "goto":
            line(offset, plain("goto " + label(statement.target)));
            break;
          case "label":
            line(offset, plain(label(statement.target) + ":"));
            break;
          case "break":
          case "continue":
            line(offset, plain(statement.kind));
            break;
          case "if": {
            let current = statement;
            line(
              offset,
              plain("if ("),
              ...describe(test(current.condition), "Value in a condition"),
              plain(") {"),
            );
            write(current.body, depth + 1);
            while (current.otherwise.length) {
              const [next] = current.otherwise;
              if (current.otherwise.length > 1 || next.kind !== "if") {
                line(undefined, plain("} else {"));
                write(current.otherwise, depth + 1);
                break;
              }
              line(
                next.offset,
                plain("} else if ("),
                ...describe(test(next.condition), "Value in a condition"),
                plain(") {"),
              );
              write(next.body, depth + 1);
              current = next;
            }
            line(undefined, plain("}"));
            break;
          }
          case "switch":
            line(
              offset,
              plain("switch ("),
              ...print(statement.value),
              plain(") {"),
            );
            for (const item of statement.cases) {
              const names = item.values.flatMap((value, i) => [
                plain((i ? " " : "") + "case "),
                ...describe(
                  print(
                    value,
                    answerForm("==", statement.value),
                    0,
                    answerActors(statement.value),
                  ),
                  "Case",
                  true,
                ),
                plain(":"),
              ]);
              if (item.otherwise)
                names.push(plain((names.length ? " " : "") + "default:"));
              lines.push({
                offset: item.body[0]?.offset,
                depth: depth + 1,
                parts: names,
              });
              write(item.body, depth + 2);
            }
            line(undefined, plain("}"));
            break;
          case "loop":
            if (statement.test === "after") {
              line(offset, plain("do {"));
              write(statement.body, depth + 1);
              line(
                undefined,
                plain("} while ("),
                ...describe(
                  test(statement.condition!),
                  "Value in a loop condition",
                  true,
                ),
                plain(")"),
              );
              break;
            }
            line(
              offset,
              plain("while ("),
              ...(statement.condition
                ? describe(
                    test(statement.condition),
                    "Value in a loop condition",
                    true,
                  )
                : [plain("true")]),
              plain(") {"),
            );
            write(statement.body, depth + 1);
            line(undefined, plain("}"));
            break;
        }
      }
    }
    write(item.body, 0);
    const parameters = Array.from(
      { length: item.parameters },
      (_, i) => "arg" + i,
    );
    return {
      offset: item.offset,
      name: "sub_" + hex(item.offset) + "(" + parameters.join(", ") + ")",
      runs: item.entries.map((entry) => entryNames[entry] ?? "Entry " + entry),
      called: item.called,
      lines,
    };
  }
  return functions.map(readable);
}
