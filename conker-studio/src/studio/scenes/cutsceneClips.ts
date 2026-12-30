import { getAudioContext, loadAudioBuffer } from "../audio/audioBuffers.ts";
import type { StudioController } from "../controller/StudioController.ts";
import { ticksPerSecond } from "./cutscene.ts";

/** What a cutscene plays of a recording, in seconds. */
export interface Clip {
  buffer: AudioBuffer;
  /** What an edit leaves out at the start. */
  trimmed: number;
  length: number;
  /** The part that repeats, after what is left out. */
  loop: [from: number, to: number] | null;
}
/** Seconds that sound and picture may be apart before the sound jumps. */
export const LARGEST_GAP = 0.05;
/** Ticks that a sound is prepared ahead, so that a slow frame cannot clip it. */
export const AHEAD = 6;
/** Past this, a reported delay is not believed. */
const LONGEST_DELAY = 0.5;

/** Ticks that sound takes to reach the speakers, as far as is known. */
export const soundDelay = () =>
  Math.min(getAudioContext().outputLatency || 0, LONGEST_DELAY) *
  ticksPerSecond;

/** Decodes a recording, or what the project has in its place. */
export async function loadClip(
  { catalog, edited }: StudioController,
  id: string,
  /** The ID that an edit has. */
  editId = id,
): Promise<Clip> {
  const row = catalog.records.get(id),
    change = edited[editId],
    edit = change?.trim ? change : undefined,
    { buffer } = await loadAudioBuffer(row, edit, catalog);
  if (!buffer) throw Error("No sound");
  const rate = buffer.sampleRate,
    [from, to] = edit?.trim ?? [0, buffer.length],
    stored = row?.loop?.[2] ? row.loop : null,
    // The editor only saves a loop that the user chose, so the stored one stays
    // if its part of the wave is still there.
    keeps =
      !edit || (!edit.wav && stored && stored[0] >= from && stored[1] <= to),
    loop = edit?.loop ?? (keeps ? stored : null);
  return {
    buffer,
    trimmed: from / rate,
    length: (to - from) / rate,
    loop: loop && [(loop[0] - from) / rate, (loop[1] - from) / rate],
  };
}
