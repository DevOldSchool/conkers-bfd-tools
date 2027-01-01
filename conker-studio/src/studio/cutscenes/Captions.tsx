import { Button } from "../../components/Button/Button.tsx";
import { captionsOf, type Caption } from "../scenes/captions.ts";
import { clock } from "../scenes/cutscene.ts";
import { captionPageProblem } from "../scenes/subtitleText.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import { changeCaption } from "./editTimes.ts";
import type { OpenCutscene } from "./loadCutscene.ts";
import { PageField } from "./PageField.tsx";

/** The words that a few cutscenes show without a bubble. */
export function Captions({
  script,
  opened,
}: {
  script: Asset;
  opened: OpenCutscene;
}) {
  const captions = captionsOf(opened.stored, opened.edit);
  if (!captions.length) return null;
  return (
    <details open>
      <summary>Captions</summary>
      <small>
        The game writes them straight on the picture, which Studio does not
        show. Their times and number of pages stay as they are.
      </small>
      {captions.map((caption) => (
        <CaptionPages
          key={caption.index}
          script={script}
          opened={opened}
          caption={caption}
        />
      ))}
    </details>
  );
}

function CaptionPages({
  script,
  opened,
  caption: { index, time, turns, pages, originals, style },
}: {
  script: Asset;
  opened: OpenCutscene;
  caption: Caption;
}) {
  const studio = useStudio();
  return pages.map((page, i) => {
    const from = i ? turns[i - 1] : time,
      name = `Caption page ${i + 1}`;
    return (
      <div key={i} className="caption-page" role="group" aria-label={name}>
        {from === undefined ? (
          <span>{name} · never shows</span>
        ) : (
          <Button
            title={`Go to ${clock(from)}`}
            onClick={() => studio.seekCutscene?.(from)}
          >
            {name} · {clock(from)}
          </Button>
        )}
        <PageField
          label={`Text of caption page ${i + 1}`}
          value={page}
          original={originals[i]}
          problem={(value) =>
            value === originals[i] ? null : captionPageProblem(value, style)
          }
          onFocus={() => from !== undefined && studio.seekCutscene?.(from)}
          onCommit={(value) =>
            changeCaption(studio, script, opened, index, pages.with(i, value))
          }
        />
      </div>
    );
  });
}
