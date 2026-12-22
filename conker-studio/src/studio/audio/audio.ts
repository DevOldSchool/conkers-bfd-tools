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
  let written = 0;
  for (let frameStart = 0; frameStart + 9 <= bytes.length; frameStart += 9) {
    const scale = 1 << (bytes[frameStart] >> 4),
      book = (bytes[frameStart] & 15) * 16;
    requireThat(book + 16 <= row.book.length, "Invalid predictor");
    for (let half = 0; half < 2; half++) {
      const beforePrevious = output[written - 2] || 0,
        previous = output[written - 1] || 0;
      for (let index = 0; index < 8; index++) {
        const packed = bytes[frameStart + 1 + half * 4 + (index >> 1)],
          nibble = index % 2 ? packed & 15 : packed >> 4;
        residual[index] = (nibble >= 8 ? nibble - 16 : nibble) * scale;
        let sum =
          row.book[book + index] * beforePrevious +
          row.book[book + 8 + index] * previous;
        for (let earlier = 0; earlier < index; earlier++)
          sum += residual[index - earlier - 1] * row.book[book + 8 + earlier];
        output[written++] = Math.max(
          -32768,
          Math.min(32767, residual[index] + Math.floor(sum / 2048)),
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
    dataLength = (end - start) * stride;
  const bytes = new Uint8Array(44 + dataLength),
    view = new DataView(bytes.buffer);
  function tag(offset: number, text: string) {
    bytes.set(new TextEncoder().encode(text), offset);
  }
  tag(0, "RIFF");
  view.setUint32(4, dataLength + 36, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels.length, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * stride, true);
  view.setUint16(32, stride, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, dataLength, true);
  let byteOffset = 44;
  for (let i = start; i < end; i++)
    for (const channel of channels) {
      view.setInt16(
        byteOffset,
        channel instanceof Int16Array
          ? channel[i]
          : Math.max(-32768, Math.min(32767, Math.round(channel[i] * 32768))),
        true,
      );
      byteOffset += 2;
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
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const tag = (offset: number) =>
    String.fromCharCode(...raw.subarray(offset, offset + 4));
  const short = (offset: number) => view.getUint16(offset, true),
    word = (offset: number) => view.getUint32(offset, true);
  requireThat(
    tag(0) === "RIFF" && tag(8) === "WAVE" && word(4) === raw.length - 8,
    "Invalid WAV file",
  );
  let format, pcm;
  for (let position = 12; position < raw.length;) {
    requireThat(position + 8 <= raw.length, "Truncated chunk");
    const name = tag(position),
      size = word(position + 4);
    position += 8;
    requireThat(
      position + size + (size & 1) <= raw.length,
      "Truncated WAV data",
    );
    if (name === "fmt ") {
      requireThat(
        !format &&
          size >= 16 &&
          short(position) === 1 &&
          short(position + 14) === 16,
        "Choose a signed 16-bit PCM WAV",
      );
      format = { channels: short(position + 2), rate: word(position + 4) };
      requireThat(
        [1, 2].includes(format.channels) &&
          short(position + 12) === format.channels * 2 &&
          word(position + 8) === format.rate * format.channels * 2,
        "Unsupported channel layout",
      );
    } else if (name === "data") {
      requireThat(!pcm && size > 0, "Use a single data chunk");
      pcm = raw.subarray(position, position + size);
    }
    position += size + (size & 1);
  }
  requireThat(
    pcm && format && pcm.length % (format.channels * 2) === 0,
    "Missing or partial PCM frames",
  );
  const pcmView = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const frames = pcm.length / (2 * format.channels);
  const data = Array.from(
    { length: format.channels },
    () => new Int16Array(frames),
  );
  for (let frame = 0, offset = 0; frame < frames; frame++)
    for (const channel of data) {
      channel[frame] = pcmView.getInt16(offset, true);
      offset += 2;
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
  const valid = (range: number[], min: number, max: number) =>
    Array.isArray(range) &&
    range.length === 2 &&
    range.every(Number.isInteger) &&
    range[0] >= min &&
    range[1] <= max &&
    range[1] > range[0];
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
    for (let sample = from; sample < to; sample++) {
      positive = Math.max(positive, data[sample]);
      negative = Math.min(negative, data[sample]);
    }
    list.push([from, x, positive, negative]);
  }
  return list;
}
