import type { Asset, Edge, Playback } from "../types.ts";
// US scene command tracks share a clock. The stream selector is explicit,
// but associating a speech bubble with a particular playback is inferred.
export const displayText = (text: string) =>
  text
    .replace(/[\xb2-\xb5]/g, (c) => "@#!%"[c.charCodeAt(0) - 178])
    .replace(/[\xa1-\xaf\xbe\xbf]/g, "")
    .replaceAll("\xbd", " / ")
    .replace(/\s+/g, " ")
    .trim();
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
  for (const e of events) {
    if (e.op !== 11 && e.op !== 8) continue;
    const id = (e.op === 11 ? "stream:" : "sequence:") + e.target;
    const audio = records.get(id);
    if (!audio) continue;
    const event = e.track + "." + e.position;
    const role =
      (e.op === 11 ? "Stream" : "Sequence") +
      " " +
      e.target +
      " · " +
      event +
      " @ " +
      e.tick;
    link(script.id, id, role, "decoded", {
      event,
      tick: e.tick,
      action: e.action,
    });
    link(scene, id, "Script " + script.native + " · " + role, "decoded", {
      event: script.id + "." + event,
      via: script.id,
    });
    if (e.op === 11 && e.action === 0 && audio.frames) {
      const play: Playback = {
        script: script.id,
        scene,
        event,
        tick: e.tick,
        evidence: "inferred",
        speaker: null,
        lines: [],
      };
      (audio.playbacks ??= []).push(play);
      plays.push({ play, audio, bubbles: [] });
    }
  }
  const active = new Map<number, Bubble>();
  for (const e of events) {
    if (e.op !== 7) continue;
    let bubble = active.get(e.track);
    if (bubble) bubble.end = e.tick;
    if (e.action === 0) {
      const text = script.texts[e.target];
      if (!text) {
        active.delete(e.track);
        continue;
      }
      // Prefer the current stream. Allow a short lead-in when the bubble
      // opens just before playback, with no overlapping active stream.
      const match =
        plays.findLast(
          ({ play, audio }) =>
            play.tick <= e.tick &&
            (e.tick - play.tick) * audio.rate < 60 * audio.frames,
        ) ??
        plays.find(
          ({ play }) => play.tick > e.tick && play.tick - e.tick <= 60,
        );
      if (!match) {
        active.delete(e.track);
        continue;
      }
      bubble = {
        ...match,
        tick: e.tick,
        index: e.target,
        pages: text.split("\xbd"),
        page: 0,
      };
    } else if (e.action === 2 && bubble)
      bubble = { ...bubble, page: bubble.page + 1 };
    else {
      active.delete(e.track);
      continue;
    }
    bubble.tick = e.tick;
    active.set(e.track, bubble);
    bubble.bubbles.push(bubble);
  }
  for (const { play, audio, bubbles } of plays) {
    const sample = (t: number) =>
      Math.min(
        audio.frames,
        Math.max(0, Math.round(((t - play.tick) * audio.rate) / 60)),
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
    row?.playbacks?.find((p) => p.script + "." + p.event === event) ??
    row?.playbacks?.find((p) => p.lines.length)
  );
}
