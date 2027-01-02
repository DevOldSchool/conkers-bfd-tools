import type * as THREE from "three";
import {
  CAPTION_SHADOW,
  captionAt,
  captionLooks,
  layCaption,
} from "./captionLook.ts";
import type { Caption } from "./captions.ts";
import { BLACK, type GameLetters } from "./gameLetters.ts";
import { createPictureCanvas } from "./pictureCanvas.ts";

/** Draws the words that a cutscene writes straight on its picture. */
export function createCaptionOverlay(letters: GameLetters) {
  const { ctx, draw, close } = createPictureCanvas();

  return {
    /** The game draws them last, over its fades too. */
    draw(
      renderer: THREE.WebGLRenderer,
      captions: Caption[],
      time: number,
      area: readonly number[],
    ) {
      if (!captions.length || !letters.ready()) return;
      // The game draws a new picture every two ticks.
      const tick = Math.floor(time / 2) * 2,
        shown = captions.flatMap((caption) =>
          captionAt(caption, time).map((text) => ({ ...text, caption })),
        );
      if (!shown.length) return;
      const look = shown.map(({ caption, text, opacity }) => [
        caption.style,
        text,
        opacity,
        // Its cursor blinks.
        !captionLooks[caption.style].fade && tick,
      ]);
      draw(renderer, area, captions, look, () => {
        for (const { caption, text, opacity } of shown)
          for (const { place, items } of layCaption(
            letters.font,
            text,
            caption.style,
          )) {
            const [x, y] = place,
              shadow = [x + CAPTION_SHADOW, y + CAPTION_SHADOW],
              { color } = captionLooks[caption.style];
            letters.drawText(ctx, items, shadow, BLACK, opacity, tick);
            letters.drawText(ctx, items, place, color, opacity, tick);
          }
      });
    },
    close,
  };
}
