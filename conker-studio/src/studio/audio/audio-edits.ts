import type { Asset, AudioEdit } from "../types.ts";
import { validateCaptions } from "./subtitles.ts";
import { readWav, rateCheck, rangeCheck, decodeAudio } from "./audio.ts";
import { digest, base64, unbase64 } from "../pack/pack.ts";
import { requireThat } from "../catalog.ts";
export const hasAudio = (row?: Pick<Asset, "kind"> | null) =>
  ["bank", "sample", "stream", "sound"].includes(row?.kind ?? "");
export async function audioEdit(
  row: Pick<Asset, "format" | "frames" | "rate" | "kind"> & {
    channels?: number;
  },
  bytes: Uint8Array | null,
  trim?: number[] | null,
  loop: number[] | null = null,
): Promise<AudioEdit> {
  requireThat(
    hasAudio(row),
    "Choose a sample, effect or stream",
    "UNSUPPORTED",
  );
  const { rate, channels = 1, frames } = bytes ? readWav(bytes) : row;
  rateCheck(row, { rate, channels, frames });
  trim ??= [0, frames];
  rangeCheck(frames, trim, loop);
  return {
    kind: "audio",
    rate,
    channels,
    frames,
    trim,
    loop,
    wav: bytes ? base64(bytes) : null,
    sha256: bytes ? await digest(bytes) : null,
  };
}
export async function checkAudio(
  row: Parameters<typeof audioEdit>[0] | undefined,
  value: import("../types.ts").Edit,
) {
  requireThat(row, "Missing audio source");
  requireThat(
    value?.kind === "audio" &&
      Object.keys(value).every((key) =>
        [
          "kind",
          "rate",
          "channels",
          "frames",
          "trim",
          "loop",
          "sha256",
          "wav",
          "subtitles",
        ].includes(key),
      ),
    "Invalid audio override",
  );
  requireThat(
    value.wav === null ||
      (typeof value.wav === "string" && value.wav.length <= 33554432),
    "Missing or oversized WAV",
  );
  const parsed = await audioEdit(
    row,
    value.wav === null ? null : unbase64(value.wav),
    value.trim,
    value.loop,
  );
  for (const key of ["rate", "channels", "frames", "sha256", "wav"] as const)
    requireThat(
      parsed[key] === value[key],
      "Audio fingerprint or format changed",
      "INCOMPATIBLE",
      key,
    );
  rangeCheck(value.frames, value.trim, value.loop);
  if ("subtitles" in value) validateCaptions(value.subtitles, value);
}
export async function audioData(
  row: Asset,
  value: AudioEdit | null | undefined,
  read: (key: string) => Promise<Uint8Array>,
) {
  if (value?.wav) return readWav(unbase64(value.wav)).data;
  return decodeAudio(row, await read(row.sample));
}
export function cueOffsets(row: Pick<Asset, "cues">, trim: number[]) {
  return (row.cues || []).map((at, index) => ({
    index,
    at,
    trimmed: at < trim[0] || at >= trim[1] ? null : at - trim[0],
  }));
}
