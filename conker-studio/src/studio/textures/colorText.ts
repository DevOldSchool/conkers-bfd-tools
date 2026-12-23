type Rgb = readonly [number, number, number];

export const colorToHex = ([red, green, blue]: readonly number[]) =>
  "#" +
  [red, green, blue]
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("");

export function hexToColor(text: string): Rgb {
  const value = Number.parseInt(text.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}
