import { Checkbox } from "../../components/Checkbox/Checkbox.tsx";
import { ExpandableList } from "../../components/ExpandableList/ExpandableList.tsx";
import { eventKind } from "../scenes/cutscene.ts";
import { trackLabel } from "../scenes/cutsceneEvents.ts";
import { useStudio } from "../StudioContext.ts";
import type { Asset } from "../types.ts";
import type { OpenCutscene } from "./loadCutscene.ts";
import { MovableTime } from "./MovableTime.tsx";
import type { TimelineRow } from "./timelineRows.ts";

/** What each event does, by its first argument. */
const speechActions = [
  "Starts",
  "Starts to fade",
  "Has faded",
  "Stops",
  "Pauses",
  "Goes on",
];
const loopActions = ["Starts", "Stops", "Has faded in", "Starts to fade out"];

/** When a recording or sound effect plays in a cutscene. */
export function SoundTimes({
  script,
  opened,
  groups,
}: {
  script: Asset;
  opened: OpenCutscene;
  groups: TimelineRow["groups"];
}) {
  const studio = useStudio(),
    { tracks } = opened.cutscene,
    isSpeech = groups[0].events[0].record[0] === eventKind.speech,
    places = groups.map(
      ({ events: [{ track }], original }) => `${track}:${original}`,
    );
  /** Stays the same when one passes another, so that the focus goes along. */
  const keyOf = (index: number) =>
    [
      places[index],
      places.slice(0, index).filter((place) => place === places[index]).length,
    ].join(":");
  return (
    <div>
      {isSpeech && (
        <Checkbox
          checked={!studio.tab.isSpeechAlone}
          onChange={(isWhole) => studio.set({ isSpeechAlone: !isWhole })}
        >
          Move its subtitles and mouth too
        </Checkbox>
      )}
      <ExpandableList
        rows={groups}
        render={(group, index) => {
          const { events } = group,
            [{ track, record }] = events,
            source = trackLabel(tracks[track], track),
            name = groups.length > 1 ? `Play ${index + 1}` : "Plays",
            actions =
              record[0] === eventKind.speech ? speechActions : loopActions;
          return (
            <div
              key={keyOf(index)}
              role="group"
              aria-label={`${name} · ${source}`}
            >
              <MovableTime
                script={script}
                opened={opened}
                moving={group}
                label={`${name} at`}
              >
                {name} · {source}
              </MovableTime>
              {events.length > 1 &&
                events.map((event, i) => (
                  <MovableTime
                    key={i}
                    script={script}
                    opened={opened}
                    moving={event}
                    label={`${name}: ${actions[event.record[3]] ?? "Event"}`}
                  >
                    {actions[event.record[3]] ?? "Event"}
                  </MovableTime>
                ))}
            </div>
          );
        }}
      />
    </div>
  );
}
