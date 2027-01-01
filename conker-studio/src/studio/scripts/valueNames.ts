import type { Asset, Catalog } from "../types.ts";
import props from "./attachmentProps.json" with { type: "json" };
import { characterModel, type Behaviors } from "./behaviorNames.ts";
import { numberNames, type ArgumentForm } from "./gameCalls.ts";
import { NO_MODEL, recordTitle, type ReferenceName } from "./referenceNames.ts";
import { scriptScenes } from "./scriptScenes.ts";

/** How a script chose an actor. Actors are spawned by ID but used by position. */
export interface ActorSource {
  index: number;
  spawning: boolean;
}
export interface NamedValue {
  value: number;
  text: string;
  asset?: string;
}
/** Names plain numbers that stand for something, such as a behavior. */
export interface ValueNames {
  names: (
    form: ArgumentForm | undefined,
    value: number,
    actors?: ActorSource[],
  ) => ReferenceName[];
  /** Every number that works in place of the original one. */
  choices: (
    form: ArgumentForm | undefined,
    original: number,
    actors?: ActorSource[],
  ) => NamedValue[];
  /** The characters whose behaviors are known, for an actor that runs one. */
  behaviorOwners: (original: number, actors?: ActorSource[]) => string[];
}

const NO_BEHAVIOR = 0;
/** The names of a form that means the same everywhere. */
const fixedNames = (form?: ArgumentForm): Record<number, string> | undefined =>
  form && form in numberNames
    ? numberNames[form as keyof typeof numberNames]
    : undefined;
/** Says if the game runs the behavior a number names. */
export const runsBehavior = (form?: ArgumentForm) =>
  form === "behavior" || form === "nearBehavior";
const isBehavior = (form?: ArgumentForm) =>
  runsBehavior(form) || form === "behaviorKey";
/** Says if a number means nothing without its place in a list of names. */
export const isNamedForm = (form?: ArgumentForm) =>
  !!fixedNames(form) ||
  isBehavior(form) ||
  form === "attachment" ||
  form === "character";

/** The only set that adds another actor, character 48, instead of props. */
const CHILD_ACTOR_SET = 2,
  CHILD_ACTOR = 48;
/** The records of the parts in an attachment set. */
export const attachmentModels = (set: number) =>
  set === CHILD_ACTOR_SET
    ? ["model:" + characterModel(CHILD_ACTOR)]
    : (props[set] ?? []).map(
        (entry) => `model:09-${String(entry).padStart(4, "0")}-00`,
      );

export function valueNames(
  catalog: Pick<Catalog, "records" | "actors">,
  script: Asset,
  behaviors: Behaviors,
): ValueNames {
  const { records, actors } = catalog;
  const scenes = scriptScenes(script);

  /** The characters that an actor can be in the script's scenes. */
  function characters(sources: ActorSource[] = []) {
    const found = new Set<number>();
    for (const { index, spawning } of sources)
      for (const scene of scenes) {
        const list = actors[scene] ?? [];
        // 15097910 keeps the low byte of the ID.
        const id = index & 0xff;
        const actor = spawning
          ? id && list.find((item) => item.id === id)
          : list[index];
        if (actor && actor.character !== NO_MODEL)
          found.add(actor.character ?? 0);
      }
    return [...found];
  }
  /** Leaves out characters from scenes where the script cannot use this one. */
  function withBehavior(value: number, sources?: ActorSource[]) {
    const known = characters(sources).filter((id) => behaviors.has(id));
    const having = known.filter((id) => behaviors.get(id)!.has(value));
    return having.length ? having : known;
  }
  function attachment(value: number): NamedValue | undefined {
    const models = attachmentModels(value);
    const text = models
      .map((id) => recordTitle(records, id))
      // An unnamed model's title is only its number.
      .filter((title) => title && !/^09-\d{4}-\d{2}$/.test(title))
      .join(" and ");
    return text
      ? { value, text, asset: models.length === 1 ? models[0] : undefined }
      : undefined;
  }
  function character(value: number): NamedValue | undefined {
    const asset = "model:" + characterModel(value),
      text = recordTitle(records, asset);
    return text ? { value, text, asset } : undefined;
  }
  function behavior(value: number, sources?: ActorSource[]) {
    const texts = withBehavior(value, sources).map((id) =>
      behaviors.get(id)!.get(value),
    );
    return [...new Set(texts.flatMap((text) => text || []))];
  }

  const names: ValueNames["names"] = (form, value, sources) => {
    const fixed = fixedNames(form)?.[value];
    if (fixed) return [{ text: fixed, scenes: [] }];
    if (form === "nearBehavior" && value === NO_BEHAVIOR)
      return [{ text: "none", scenes: [] }];
    if (isBehavior(form))
      return behavior(value, sources).map((text) => ({ text, scenes: [] }));
    const found =
      form === "attachment"
        ? attachment(value)
        : form === "character"
          ? character(value)
          : undefined;
    return found ? [{ text: found.text, asset: found.asset, scenes: [] }] : [];
  };
  /** The behaviors that every possible actor has. */
  function shared(original: number, sources?: ActorSource[]): NamedValue[] {
    const [first, ...rest] = withBehavior(original, sources).map((id) =>
      behaviors.get(id)!,
    );
    return [...(first?.keys() ?? [])]
      .filter((key) => rest.every((item) => item.has(key)))
      .map((value) => ({
        value,
        text: behavior(value, sources).join(" or ") || "not described",
      }));
  }
  const named = (values: Iterable<number>, form?: ArgumentForm) =>
    [...values].flatMap((value) =>
      names(form, value).map(({ text }) => ({ value, text })),
    );
  return {
    names,
    choices(form, original, sources) {
      const fixed = fixedNames(form);
      if (fixed) return named(Object.keys(fixed).map(Number), form);
      if (form === "attachment") return named(props.keys(), form);
      if (form === "character") {
        const ids = [...records.keys()].flatMap((id) => {
          const match = /^model:01-(\d{4})-00$/.exec(id);
          return match ? [Number(match[1])] : [];
        });
        return named(
          ids.sort((a, b) => a - b),
          form,
        );
      }
      if (!isBehavior(form)) return [];
      const list = shared(original, sources);
      return form === "nearBehavior" && list.length
        ? [{ value: NO_BEHAVIOR, text: "none" }, ...list]
        : list;
    },
    behaviorOwners: (original, sources) =>
      withBehavior(original, sources).map(
        (id) =>
          recordTitle(records, "model:" + characterModel(id)) ??
          "character " + id,
      ),
  };
}
