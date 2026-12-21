import type { AnimationClip, ViewerModel } from "../src/viewer/viewerTypes.ts";
export type CachedModel = ViewerModel & {
  shared?: { archive: number; slots: number[]; bind: number[][] };
};
import { bones, loadClip } from "../src/models/playback.ts";
import assert from "node:assert/strict";
export function playback(
  model: CachedModel,
  read: (key: string) => Uint8Array,
) {
  model.animations = new Map();
  model.rec = {
    ...model.rec,
    clips: model.clips.map((_, n) =>
      model.shared
        ? `01-${String(model.shared.archive).padStart(4, "0")}-00.${model.shared.slots[n]}.json`
        : `${model.id}.${n}.json`,
    ),
  };
  return async (n: number): Promise<AnimationClip> => {
    const clip = await loadClip(model, n, read);
    assert(clip);
    for (const frame of [0, (clip.frames - 1) / 2, clip.frames - 1]) {
      const matrices: number[][] = bones(model, clip, frame);
      assert.equal(matrices.length, model.joints.length);
      assert(matrices.every((m) => m.every(Number.isFinite)));
    }
    return clip;
  };
}
