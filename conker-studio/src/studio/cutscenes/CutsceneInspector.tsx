import { useEffect, useRef } from "react";
import { AssetLink } from "../../components/AssetLink/AssetLink.tsx";
import { Button } from "../../components/Button/Button.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { PropertyRow } from "../../components/PropertyRow/PropertyRow.tsx";
import { isFocusLost } from "../../components/useRestoredFocus.ts";
import { clock, isPlaced, shots, trackKind } from "../scenes/cutscene.ts";
import {
  eventLabel,
  eventsNotShown,
  trackLabel,
} from "../scenes/cutsceneEvents.ts";
import { cutsceneName } from "../scripts/referenceNames.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import { CutsceneLinks } from "./CutsceneLinks.tsx";
import { timelineOf, useCutscene, type OpenCutscene } from "./loadCutscene.ts";
import type { TimelineRow } from "./timelineRows.ts";

/** The chosen row of a cutscene, and all that it uses and leads to. */
export function CutsceneInspector() {
  const { row } = useStudio();
  return row ? <Properties script={row} /> : null;
}

function Properties({ script }: { script: Asset }) {
  const studio = useStudio(),
    { value: opened, error } = useCutscene(script);
  return (
    <>
      <h4>Cutscene · {script.id}</h4>
      <h2>{cutsceneName(script) || "Cutscene " + script.native}</h2>
      <AssetLink id={"scene:" + script.scene} />
      <AssetLink id={script.id}>Open its commands in Scripts</AssetLink>
      {studio.edited[script.id] && (
        <p>
          The project changes this cutscene. Studio still shows the original
          one.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {opened && <Contents script={script} opened={opened} />}
    </>
  );
}

function TimeButton({
  time,
  text,
  detail,
}: {
  time: number;
  text: string;
  detail?: string;
}) {
  const studio = useStudio();
  return (
    <Button
      className="cutscene-event"
      onClick={() => studio.seekCutscene?.(time)}
    >
      <span>{clock(time)}</span>
      <span>
        {text}
        {detail && <small>{detail}</small>}
      </span>
    </Button>
  );
}

function ChosenRow({ row, clear }: { row: TimelineRow; clear: () => void }) {
  return (
    <section className="cutscene-chosen" aria-label="Chosen row">
      <h3>{row.name}</h3>
      {row.detail && <small>{row.detail}</small>}
      {row.asset && <AssetLink id={row.asset} />}
      <Button onClick={clear}>Choose nothing</Button>
      <h4>Keys and events · {row.entries.length}</h4>
      <ExpandableList
        rows={row.entries}
        empty="Nothing is stored for it."
        render={({ time, text }, index) => (
          <TimeButton key={index} time={time} text={text} />
        )}
      />
    </section>
  );
}

function Contents({ script, opened }: { script: Asset; opened: OpenCutscene }) {
  const studio = useStudio(),
    { cutscene } = opened,
    { start, length, tracks } = cutscene,
    row = timelineOf(studio, script, opened).rows.get(
      studio.tab.timelineRow ?? "",
    ),
    notShown = eventsNotShown(cutscene),
    hint = useRef<HTMLParagraphElement>(null),
    isCleared = useRef(false);
  // The button that was pressed is gone.
  useEffect(() => {
    if (isCleared.current && isFocusLost()) hint.current?.focus();
    isCleared.current = false;
  }, [row]);
  return (
    <>
      <PropertyRow label="Length">{clock(length - start)}</PropertyRow>
      <PropertyRow label="Shots">{shots(cutscene).length}</PropertyRow>
      {row ? (
        <ChosenRow
          key={row.id}
          row={row}
          clear={() => {
            isCleared.current = true;
            studio.set({ timelineRow: null });
          }}
        />
      ) : (
        <p ref={hint} tabIndex={-1}>
          Choose a row of the timeline, or click a character, object or camera,
          to see its keys and events. Diamonds are keys, upright marks are
          events, and hollow marks are events that Studio does not show.
        </p>
      )}
      <CutsceneLinks
        script={script}
        cutscene={cutscene}
        jump={(time) => studio.seekCutscene?.(time)}
      />
      <details>
        <summary>Events not shown · {notShown.length}</summary>
        <p>
          Studio plays the cameras, characters, objects, speech, subtitles,
          sound effects and music, without the echo of sound effects or the
          background sounds of the scene. The game does not store what music
          already plays when a cutscene starts, so Studio uses the most likely
          tune. Characters that the cutscene does not move are hidden, as in the
          game. Objects are where the events before the cutscene leave them, as
          far as the game always does the same. Eyes do not look around yet, and
          items that change their picture keep the first one.
          {tracks.some(
            (track) => track.kind === trackKind.set && isPlaced(track),
          ) &&
            " The game can also move this whole set to where the cutscene is started."}
        </p>
        <ExpandableList
          rows={notShown}
          empty="Every event is shown."
          render={(event) => (
            <TimeButton
              key={event.track + ":" + event.position}
              time={event.time}
              text={eventLabel(event, script.texts)}
              detail={trackLabel(tracks[event.track], event.track)}
            />
          )}
        />
      </details>
    </>
  );
}
