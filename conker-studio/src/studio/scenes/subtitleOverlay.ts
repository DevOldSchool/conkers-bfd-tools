import * as THREE from "three";
import type { ViewerTexture } from "../../viewer/viewerTypes.ts";
import type { StudioController } from "../controller/StudioController.ts";
import { modelViewer } from "../desktopViewer.ts";
import {
  iconResources,
  layPage,
  measurePage,
  type Glyph,
  type TextColor,
  type TextItem,
} from "./bubbleText.ts";
import {
  bubbleAt,
  type Bubble,
  type BubbleState,
} from "./cutsceneSubtitles.ts";
import { radians } from "./sceneGeometry.ts";

type Color = [number, number, number];
/** The picture that the game draws bubbles on. */
const WIDTH = 292;
const HEIGHT = 216;
/** It leaves out the outermost columns. */
const EDGE = 2;

const resource = (native: number) => `flat-${native}-0.png`;
const box = resource(0x1047);
const cloud = resource(0x1048);
const tail = resource(0x1049);
const circle = resource(0x104a);
const jaggedTail = resource(0x4b4);
const pictures = [
  box,
  cloud,
  tail,
  circle,
  jaggedTail,
  ...iconResources.map(resource),
];

const BLACK: Color = [0, 0, 0];
const WHITE: Color = [255, 255, 255];
const DARK = 2;
const bubbleColors: Color[] = [WHITE, [255, 255, 160], [60, 60, 60]];
const textColors: Record<Exclude<TextColor, "text">, Color> = {
  red: [255, 0, 0],
  green: [0, 255, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
};
/** Marks what is chosen, as in the rest of the scene. */
const CHOSEN = "#ffa057";
const SHADOW = 64 / 255;
const THOUGHT = 170 / 255;
/** Ticks for each frame of a sign, and for the pulse of a text. */
const SIGN_FRAME = 4;
const PULSE = 32;
const PULSE_CODE = "\xa6";
/** A page with a pulse or a sign changes all the time. */
const MOVING = /[\xa6\xb2-\xb5]/;
/** Finer than this is not visible, and takes long to draw. */
const LARGEST_SCALE = 3;

/** Steps that the large circle of a thought has moved, until it is there. */
const slideOf = (bubble: Bubble, time: number) =>
  Math.min(20, Math.max(0, Math.floor((time - bubble.from) / 2)));

/** The room around the text, and the size of the box for it (15197C20). */
function boxSize(font: Map<string, Glyph>, { pages, shape }: Bubble) {
  const sizes = pages.map((page) => measurePage(font, page)),
    margin = shape === "thought" ? 25 : 18;
  return [
    (Math.max(...sizes.map(({ width }) => width)) + margin / 2) * 1.15,
    (Math.max(...sizes.map(({ height }) => height)) + margin) * 1.04,
  ];
}

/** Draws subtitles over the picture of a cutscene, as the game does. */
export function createSubtitleOverlay(
  { catalog }: StudioController,
  changed: () => void,
) {
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d")!,
    map = new THREE.CanvasTexture(canvas),
    material = new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
    plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material),
    lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    sources = new Map<string, { texture: ViewerTexture; flipped: boolean }>(),
    stamps = new Map<string, HTMLCanvasElement>(),
    font = new Map<string, Glyph>();
  // Three.js leaves a flip turned on, and WebGL then refuses its 3D textures.
  map.flipY = false;
  map.repeat.y = -1;
  map.offset.y = 1;
  plane.frustumCulled = false;
  let loading: Promise<void> | null = null,
    ready = false,
    /** What the canvas holds, as sending it to the graphics card is slow. */
    drawn: { bubbles: Bubble[]; look: string } | null = null;

  async function load() {
    const glyphs = catalog.list.filter((row) => row.family === "font");
    // Some characters have two glyphs. The game takes the first.
    for (const glyph of glyphs)
      if (!font.has(glyph.character)) font.set(glyph.character, glyph);
    await Promise.all(
      [...glyphs.map(({ image }) => image), ...pictures].map(async (image) => {
        const texture = await modelViewer().texture(image),
          row = catalog.records.get("texture:" + image.replace(".png", ""));
        if (texture) sources.set(image, { texture, flipped: !!row?.bottom });
      }),
    );
    ready = true;
    changed();
  }

  /** A picture in a color. A glyph has its shape in its gray value. */
  function stamp(image: string, color: Color, isShape: boolean) {
    const key = [image, isShape, ...color].join(),
      source = sources.get(image);
    if (stamps.has(key) || !source) return stamps.get(key);
    const { w, h, data } = source.texture,
      drawn = document.createElement("canvas"),
      isGlyph = image.startsWith("glyph-"),
      pixels = new ImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        // The game keeps these rows from the bottom up, and so draws them.
        const from = 4 * ((source.flipped ? h - 1 - y : y) * w + x),
          to = 4 * (y * w + x);
        for (let part = 0; part < 3; part++)
          pixels.data[to + part] = isShape
            ? color[part]
            : (data[from + part] * color[part]) / 255;
        pixels.data[to + 3] = data[from + (isGlyph ? 0 : 3)];
      }
    drawn.width = w;
    drawn.height = h;
    drawn.getContext("2d")!.putImageData(pixels, 0, 0);
    stamps.set(key, drawn);
    return drawn;
  }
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

  function drawText(
    items: TextItem[],
    [left, top]: number[],
    own: Color,
    opacity: number,
    time: number,
    pulse: number,
  ) {
    const wave = (Math.cos((2 * Math.PI * time) / pulse) + 1) / 2,
      low = Math.min(opacity, 127 / 255);
    for (const { x, y, glyph, icon, color, pulses } of items) {
      const image =
          glyph?.image ??
          resource(
            icon!.frames[Math.floor(time / SIGN_FRAME) % icon!.frames.length],
          ),
        rgb = color === "text" ? own : textColors[color],
        drawn = stamp(
          image,
          icon?.tinted === false ? WHITE : rgb,
          !icon || icon.tinted,
        );
      if (!drawn) continue;
      ctx.globalAlpha = pulses ? low + (opacity - low) * wave : opacity;
      // The game skips the first row and column of an icon.
      ctx.drawImage(
        drawn,
        left + x - (icon ? drawn.width / 2 + 1 : 0),
        top + y - (icon ? drawn.height / 2 + 1 : 0),
      );
    }
    ctx.globalAlpha = 1;
  }

  function drawBubble(
    bubble: Bubble,
    state: BubbleState,
    time: number,
    isChosen: boolean,
  ) {
    const [w, h] = boxSize(font, bubble),
      { scale, parts, tip, angle } = state,
      color = bubbleColors[state.color] ?? WHITE,
      x = (WIDTH * tip[0]) / 100,
      y = HEIGHT * (1 - tip[1] / 100),
      // From the tip up to the middle of the box.
      across = -Math.cos(radians(angle)) * 0.575 * w,
      up = -Math.sin(radians(angle)) * 0.52 * h,
      right = (w / 16) * scale,
      above = (h / 8) * scale,
      leansRight = angle > 90,
      side = leansRight ? 1 : -1,
      middle = [x + across * scale - right, y + up * scale - above],
      base = [x + side * right, y - above],
      size = [1.15 * w * scale, 1.04 * h * scale];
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
    drawText(
      layPage(font, page),
      [
        Math.trunc(x + across - Math.trunc(w / 16)) -
          Math.floor(room.width / 2) +
          1,
        y + up - Math.trunc(h / 8) - Math.floor(room.height / 2),
      ],
      state.color === DARK ? WHITE : BLACK,
      state.text,
      time,
      // Each code for a pulse on the page moves it on once more.
      PULSE / Math.max(1, page.split(PULSE_CODE).length - 1),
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

  function redraw(
    size: number[],
    shown: { bubble: Bubble; state: BubbleState }[],
    chosen: Bubble | null,
    time: number,
  ) {
    if (canvas.width !== size[0] || canvas.height !== size[1]) {
      [canvas.width, canvas.height] = size;
      // A texture keeps the size it was first sent with.
      map.dispose();
    }
    ctx.setTransform(size[0] / WIDTH, 0, 0, size[1] / HEIGHT, 0, 0);
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.save();
    ctx.beginPath();
    ctx.rect(EDGE, 0, WIDTH - 2 * EDGE, HEIGHT);
    ctx.clip();
    // The older of two is on top.
    for (const { bubble, state } of shown.toReversed())
      drawBubble(bubble, state, time, bubble === chosen);
    ctx.restore();
    map.needsUpdate = true;
  }

  return {
    /** Draws into the part of the view that holds the picture. */
    draw(
      renderer: THREE.WebGLRenderer,
      bubbles: Bubble[],
      chosen: Bubble | null,
      time: number,
      [, , width, height]: readonly number[],
    ) {
      if (!bubbles.length) return;
      loading ??= load();
      const shown = bubbles.flatMap((bubble) => {
        const state = bubbleAt(bubble, time);
        return state ? [{ bubble, state }] : [];
      });
      if (!ready || !shown.length) return;
      const ratio = renderer.getPixelRatio(),
        size = [
          Math.min(width * ratio, LARGEST_SCALE * WIDTH),
          Math.min(height * ratio, LARGEST_SCALE * HEIGHT),
        ].map((side) => Math.max(1, Math.round(side))),
        // The game draws a new picture every two ticks.
        tick = Math.floor(time / 2) * 2,
        look = JSON.stringify([
          size,
          shown.map(({ bubble, state }) => [
            bubbles.indexOf(bubble),
            state,
            bubble === chosen,
            bubble.shape === "thought" && slideOf(bubble, tick),
            MOVING.test(bubble.pages[state.page]) && tick,
          ]),
        ]);
      if (drawn?.bubbles !== bubbles || drawn.look !== look) {
        redraw(size, shown, chosen, tick);
        drawn = { bubbles, look };
      }
      const { autoClear } = renderer;
      renderer.autoClear = false;
      renderer.render(plane, lens);
      renderer.autoClear = autoClear;
    },
    close() {
      map.dispose();
      material.dispose();
      plane.geometry.dispose();
    },
  };
}
