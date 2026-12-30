/** Samples that the game works on at once. */
const BLOCK = 184;
/** Samples that the echo remembers. */
const MEMORY = 0x1a38;

/**
 * The delays of the game's echo, which work on one memory in this order
 * (D_8002AE54). Values out of 32768 are written as the game stores them. The
 * slight wobble of the last one is left out.
 */
const delays = [
  { from: 0, to: 192, keep: 0x2666, gain: 0, dull: 0 },
  { from: 192, to: 392, keep: 0x2666, gain: 0x2b84, dull: 0x2500 },
  { from: 880, to: 2816, keep: 0x4000, gain: 0x11eb, dull: 0x3000 },
  { from: 1056, to: 2112, keep: 0x2000, gain: 0, dull: 0 },
  { from: 3520, to: 6160, keep: 0x4000, gain: 0x11eb, dull: 0x3500 },
  { from: 3696, to: 5280, keep: 0x2000, gain: 0, dull: 0 },
  { from: 5280, to: 5944, keep: 0x2000, gain: 0, dull: 0 },
  { from: 0, to: 6512, keep: 0x32c8, gain: 0, dull: 0x4500 },
].map(({ keep, gain, dull, ...delay }) => ({
  ...delay,
  keep: keep / 32768,
  gain: (gain / 32768) * Math.SQRT2,
  dull: dull / 32768,
}));

/** The echo that the game adds to both sides of its music (n_alFxPull). */
export function echo(input: Float32Array) {
  const output = new Float32Array(input.length),
    memory = new Float32Array(MEMORY),
    last = delays.map(() => 0);
  for (let start = 0; start < input.length; start += BLOCK) {
    const count = Math.min(BLOCK, input.length - start),
      at = (offset: number) => (start + offset) % MEMORY;
    for (let i = 0; i < count; i++) memory[at(i)] = input[start + i];
    delays.forEach(({ from, to, keep, gain, dull }, index) => {
      for (let i = 0; i < count; i++) {
        const near = at(i - from + MEMORY),
          far = at(i - to + MEMORY),
          sample = memory[far] - memory[near] * keep;
        memory[near] += sample * keep;
        last[index] = sample * (1 - dull) + last[index] * dull;
        // The last delay only feeds the others.
        if (to !== 6512) memory[far] = last[index];
        output[start + i] += last[index] * gain;
      }
    });
  }
  return output;
}
