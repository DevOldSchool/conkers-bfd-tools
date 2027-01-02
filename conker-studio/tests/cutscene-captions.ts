// What captions show at each time, and where. The values are those that the
// running game drew for the same events.
import assert from "node:assert/strict";
import {
  captionAt,
  captionLooks,
  captionPageAt,
  layCaption,
} from "../src/studio/scenes/captionLook.ts";
import type { Caption } from "../src/studio/scenes/captions.ts";
import { layPage, type Glyph } from "../src/studio/scenes/bubbleText.ts";
import {
  captionStyles,
  command,
  eventKind,
  type Cutscene,
  type CutsceneEvent,
} from "../src/studio/scenes/cutscene.ts";
import { eventsNotShown } from "../src/studio/scenes/cutsceneEvents.ts";

const caption = (style: number, pages: string[], times: number[]): Caption => ({
  track: 0,
  time: times[0],
  style,
  index: 0,
  pages,
  originals: pages,
  turns: times.slice(1, -1),
  until: times.at(-1)!,
});
/** Each text with its opacity of 255. */
const shownAt = (caption: Caption, time: number) =>
  captionAt(caption, time).map(({ text, opacity }) => [
    text,
    Math.round(opacity * 255),
  ]);

assert.deepEqual(Object.keys(captionLooks).map(Number), captionStyles);

// The next page fades in over the last one, a step every two ticks.
{
  const song = caption(17, ["one", "two"], [1755, 1995, 2821]);
  for (const [time, expected] of [
    [1754, []],
    [1755, [["one", 7]]],
    [1758, [["one", 69]]],
    [1764, [["one", 255]]],
    [1994, [["one", 255]]],
    [
      1996,
      [
        ["two", 7],
        ["one", 248],
      ],
    ],
    [
      2000,
      [
        ["two", 131],
        ["one", 124],
      ],
    ],
    [2004, [["two", 255]]],
    [2820, [["two", 255]]],
    [2821, []],
  ] as const)
    assert.deepEqual(shownAt(song, time), expected, `${time}`);
  assert.deepEqual(captionPageAt(song, 1996), { page: 1, since: 1995 });
}

// The white one is slower. An odd time ends a tick early, as in the game.
{
  const later = caption(21, ["later"], [569, 656]);
  assert.deepEqual(
    [570, 572, 588, 590].map((time) => shownAt(later, time)[0][1]),
    [15, 39, 231, 255],
  );
  assert.equal(shownAt(later, 654).length, 1);
  assert.equal(shownAt(later, 655).length, 0);
}
// An empty page draws nothing, but the one before it still fades.
{
  const blank = caption(21, ["", "x", ""], [0, 100, 200, 300]);
  assert.deepEqual(shownAt(blank, 0), []);
  assert.deepEqual(shownAt(blank, 200), [["x", 240]]);
  assert.deepEqual(shownAt(blank, 220), []);
}

// Letters come one after another, before a cursor that blinks.
{
  const typed = caption(18, ["hello.", ""], [625, 851, 4750]),
    textAt = (time: number) => shownAt(typed, time)[0];
  assert.deepEqual(textAt(625), ["C:>  \xbb", 150]);
  assert.deepEqual(
    [629, 631, 633, 637, 645].map((time) => textAt(time)[0]),
    ["h", "h", "he", "hel", "hell"].map((text) => `C:> ${text} \xbb`),
  );
  assert.equal(textAt(850)[0], "C:> hello. \xbb");
  assert.equal(textAt(851)[0], "C:>  \xbb");
}

// Each line has a middle of its own.
{
  const glyph = (w: number): Glyph => ({ image: "", w, h: 8, bearing: [1, 2] }),
    font = new Map([
      ["A", glyph(5)],
      ["B", glyph(8)],
    ]),
    places = (style: number) =>
      layCaption(font, "a\nbb b", style).map(({ place }) => place);
  assert.deepEqual(places(17), [
    [143, 190],
    [131, 201],
  ]);
  assert.deepEqual(places(21), [
    [20, 20],
    [20, 31],
  ]);
  const [cursor] = layPage(font, "\xbb");
  assert.deepEqual([cursor.icon!.frames.length, cursor.icon!.ticks], [2, 16]);
}
// Other uses of the command are still listed as not shown.
{
  const event = (style: number): CutsceneEvent => ({
      time: 0,
      position: 0,
      track: 0,
      kind: eventKind.command,
      value: command.caption,
      arguments: [0, style, 0],
    }),
    hidden = eventsNotShown({
      events: [...captionStyles, 19].map(event),
      tracks: [],
    } as unknown as Cutscene);
  assert.deepEqual(
    hidden.map(({ arguments: [, style] }) => style),
    [19],
  );
}
console.log("Captions look as in the game.");
