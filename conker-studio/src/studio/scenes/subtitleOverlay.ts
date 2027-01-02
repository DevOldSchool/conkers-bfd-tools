import type * as THREE from "three";
import { boxSize, placeBox } from "./bubbleBox.ts";
import { layPage, measurePage } from "./bubbleText.ts";
import {
  bubbleAt,
  type Bubble,
  type BubbleState,
} from "./cutsceneSubtitles.ts";
import {
  BLACK,
  resource,
  WHITE,
  type Color,
  type GameLetters,
} from "./gameLetters.ts";
import { createPictureCanvas } from "./pictureCanvas.ts";

const box = resource(0x1047);
const cloud = resource(0x1048);
const tail = resource(0x1049);
const circle = resource(0x104a);
const jaggedTail = resource(0x4b4);
/** What a bubble needs besides letters. */
export const bubblePictures = [box, cloud, tail, circle, jaggedTail];

/** Which of the colors has white text. */
const DARK = 2;
const bubbleColors: Color[] = [WHITE, [255, 255, 160], [60, 60, 60]];
/** Marks what is chosen, as in the rest of the scene. */
const CHOSEN = "#ffa057";
const SHADOW = 64 / 255;
const THOUGHT = 170 / 255;
const PULSE_CODE = "\xa6";
/** A page with a pulse or a sign changes all the time. */
const MOVING = /[\xa6\xb2-\xb5\xbb]/;
/** Steps that the large circle of a thought has moved, until it is there. */
const slideOf = (bubble: Bubble, time: number) =>
  Math.min(20, Math.max(0, Math.floor((time - bubble.from) / 2)));

/** Draws subtitles over the picture of a cutscene, as the game does. */
export function createSubtitleOverlay(letters: GameLetters) {
  const { ctx, draw, close } = createPictureCanvas(),
    { font, stamp } = letters;

  function sprite(
    image: string,
    [x, y]: number[],
    [width, height]: number[],
    color: Color,
    opacity: number,
    mirrored = false,
  ) {
    const drawn = stamp(image, color, false),
      wide = Math.trunc(width - 1),
      high = Math.trunc(height - 1);
    if (!drawn || wide < 1 || high < 1) return;
    const left = Math.trunc(x - width / 2),
      top = Math.trunc(y - height / 2);
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(mirrored ? left + wide : left, top);
    if (mirrored) ctx.scale(-1, 1);
    ctx.drawImage(drawn, 0, 0, wide, high);
    ctx.restore();
  }

  function drawBubble(
    bubble: Bubble,
    state: BubbleState,
    time: number,
    isChosen: boolean,
  ) {
    const [w, h] = boxSize(font, bubble),
      { scale, parts, angle } = state,
      color = bubbleColors[state.color] ?? WHITE,
      {
        tip: [x, y],
        over,
        right,
        above,
        middle,
        size,
      } = placeBox([w, h], state),
      leansRight = angle > 90,
      side = leansRight ? 1 : -1,
      base = [x + side * right, y - above];
    if (bubble.shape === "thought") {
      const [small, large, whole] = parts.map((part) => part * THOUGHT),
        // The large circle slides out from the small one.
        moved = 1 - 0.7 ** slideOf(bubble, time),
        ring = [x + side * right * moved, base[1]];
      sprite(
        cloud,
        [middle[0] + 5, middle[1] - 5],
        size,
        BLACK,
        whole * SHADOW,
      );
      sprite(
        circle,
        ring,
        [0.2875 * w, 0.26 * h],
        BLACK,
        large * SHADOW,
        leansRight,
      );
      sprite(
        circle,
        [x - 2.5 * side, y - 2.5],
        [0.14375 * w, 0.13 * h],
        BLACK,
        small * SHADOW,
        leansRight,
      );
      sprite(circle, ring, [0.14375 * w, 0.26 * h], color, large, leansRight);
      sprite(circle, [x, y], [0.0719 * w, 0.13 * h], color, small, leansRight);
      sprite(cloud, middle, size, color, whole, leansRight);
    } else {
      const thin = 0.14375 * w * scale,
        tall = 0.26 * h * scale,
        isShout = bubble.shape === "shout";
      sprite(box, [middle[0] + 5, middle[1] - 5], size, BLACK, SHADOW);
      sprite(
        tail,
        [base[0] - 2.5 * side, base[1] - 2.5],
        [2 * thin, tall],
        BLACK,
        SHADOW,
        leansRight,
      );
      sprite(
        isShout ? jaggedTail : tail,
        base,
        [thin, isShout ? 2 * tall : tall],
        color,
        1,
        leansRight,
      );
      sprite(box, middle, size, color, 1, leansRight);
    }
    const page = bubble.pages[state.page],
      room = measurePage(font, page);
    // The text stays where the full box has its middle.
    letters.drawText(
      ctx,
      layPage(font, page),
      [
        Math.trunc(over[0] - Math.trunc(w / 16)) -
          Math.floor(room.width / 2) +
          1,
        over[1] - Math.trunc(h / 8) - Math.floor(room.height / 2),
      ],
      state.color === DARK ? WHITE : BLACK,
      state.text,
      time,
      page.split(PULSE_CODE).length - 1,
    );
    if (!isChosen) return;
    ctx.strokeStyle = CHOSEN;
    ctx.strokeRect(
      middle[0] - size[0] / 2,
      middle[1] - size[1] / 2,
      size[0],
      size[1],
    );
  }

  return {
    /** Draws into the part of the view that holds the picture. */
    draw(
      renderer: THREE.WebGLRenderer,
      bubbles: Bubble[],
      chosen: Bubble | null,
      time: number,
      area: readonly number[],
    ) {
      if (!bubbles.length || !letters.ready()) return;
      const shown = bubbles.flatMap((bubble) => {
        const state = bubbleAt(bubble, time);
        return state ? [{ bubble, state }] : [];
      });
      if (!shown.length) return;
      // The game draws a new picture every two ticks.
      const tick = Math.floor(time / 2) * 2,
        look = shown.map(({ bubble, state }) => [
          bubbles.indexOf(bubble),
          state,
          bubble === chosen,
          bubble.shape === "thought" && slideOf(bubble, tick),
          MOVING.test(bubble.pages[state.page]) && tick,
        ]);
      draw(renderer, area, bubbles, look, () => {
        // The older of two is on top.
        for (const { bubble, state } of shown.toReversed())
          drawBubble(bubble, state, tick, bubble === chosen);
      });
    },
    close,
  };
}
