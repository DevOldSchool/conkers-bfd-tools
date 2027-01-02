import { displayText } from "../audio/dialogue.ts";
import {
  captionStyles,
  columnAction,
  SUNLIGHT,
  trackKind,
  eventKind,
  command,
  type Cutscene,
  type CutsceneEvent,
  type CutsceneTrack,
} from "./cutscene.ts";
import { fadeLabel } from "./cutsceneFades.ts";

type Described = Pick<CutsceneEvent, "kind" | "value" | "arguments">;
type Label = (event: Described, texts: string[]) => string | undefined;

/** Kinds with an established purpose (1502460C, 15029BB8). */
const kinds: Record<number, Label> = {
  0: ({ value }) => `Time ${value}`,
  1: ({ value }) => `Body version ${value}`,
  // The game does not read which animation a mark is for (15029BB8).
  2: ({ value, arguments: [mark, isHeld] }) => {
    if (mark)
      return mark === 1 && isHeld === 1
        ? "End of an animation, which then holds"
        : "End of a run of an animation";
    return `Animation ${value}${isHeld ? ", held at its first pose" : ""}`;
  },
  3: ({ value }) => `Cut to track ${value}`,
  [eventKind.sound]: ({ value }) => `Sound effect ${value}`,
  7: ({ value, arguments: [action] }, texts) =>
    action === 0
      ? `Subtitle: ${displayText(texts[value] ?? "") || value}`
      : action === 1
        ? "Close subtitle"
        : "Next subtitle page",
  [eventKind.music]: ({ value, arguments: [action] }) =>
    `${{ 0: "Music", 9: "Stop music" }[action] ?? "Adjust music"} ${value}`,
  4: ({ value, arguments: [end] }) =>
    end ? "End of mouth shape" : `Mouth shape ${value}`,
  9: () => "Eyes",
  [eventKind.loop]: ({ value, arguments: [marker] }) =>
    [
      `Looping sound ${value}`,
      `End of looping sound ${value}`,
      `Looping sound ${value} has faded in`,
      `Looping sound ${value} starts to fade out`,
    ][marker],
  [eventKind.speech]: ({ value, arguments: [action] }) =>
    [
      `Speech ${value}`,
      `Speech ${value} starts to fade`,
      `Speech ${value} has faded`,
      `Stop speech ${value}`,
      `Pause speech ${value}`,
      `Speech ${value} goes on`,
    ][action] ?? `Speech ${value}`,
  12: ({ value }) => `Expression ${value}`,
  [eventKind.attach]: ({ value, arguments: [action] }) =>
    [`Attachment ${value + 1}`, `Remove attachment ${value + 1}`][action] ??
    `Picture of attachment ${value + 1}`,
  17: ({ value, arguments: [on] }) =>
    [
      on ? "Face along the path" : "Stop facing along the path",
      on ? "Turn the head" : "Stop turning the head",
    ][value],
};
const commands: Record<number, Label> = {
  [command.fade]: ({ arguments: numbers }) => fadeLabel(numbers),
  [command.showEveryone]: ({ arguments: [end] }) =>
    end ? "Hide other characters" : "Show other characters",
  [command.animationEvents]: ({ arguments: [off] }) =>
    off ? "Events of animations off" : "Events of animations on",
  [command.remove]: ({ arguments: [remove] }) =>
    remove ? "Remove character" : "Character dies",
  [command.attach]: ({ arguments: [end, , actor] }) =>
    end ? "Let go" : `Held by actor ${actor}`,
  [command.jaw]: ({ arguments: [closes, how] }) =>
    closes ? "Close jaw" : how === 1 ? "Open jaw" : "Move jaw",
  [command.facePicture]: () => "Face picture",
  [command.speaker]: () => "Speech moves this mouth",
  [command.showObject]: ({ arguments: [on] }) =>
    on ? "Show object" : "Hide object",
  [command.effectsVolume]: () => "Volume of sound effects",
  [command.plainSky]: () => "Sky of one color",
  [command.hideSky]: ({ arguments: [on] }) => (on ? "Show sky" : "Hide sky"),
  [command.darkSky]: ({ arguments: [off] }) =>
    off ? "End of dark sky" : "Dark sky",
  [command.harbourSky]: () => "Sky after the harbour",
  [command.hideLevel]: ({ arguments: [on] }) =>
    on ? "Show level" : "Hide level",
  [command.effect]: ({ arguments: [effect, isDay] }) => {
    if (effect === SUNLIGHT) return isDay ? "Day" : "Night";
    if (effect === columnAction.start) return "Liquid starts to pour";
    return effect === columnAction.stop ? "Liquid stops" : undefined;
  },
  [command.nextScript]: ({ arguments: [slot] }) =>
    `Continue with script ${slot}`,
  [command.nearLimit]: () => "Near view limit",
  [command.changeScene]: () => "Change scene",
  [command.farLimit]: () => "Far view limit",
  [command.caption]: ({ arguments: [action, style, index] }, texts) => {
    if (!captionStyles.includes(style)) return;
    if (action === 0)
      return `Caption: ${displayText(texts[index] ?? "") || index}`;
    return action === 1 ? "End of caption" : "Next caption page";
  },
};

/** Nothing if its purpose is not known. */
export const eventName: Label = (event, texts) =>
  event.kind === eventKind.command
    ? commands[event.value]?.(event, texts)
    : kinds[event.kind]?.(event, texts);
export const eventLabel = (event: Described, texts: string[] = []) =>
  eventName(event, texts) ??
  (event.kind === eventKind.command
    ? `Command 0x${event.value.toString(16).toUpperCase()}`
    : `Event kind ${event.kind}`);

/** What Studio plays of an actor's events. A turn has two known values. */
const actorEvents = ({ kind, value, arguments: [action] }: CutsceneEvent) =>
  kind === eventKind.animation ||
  kind === eventKind.mouthShape ||
  kind === eventKind.eyes ||
  kind === eventKind.expression ||
  // Adding or removing parts. The other actions change their picture.
  (kind === eventKind.attach && action <= 1) ||
  (kind === eventKind.turn && value <= 1) ||
  (kind === eventKind.command && actorCommands.includes(value));
const actorCommands = [
  command.remove,
  command.jaw,
  command.attach,
  command.facePicture,
  command.speaker,
];

/** Events that change what the game shows or plays, but Studio does not. */
export function eventsNotShown({ events, tracks }: Cutscene) {
  return events.filter((event) => {
    const { track, kind, value } = event,
      subject = tracks[track]?.kind;
    if (
      kind === eventKind.cut ||
      kind === eventKind.subtitle ||
      kind === eventKind.speech ||
      kind === eventKind.music ||
      kind === eventKind.sound ||
      kind === eventKind.loop
    )
      return false;
    if (kind === eventKind.command) {
      if (
        value === command.start ||
        value === command.fade ||
        value === command.showEveryone ||
        value === command.effectsVolume ||
        value === command.plainSky ||
        value === command.hideSky ||
        value === command.darkSky ||
        value === command.harbourSky ||
        value === command.hideLevel
      )
        return false;
      if (value === command.showObject) return subject !== trackKind.prop;
      if (value === command.effect)
        return !Object.values(columnAction).includes(event.arguments[0]);
      if (value === command.caption)
        return !captionStyles.includes(event.arguments[1]);
    }
    return subject !== trackKind.actor || !actorEvents(event);
  });
}

const trackNames: Record<number, string> = {
  [trackKind.actor]: "Actor",
  [trackKind.prop]: "Object",
  [trackKind.light]: "Light",
};
export function trackLabel(track: CutsceneTrack | undefined, index: number) {
  if (track?.kind === trackKind.camera) return `Camera ${index}`;
  if (track?.kind === trackKind.set) return "Whole set";
  const name = track && trackNames[track.kind];
  return name ? `${name} ${track.subject}` : `Track ${index}`;
}
