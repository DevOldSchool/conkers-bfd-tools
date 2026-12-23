import {
  adjustPixels,
  changedArea,
  copyRect,
  eraseRect,
  constrain,
  fillArea,
  hasAlpha,
  intersect,
  isNeutral,
  mirroredPoints,
  neutralAdjustments,
  paintLine,
  paintRectangle,
  pasteClip,
  readPixel,
  restoreRect,
  transformClip,
  union,
  wholeImage,
  type Adjustments,
  type Brush,
  type ClipTransform,
  type Mirror,
  type PixelImage,
  type Point,
  type Rect,
  type Rgba,
} from "./pixelEdits.ts";

export interface Step {
  /** When it was made, compared with steps of every other texture. */
  order: number;
  label: string;
  area: Rect;
  before: PixelImage;
  after: PixelImage;
}
/** What the project holds since the edits were last staged. */
interface StagedState {
  /** The newest edit it includes. */
  step?: Step;
  hashes: string[];
  sha256: string;
  previous: { staged: StagedState | null; wasRecovered: boolean };
}
type Pending = { before: Uint8ClampedArray<ArrayBuffer> } & (
  | { kind: "adjust"; settings: Adjustments }
  | {
      kind: "move";
      label: string;
      clip: PixelImage;
      /** The image without the moving pixels. */
      under: Uint8ClampedArray<ArrayBuffer>;
      /** What was selected before, for when this is cancelled. */
      selection: Rect | null;
    }
);

const maxSteps = 500;
const maxHistoryBytes = 128 * 1024 * 1024;
const stepBytes = ({ before, after }: Step) =>
  before.data.length + after.data.length;

let stepsMade = 0;

/**
 * The texture whose undo or redo comes next when several share one history.
 * Undo takes back the newest step and redo repeats the last one undone. A step
 * undone before newer paint is not repeated.
 */
export function nextInHistory(
  drafts: TextureDraft[],
  direction: "undo" | "redo",
) {
  const pending = drafts.find((draft) => draft.pending);
  if (pending) return direction === "undo" ? pending : undefined;
  const newest = Math.max(
    0,
    ...drafts.map(({ undoSteps }) => undoSteps.at(-1)?.order ?? 0),
  );
  if (direction === "undo")
    return drafts.find(({ undoSteps }) => undoSteps.at(-1)?.order === newest);
  const undone = drafts.filter(
    ({ redoSteps }) => (redoSteps.at(-1)?.order ?? 0) > newest,
  );
  return undone.sort(
    (a, b) => a.redoSteps.at(-1)!.order - b.redoSteps.at(-1)!.order,
  )[0];
}

/**
 * Unstaged edits to one texture. Its undo history is separate from the
 * project's, which only sees the result once it is staged.
 */
export class TextureDraft implements PixelImage {
  readonly id: string;
  /** The layer it started from. */
  readonly source: string;
  /** The RT64 keys it will replace. */
  hashes: string[];
  /** The model part whose UVs are drawn over the image. */
  uvTarget = "";
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  readonly startedWithAlpha: boolean;
  /** Changes with every edit, so views know when to redraw. */
  version = 0;
  selection: Rect | null = null;
  /** An adjustment or moving pixels that can still be cancelled. */
  pending: Pending | null = null;
  readonly undoSteps: Step[] = [];
  readonly redoSteps: Step[] = [];
  /** Brought back after Studio stopped without staging it. */
  wasRecovered = false;
  private staged: StagedState | null = null;
  /** The settings of the color controls while they change nothing. */
  private idleSettings = neutralAdjustments;
  private shapeArea: Rect | null = null;
  private strokeStart: Uint8ClampedArray<ArrayBuffer> | null = null;
  private alphaCheck = { version: -1, value: false };

  constructor(
    id: string,
    source: string,
    image: PixelImage,
    hashes: string[],
    startedWithAlpha = hasAlpha(image),
  ) {
    this.id = id;
    this.source = source;
    this.hashes = hashes;
    this.width = image.width;
    this.height = image.height;
    this.data = image.data;
    this.startedWithAlpha = startedWithAlpha;
  }

  get isChanged() {
    if (this.wasRecovered || this.pending) return true;
    if (!this.staged) return this.undoSteps.length > 0;
    const { step, hashes } = this.staged;
    return step !== this.undoSteps.at(-1) || hashes !== this.hashes;
  }
  /** The checksum of the project override these edits were staged as. */
  get stagedAs() {
    return this.staged?.sha256;
  }
  /** Keeps the edits open after the project took them up to `step`. */
  markStaged(sha256: string, step: Step | undefined, hashes: string[]) {
    const { staged, wasRecovered } = this;
    this.staged = {
      step,
      hashes,
      sha256,
      previous: { staged, wasRecovered },
    };
    this.wasRecovered = false;
  }
  /** Makes the edits unstaged again after the project went back. */
  markUnstaged() {
    if (!this.staged) return;
    const { staged, wasRecovered } = this.staged.previous;
    this.staged = staged;
    this.wasRecovered = wasRecovered;
  }
  get isPainting() {
    return !!this.strokeStart;
  }
  get settings() {
    return this.pending?.kind === "adjust"
      ? this.pending.settings
      : this.idleSettings;
  }
  get alpha() {
    if (this.alphaCheck.version !== this.version)
      this.alphaCheck = { version: this.version, value: hasAlpha(this) };
    return this.alphaCheck.value;
  }

  private withData(data: Uint8ClampedArray<ArrayBuffer>): PixelImage {
    return { width: this.width, height: this.height, data };
  }
  private record(label: string, before: Uint8ClampedArray<ArrayBuffer>) {
    this.version++;
    const area = changedArea(before, this);
    if (!area) return;
    this.undoSteps.push({
      order: ++stepsMade,
      label,
      area,
      before: copyRect(this.withData(before), area),
      after: copyRect(this, area),
    });
    this.redoSteps.length = 0;
    let bytes = this.undoSteps.reduce(
      (total, step) => total + stepBytes(step),
      0,
    );
    // Keep the latest step even if it alone exceeds the limit.
    while (
      this.undoSteps.length > 1 &&
      (this.undoSteps.length > maxSteps || bytes > maxHistoryBytes)
    )
      bytes -= stepBytes(this.undoSteps.shift()!);
  }
  private change(label: string, edit: () => void) {
    this.apply();
    const before = this.data.slice();
    edit();
    this.record(label, before);
  }

  startStroke() {
    this.apply();
    this.strokeStart = this.data.slice();
  }
  stroke(from: Point, to: Point, brush: Brush) {
    this.version++;
    return paintLine(this, from, to, { ...brush, selection: this.selection });
  }
  /** Redraws the shape being dragged. Returns the area that may differ. */
  shape(
    kind: "Line" | "Rectangle",
    from: Point,
    to: Point,
    brush: Brush,
    {
      isFilled = false,
      isConstrained = false,
    }: { isFilled?: boolean; isConstrained?: boolean } = {},
  ) {
    if (!this.strokeStart) return null;
    this.version++;
    const previous = this.shapeArea;
    if (previous)
      restoreRect(
        this,
        previous,
        copyRect(this.withData(this.strokeStart), previous),
      );
    const end = isConstrained ? constrain(from, to, kind === "Line") : to,
      limited = { ...brush, selection: this.selection };
    this.shapeArea =
      kind === "Line"
        ? paintLine(this, from, end, limited)
        : paintRectangle(this, from, end, limited, isFilled);
    return previous && this.shapeArea
      ? union(previous, this.shapeArea)
      : (previous ?? this.shapeArea);
  }
  /** Whether a pixel was clear before the stroke in progress. */
  wasClear([x, y]: Point) {
    return (this.strokeStart ?? this.data)[(y * this.width + x) * 4 + 3] < 128;
  }
  endStroke(label: string) {
    if (!this.strokeStart) return;
    const before = this.strokeStart;
    this.strokeStart = null;
    this.shapeArea = null;
    this.record(label, before);
  }
  /** Gives up the stroke or shape in progress. */
  cancelStroke() {
    if (!this.strokeStart) return;
    this.data.set(this.strokeStart);
    this.strokeStart = null;
    this.shapeArea = null;
    this.version++;
  }
  /** A pixel's color before any adjustment that is only previewed. */
  colorAt(point: Point) {
    return readPixel(
      this.pending?.kind === "adjust"
        ? this.withData(this.pending.before)
        : this,
      point,
    );
  }
  fill(start: Point, color: Rgba, tolerance: number, mirror?: Mirror) {
    this.change("Fill", () => {
      for (const point of mirroredPoints(this, start, mirror))
        fillArea(this, point, color, { tolerance, selection: this.selection });
    });
  }

  select(area: Rect | null) {
    this.apply();
    this.selection = area;
  }
  copySelection() {
    // Moving pixels can extend past the edge, where the image has none.
    if (this.pending?.kind === "move") return this.pending.clip;
    return this.selection && copyRect(this, this.selection);
  }
  clearSelection(label = "Clear selection") {
    const { selection } = this;
    if (!selection) return;
    this.change(label, () => eraseRect(this, selection));
  }
  /** Picks up the selected pixels so they can be moved. */
  lift() {
    const clip = this.copySelection();
    if (!clip || this.pending?.kind === "move") return;
    this.apply();
    const before = this.data.slice();
    const under = this.data.slice();
    eraseRect(this.withData(under), this.selection!);
    this.pending = {
      kind: "move",
      label: "Move",
      before,
      under,
      clip,
      selection: this.selection,
    };
  }
  paste(clip: PixelImage) {
    this.apply();
    const before = this.data.slice();
    this.pending = {
      kind: "move",
      label: "Paste",
      before,
      under: before,
      clip,
      selection: this.selection,
    };
    this.moveTo(this.selection ?? { x: 0, y: 0 });
  }
  /** Moves lifted or pasted pixels. Parts outside the image are cut off. */
  moveTo({ x, y }: { x: number; y: number }) {
    if (this.pending?.kind !== "move") return;
    const { under, clip } = this.pending;
    // Keep a corner inside so the pixels can always be picked up again.
    const left = Math.min(this.width - 1, Math.max(1 - clip.width, x)),
      top = Math.min(this.height - 1, Math.max(1 - clip.height, y));
    this.data.set(under);
    pasteClip(this, clip, { x: left, y: top });
    this.selection = {
      x: left,
      y: top,
      width: clip.width,
      height: clip.height,
    };
    this.version++;
  }

  /** Flips or turns the selected or moving pixels around their middle. */
  transformSelection(change: ClipTransform) {
    this.lift();
    if (this.pending?.kind !== "move") return;
    const { clip } = this.pending,
      { x, y } = this.selection!,
      turned = transformClip(clip, change);
    this.pending.clip = turned;
    this.moveTo({
      x: x + Math.trunc((clip.width - turned.width) / 2),
      y: y + Math.trunc((clip.height - turned.height) / 2),
    });
  }

  adjust(settings: Adjustments) {
    if (isNeutral(settings)) {
      // Nothing to preview yet, such as a color replaced by itself.
      if (this.pending?.kind === "adjust") this.cancel();
      this.idleSettings = settings;
      return;
    }
    if (this.pending?.kind !== "adjust") {
      this.apply();
      this.pending = { kind: "adjust", before: this.data.slice(), settings };
    }
    this.pending.settings = settings;
    this.data.set(this.pending.before);
    adjustPixels(this, settings, this.selection ?? undefined);
    this.version++;
  }

  /** Keeps the pending change as one undo step. */
  apply() {
    const { pending } = this;
    if (!pending) return;
    this.pending = null;
    this.idleSettings = neutralAdjustments;
    if (this.selection)
      this.selection = intersect(wholeImage(this), this.selection);
    this.record(
      pending.kind === "move" ? pending.label : "Adjust",
      pending.before,
    );
  }
  cancel() {
    const { pending } = this;
    if (!pending) return;
    this.pending = null;
    this.idleSettings = neutralAdjustments;
    this.data.set(pending.before);
    if (pending.kind === "move") this.selection = pending.selection;
    this.version++;
  }

  undo() {
    if (this.isPainting) return;
    if (this.pending) return this.cancel();
    const step = this.undoSteps.pop();
    if (!step) return;
    restoreRect(this, step.area, step.before);
    this.redoSteps.push(step);
    this.version++;
  }
  redo() {
    if (this.isPainting || this.pending) return;
    const step = this.redoSteps.pop();
    if (!step) return;
    restoreRect(this, step.area, step.after);
    this.undoSteps.push(step);
    this.version++;
  }
}
