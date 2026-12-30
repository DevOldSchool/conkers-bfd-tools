import type { Asset, Edge, Playback } from "../types.ts";
// US scene command tracks share a clock. The stream selector is explicit,
// but associating a speech bubble with a particular playback is inferred.
export const displayText = (text: string) =>
  text
    .replace(
      /[\xb2-\xb5]/g,
      (character) => "@#!%"[character.charCodeAt(0) - 178],
    )
    // The pictures of two buttons.
    .replaceAll("\xa9", " B ")
    .replaceAll("\xaf", " L ")
    .replace(/[\xa1-\xaf\xbe\xbf]/g, "")
    .replaceAll("\xbd", " / ")
    .replace(/\s+/g, " ")
    .trim();
/** Sounds are numbered from 1 and the records of the bank from 0. */
export const effectRecord = (sound: number) => `bank:0:${sound - 1}`;
export function indexDialogue(
  script: Asset,
  records: Map<string, Asset>,
  link: (
    from: string,
    to: string,
    role: string,
    evidence: string,
    details: Partial<Edge>,
  ) => void,
) {
  const events = [...(script.eventsAudio || [])].sort(
    (a, b) => a.tick - b.tick,
  );
  for (const [target, sounds] of Map.groupBy(
    events.filter(({ op }) => op === 6 || op === 10),
    (event) => event.target,
  )) {
    const id = effectRecord(target);
    if (records.has(id))
      link(
        script.id,
        id,
        `Sound effect ${target} @ ${sounds.map(({ tick }) => tick).join(", ")}`,
        "decoded",
        { tick: sounds[0].tick },
      );
  }
  type Play = { play: Playback; audio: Asset; bubbles: Bubble[] };
  type Bubble = Play & {
    index: number;
    pages: string[];
    page: number;
    tick: number;
    end?: number;
  };
  const plays: Play[] = [];
  const scene = "scene:" + script.scene;
  for (const command of events) {
    if (command.op !== 11 && command.op !== 8) continue;
    const id = (command.op === 11 ? "stream:" : "sequence:") + command.target;
    const audio = records.get(id);
    if (!audio) continue;
    const event = command.track + "." + command.position;
    const role =
      (command.op === 11 ? "Stream" : "Sequence") +
      " " +
      command.target +
      " · " +
      event +
      " @ " +
      command.tick;
    link(script.id, id, role, "decoded", {
      event,
      tick: command.tick,
      action: command.action,
    });
    link(scene, id, "Script " + script.native + " · " + role, "decoded", {
      event: script.id + "." + event,
      via: script.id,
    });
    if (command.op === 11 && command.action === 0 && audio.frames) {
      const play: Playback = {
        script: script.id,
        scene,
        event,
        tick: command.tick,
        evidence: "inferred",
        speaker: null,
        lines: [],
      };
      (audio.playbacks ??= []).push(play);
      plays.push({ play, audio, bubbles: [] });
    }
  }
  const active = new Map<number, Bubble>();
  for (const event of events) {
    if (event.op !== 7) continue;
    let bubble = active.get(event.track);
    if (bubble) bubble.end = event.tick;
    if (event.action === 0) {
      const text = script.texts[event.target];
      if (!text) {
        active.delete(event.track);
        continue;
      }
      // Prefer the current stream. Allow a short lead-in when the bubble
      // opens just before playback, with no overlapping active stream.
      const match =
        plays.findLast(
          ({ play, audio }) =>
            play.tick <= event.tick &&
            (event.tick - play.tick) * audio.rate < 60 * audio.frames,
        ) ??
        plays.find(
          ({ play }) => play.tick > event.tick && play.tick - event.tick <= 60,
        );
      if (!match) {
        active.delete(event.track);
        continue;
      }
      bubble = {
        ...match,
        tick: event.tick,
        index: event.target,
        pages: text.split("\xbd"),
        page: 0,
      };
    } else if (event.action === 2 && bubble)
      bubble = { ...bubble, page: bubble.page + 1 };
    else {
      active.delete(event.track);
      continue;
    }
    bubble.tick = event.tick;
    active.set(event.track, bubble);
    bubble.bubbles.push(bubble);
  }
  for (const { play, audio, bubbles } of plays) {
    const sample = (tick: number) =>
      Math.min(
        audio.frames,
        Math.max(0, Math.round(((tick - play.tick) * audio.rate) / 60)),
      );
    play.lines = bubbles.flatMap(({ tick, end, pages, index, page }) => {
      const text = displayText(pages[page] ?? "");
      const start = sample(tick),
        stop = end == null ? audio.frames : sample(end);
      if (!text || start >= stop) return [];
      audio.search += " " + text.toLowerCase();
      return [{ index, page, start, end: stop, text }];
    });
  }
}
export function nativeTrack(row?: Pick<Asset, "playbacks">, event?: string) {
  return (
    row?.playbacks?.find(
      (playback) => playback.script + "." + playback.event === event,
    ) ?? row?.playbacks?.find((playback) => playback.lines.length)
  );
}
