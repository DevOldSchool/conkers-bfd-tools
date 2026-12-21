import type { StudioController } from "../controller/StudioController.ts";
import { getAudioContext, loadAudioBuffer } from "./audioBuffers.ts";

// One explicit audition belongs to a single logical route. Timestamps are
// preview frames, not evidence the runtime would choose the same sound.
export async function auditionEventAudio(c: StudioController) {
  c.stopCues?.();
  if (c.audition) {
    c.audition = null;
    c.update();
    return;
  }
  const route = c.selected,
    p = c.project;
  const audio = getAudioContext();
  await audio.resume();
  if (!route) return;
  const effects: { time: number; buffer: AudioBuffer; trim: number[] }[] = [];
  for (const e of route.events) {
    if (!e.sound || !e.target) continue;
    const r = c.cat.audioSource(e.target);
    if (!r?.sample) continue;
    const candidate = c.edited[e.target] || c.edited[r.id];
    const edit = candidate?.trim ? candidate : undefined;
    const { buffer } = await loadAudioBuffer(r, edit, c.cat);
    if (!buffer) continue;
    effects.push({
      time: e.time,
      buffer,
      trim: edit?.trim || [0, buffer.length],
    });
  }
  if (c.selected !== route || p !== c.project) return;
  if (!effects.length) throw Error("No playable base effects on this route");
  const active = new Set<AudioBufferSourceNode>();
  c.audition = route.id;
  c.stopCues = () => {
    for (const src of active) {
      src.stop();
      src.disconnect();
    }
    active.clear();
  };
  c.advanceCues = (first, last, speed) => {
    if (
      c.audition !== c.selected?.id ||
      c.audition !== route.id ||
      c.space !== 0
    )
      return;
    for (const { time, buffer, trim } of effects) {
      if (time < first || time > last) continue;
      const src = audio.createBufferSource();
      src.buffer = buffer;
      src.connect(audio.destination);
      active.add(src);
      src.onended = () => {
        src.disconnect();
        active.delete(src);
      };
      const offset =
        trim[0] / buffer.sampleRate + Math.max(0, last - time) / (30 * speed);
      const duration = trim[1] / buffer.sampleRate - offset;
      if (duration > 0) src.start(0, offset, duration);
      else {
        src.disconnect();
        active.delete(src);
      }
    }
  };
  c.update();
}
