import type { Asset, AudioEdit, Catalog } from "../types.ts";
import { sourceAudio, type Rendered } from "./audio-cache.ts";
import { type Channels } from "./music.ts";
import { audioData } from "./audio-edits.ts";
import { readViewerBytes } from "../desktopViewer.ts";

let audio: AudioContext;
export const getAudioContext = () => (audio ??= new AudioContext());
export function makeBuffer(
  channels: (Int16Array | Float32Array)[],
  rate: number,
) {
  const buffer = getAudioContext().createBuffer(
    channels.length,
    channels[0].length,
    rate,
  );
  channels.forEach((pcm, channel) => {
    if (pcm instanceof Int16Array) {
      const data = buffer.getChannelData(channel);
      for (let sample = 0; sample < pcm.length; sample++)
        data[sample] = pcm[sample] / 32768;
    } else buffer.getChannelData(channel).set(pcm);
  });
  return buffer;
}
export type LoadedAudio = Rendered<{ buffer: AudioBuffer }> & {
  buffer?: AudioBuffer;
  channels?: Channels;
};

export async function loadAudioBuffer(
  row: Asset | undefined,
  edit: AudioEdit | null | undefined,
  catalog: Catalog,
): Promise<LoadedAudio> {
  if (!row || row.bytes === 0)
    throw Error(
      row ? "Empty stream slot" : "No sample is linked to this sound",
    );
  if (edit?.wav) {
    const channels = await audioData(row, edit, readViewerBytes);
    return { channels, buffer: makeBuffer(channels, row.rate) };
  }
  const result = await sourceAudio(catalog, row, readViewerBytes, makeBuffer);
  return { ...result, buffer: result.tracks?.Original?.buffer };
}
