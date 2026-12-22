import type { StudioController } from "../controller/StudioController.ts";
import { getAudioContext, loadAudioBuffer } from "./audioBuffers.ts";

// One explicit audition belongs to a single logical route. Timestamps are
// preview frames, not evidence the runtime would choose the same sound.
export async function auditionEventAudio(studio: StudioController) {
  studio.stopCues?.();
  if (studio.audition) {
    studio.audition = null;
    studio.update();
    return;
  }
  const route = studio.selected,
    project = studio.project;
  const audio = getAudioContext();
  await audio.resume();
  if (!route) return;
  const effects: { time: number; buffer: AudioBuffer; trim: number[] }[] = [];
  for (const event of route.events) {
    if (!event.sound || !event.target) continue;
    const audio = studio.catalog.audioSource(event.target);
    if (!audio?.sample) continue;
    const candidate = studio.edited[event.target] || studio.edited[audio.id];
    const edit = candidate?.trim ? candidate : undefined;
    const { buffer } = await loadAudioBuffer(audio, edit, studio.catalog);
    if (!buffer) continue;
    effects.push({
      time: event.time,
      buffer,
      trim: edit?.trim || [0, buffer.length],
    });
  }
  if (studio.selected !== route || project !== studio.project) return;
  if (!effects.length) throw Error("No playable base effects on this route");
  const active = new Set<AudioBufferSourceNode>();
  studio.audition = route.id;
  studio.stopCues = () => {
    for (const source of active) {
      source.stop();
      source.disconnect();
    }
    active.clear();
  };
  studio.advanceCues = (first, last, speed) => {
    if (
      studio.audition !== studio.selected?.id ||
      studio.audition !== route.id ||
      studio.space !== 0
    )
      return;
    for (const { time, buffer, trim } of effects) {
      if (time < first || time > last) continue;
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(audio.destination);
      active.add(source);
      source.onended = () => {
        source.disconnect();
        active.delete(source);
      };
      const offset =
        trim[0] / buffer.sampleRate + Math.max(0, last - time) / (30 * speed);
      const duration = trim[1] / buffer.sampleRate - offset;
      if (duration > 0) source.start(0, offset, duration);
      else {
        source.disconnect();
        active.delete(source);
      }
    }
  };
  studio.update();
}
