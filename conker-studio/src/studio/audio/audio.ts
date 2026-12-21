import type { AudioInfo } from "../types.ts";
import { requireThat } from "../catalog.ts";
// Two prediction vectors of eight samples per nine-byte US B1 frame.
export function decodeWave(
  row: Pick<AudioInfo, "format" | "order" | "book" | "frames">,
  bytes: Uint8Array,
) {
  requireThat(
    row?.format === "VADPCM" && row.order === 2,
    "No supported PCM decoder for this entry",
    "UNSUPPORTED",
  );
  const output = new Int16Array(row.frames),
    residual = new Int32Array(8);
  requireThat(
    output.length === Math.floor(bytes.length / 9) * 16,
    "Truncated sample",
  );
  let n = 0;
  for (let p = 0; p + 9 <= bytes.length; p += 9) {
    const scale = 1 << (bytes[p] >> 4),
      book = (bytes[p] & 15) * 16;
    requireThat(book + 16 <= row.book.length, "Invalid predictor");
    for (let v = 0; v < 2; v++) {
      const a = output[n - 2] || 0,
        b = output[n - 1] || 0;
      for (let j = 0; j < 8; j++) {
        const x = bytes[p + 1 + v * 4 + (j >> 1)],
          nibble = j % 2 ? x & 15 : x >> 4;
        residual[j] = (nibble >= 8 ? nibble - 16 : nibble) * scale;
        let sum = row.book[book + j] * a + row.book[book + 8 + j] * b;
        for (let k = 0; k < j; k++)
          sum += residual[j - k - 1] * row.book[book + 8 + k];
        output[n++] = Math.max(
          -32768,
          Math.min(32767, residual[j] + Math.floor(sum / 2048)),
        );
      }
    }
  }
  return output;
}
export function wav(
  channels: (Int16Array | Float32Array)[],
  rate: number,
  start = 0,
  end = channels[0].length,
) {
  requireThat(
    Number.isInteger(start) &&
      Number.isInteger(end) &&
      start >= 0 &&
      end > start &&
      end <= channels[0].length,
    "Invalid sample range",
  );
  const stride = channels.length * 2,
    n = (end - start) * stride;
  const bytes = new Uint8Array(44 + n),
    v = new DataView(bytes.buffer);
  function tag(i: number, str: string) {
    bytes.set(new TextEncoder().encode(str), i);
  }
  tag(0, "RIFF");
  v.setUint32(4, n + 36, true);
  tag(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, channels.length, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * stride, true);
  v.setUint16(32, stride, true);
  v.setUint16(34, 16, true);
  tag(36, "data");
  v.setUint32(40, n, true);
  let at = 44;
  for (let i = start; i < end; i++)
    for (const channel of channels) {
      v.setInt16(
        at,
        channel instanceof Int16Array
          ? channel[i]
          : Math.max(-32768, Math.min(32767, Math.round(channel[i] * 32768))),
        true,
      );
      at += 2;
    }
  return bytes;
}
export async function decodeAudio(row: AudioInfo, raw: Uint8Array) {
  if (row.format !== "MP3") return [decodeWave(row, raw)];
  requireThat(row.bytes > 0, "Empty stream slot", "UNSUPPORTED");
  const { MPEGDecoder } = await import("mpg123-decoder");
  const decoder = new MPEGDecoder({ enableGapless: false });
  await decoder.ready;
  try {
    const { sampleRate, channelData, samplesDecoded, errors } =
      decoder.decode(raw);
    requireThat(
      !errors.length &&
        samplesDecoded === row.frames &&
        sampleRate === row.rate,
      "MPEG decoder could not verify frame count",
      "UNSUPPORTED",
    );
    return channelData.slice(0, row.channels);
  } finally {
    decoder.free();
  }
}

// Studio retains the complete source waveform. Trim and loop positions are
// sample offsets in that waveform, with an exclusive end.
export function readWav(raw: Uint8Array) {
  requireThat(
    raw.length >= 44 && raw.length <= 24 * 1024 * 1024,
    "Choose a PCM WAV up to 24 MiB",
  );
  const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const tag = (i: number) => String.fromCharCode(...raw.subarray(i, i + 4));
  const short = (i: number) => v.getUint16(i, true),
    word = (i: number) => v.getUint32(i, true);
  requireThat(
    tag(0) === "RIFF" && tag(8) === "WAVE" && word(4) === raw.length - 8,
    "Invalid WAV file",
  );
  let format, pcm;
  for (let p = 12; p < raw.length;) {
    requireThat(p + 8 <= raw.length, "Truncated chunk");
    const name = tag(p),
      n = word(p + 4);
    p += 8;
    requireThat(p + n + (n & 1) <= raw.length, "Truncated WAV data");
    if (name === "fmt ") {
      requireThat(
        !format && n >= 16 && short(p) === 1 && short(p + 14) === 16,
        "Choose a signed 16-bit PCM WAV",
      );
      format = { channels: short(p + 2), rate: word(p + 4) };
      requireThat(
        [1, 2].includes(format.channels) &&
          short(p + 12) === format.channels * 2 &&
          word(p + 8) === format.rate * format.channels * 2,
        "Unsupported channel layout",
      );
    } else if (name === "data") {
      requireThat(!pcm && n > 0, "Use a single data chunk");
      pcm = raw.subarray(p, p + n);
    }
    p += n + (n & 1);
  }
  requireThat(
    pcm && format && pcm.length % (format.channels * 2) === 0,
    "Missing or partial PCM frames",
  );
  const d = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const frames = pcm.length / (2 * format.channels);
  const data = Array.from(
    { length: format.channels },
    () => new Int16Array(frames),
  );
  for (let i = 0, j = 0; i < frames; i++)
    for (const buf of data) {
      buf[i] = d.getInt16(j, true);
      j += 2;
    }
  return { ...format, frames, data };
}
export function rateCheck(
  row: Pick<AudioInfo, "frames" | "format" | "rate"> & { channels?: number },
  metadata: Pick<AudioInfo, "rate" | "channels" | "frames">,
) {
  requireThat(
    row?.frames > 0 && ["MP3", "VADPCM"].includes(row.format),
    "This source has no editable waveform",
    "UNSUPPORTED",
  );
  requireThat(
    metadata.rate === row.rate && metadata.channels === (row.channels || 1),
    "Match " + row.rate + " Hz · " + (row.channels || 1) + " channel(s)",
    "INCOMPATIBLE",
  );
  requireThat(
    metadata.frames > 0 && metadata.frames <= row.rate * 600,
    "Use a nonempty clip up to ten minutes",
  );
}
export function rangeCheck(
  frames: number,
  trim: number[],
  loop: number[] | null,
) {
  const valid = (v: number[], min: number, max: number) =>
    Array.isArray(v) &&
    v.length === 2 &&
    v.every(Number.isInteger) &&
    v[0] >= min &&
    v[1] <= max &&
    v[1] > v[0];
  requireThat(
    valid(trim, 0, frames),
    "Trim falls outside the source",
    "OUT_OF_RANGE",
    "trim",
  );
  requireThat(
    loop === null || valid(loop, trim[0], trim[1]),
    "Loop falls outside the trim",
    "OUT_OF_RANGE",
    "loop",
  );
}

export function peaks(
  data: Int16Array | Float32Array,
  total: number,
  width = 1500,
) {
  const step = total / width;
  const list = [];
  for (let x = 0; x < width; x += 3) {
    const from = Math.floor(x * step),
      to = Math.min(Math.ceil((x + 3) * step), data.length);
    if (from >= data.length) break;
    let positive = 0,
      negative = 0;
    for (let j = from; j < to; j++) {
      positive = Math.max(positive, data[j]);
      negative = Math.min(negative, data[j]);
    }
    list.push([from, x, positive, negative]);
  }
  return list;
}
