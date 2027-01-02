import { volumeBounds } from "../../src/studio/scenes/volumes.ts";
import { page } from "../../src/studio/scenes/logic.ts";
import { z } from "zod";
import { coverage, requireThat } from "../../src/studio/catalog.ts";
import { sceneFields } from "../../src/studio/project.ts";
import type { ToolRegistry } from "../toolRegistry.ts";
import { asset, text, index, paged } from "../toolSchemas.ts";
import { summarizeAsset } from "../assetDetails.ts";
import { describeCutscene, openCutscene } from "../cutsceneChanges.ts";
import {
  editedCutscene,
  withCutsceneEdit,
} from "../../src/studio/scenes/cutsceneEdit.ts";
import type { CutsceneEdit } from "../../src/studio/types.ts";
import {
  cameraAt,
  channel,
  isPlaced,
  liveCamera,
  lookMode,
  objectSwitches,
  shots,
  ticksPerSecond,
  trackKind,
  trackOf,
} from "../../src/studio/scenes/cutscene.ts";
import {
  actorAt,
  movedRecord,
  objectAt,
  readCast,
} from "../../src/studio/scenes/cutsceneActors.ts";
import {
  faceAt,
  readFace,
  speakerCues,
} from "../../src/studio/scenes/cutsceneFaces.ts";
import { loadMusic, readMusic } from "../../src/studio/scenes/cutsceneMusic.ts";
import {
  mouthCues,
  spokenParts,
  streamLength,
  voiceAt,
} from "../../src/studio/scenes/cutsceneSpeech.ts";
import {
  bubbleAt,
  readBubbles,
} from "../../src/studio/scenes/cutsceneSubtitles.ts";
import { displayText } from "../../src/studio/audio/dialogue.ts";
import { sceneRecords } from "../../src/studio/scenes/sceneRecords.ts";

const trackKinds: Record<number, string> = Object.fromEntries(
  Object.entries(trackKind).map(([name, kind]) => [kind, name]),
);
const channels: Record<number, string> = Object.fromEntries(
  Object.entries(channel).map(([name, id]) => [id, name]),
);
const xyz = z.tuple([z.number(), z.number(), z.number()]);

export function registerSceneTools({
  library,
  registerTool,
  projects,
}: ToolRegistry) {
  return [
    registerTool(
      "scene_records",
      "List placements, characters and volumes by scene, kind and inclusive world position. A row of kind character has its stored spawn record in spawn, and its index is the number a script passes to actor(). Characters with spawn.inactive 1 are added after the scene loads, usually by a script or cutscene. A character's path has points of X, Y, Z and a value. The first is the middle of the area it reacts in, with a radius of 8 times its value (0 for no limit). Scripts count the points after it from 0. If spawn.character is 255, the path is a plain line without an area. A row of kind node is a point of the navigation graph. Its neighbors are positions in the graph, and 255 means none. Pass a project revision to include pending edits.",
      {
        source: text,
        scene: index.max(68),
        kind: text.optional(),
        min: xyz.optional(),
        max: xyz.optional(),
        project: text.optional(),
        revision: index.optional(),
        ...paged,
      },
      "read",
      (input, catalog) => {
        const project = input.project ? projects.requireRevision(input) : null;
        const records = catalog
          .refs("scene:" + input.scene)
          .outgoing.filter(
            (edge) =>
              edge.role === "Contains" ||
              edge.role === "Initial slot" ||
              edge.role === "Draft group",
          )
          .map((edge) => catalog.get(edge.to))
          .filter((record) => !input.kind || record.kind === input.kind)
          .map((record) => ({
            ...summarizeAsset(record),
            scene: record.scene,
            model: record.model,
            world: record.world,
            position: project?.edits[record.id]?.position || record.position,
            rotation: project?.edits[record.id]?.rotation || record.rotation,
            scale: project?.edits[record.id]?.scale || record.scale,
            dimensions:
              project?.edits[record.id]?.dimensions || record.dimensions,
            angles: record.angles,
            shape: record.shape,
            radius: record.radius,
            spawn: record.spawn,
            startAnimation: record.startAnimation,
            startPair: record.startPair,
            path: record.path,
            node: record.node,
            bounds: volumeBounds({ ...record, ...project?.edits[record.id] }),
            modified: !!project?.edits[record.id],
            editable: sceneFields(record),
          }))
          .filter(
            (record) =>
              (!input.min ||
                record.position?.every(
                  (coordinate, axis) => coordinate >= input.min![axis],
                )) &&
              (!input.max ||
                record.position?.every(
                  (coordinate, axis) => coordinate <= input.max![axis],
                )),
          );
        return {
          ...page(records, input.offset, input.limit),
          revision: project?.revision,
          units: "World XYZ, Y up. Bounds test uses record origins.",
          limits: {
            position: [-32768, 32767],
            rotation: [-32768, 32767],
            dimensions: [1, 32767],
            scale: "positive floats up to 1000",
          },
          coverage,
        };
      },
    ),
    registerTool(
      "cutscene_tracks",
      "Read the tracks of a scene script, which is how the game stores a cutscene. Times are in 1/60 s. Without a track it lists every track, the shots between cuts and the length. With a track it pages the stored path points and values. Pass times to get where the live camera is, the direction it looks in, its roll and its field of view, in degrees, and to get what is heard: the stream that speaks, how many seconds into it and how loud from 0 to 1, the same for each music sequence, and the text of each subtitle. The seconds of music count from its start or its last jump. The game does not store what already plays when a cutscene starts, so that music is a guess. Pass a project revision to include the project's edits of the cutscene. Edits to audio, and sound effects, are not included. Pass times with an actor or prop track to get where it is, whether it is shown, its rotation in degrees (applied Y, Z, X), its scale and, for an actor, its opacity, its animation and frame (30 a second), its face and the actor and joint that hold it, which replace its own position. A face has the mouth shapes it changes between and how far from 0 to 1, the numbers of its two eye pictures and two others, and the degrees that a command opens its jaw. Positions are world XYZ, Y up. A camera or placement is null when there is none, such as after an actor is removed.",
      {
        ...asset,
        track: index.optional(),
        times: z.array(index.max(32767)).min(1).max(100).optional(),
        project: text.optional(),
        revision: index.optional(),
        ...paged,
      },
      "read",
      async (input, catalog) => {
        const record = catalog.get(input.id);
        requireThat(record.kind === "script", "Choose a scene script");
        const project = input.project ? projects.requireRevision(input) : null,
          edit = project?.edits[record.id] as CutsceneEdit | undefined,
          stored = await catalog.cutscene(record.id),
          { keys, texts } = edit ? withCutsceneEdit(stored, edit) : stored;
        const { cutscene, scores } = await loadMusic(
          editedCutscene(record, stored, edit),
          record,
          catalog.records,
          (key) => library.read(key),
        );
        requireThat(
          (input.times ?? []).every((time) => time <= cutscene.length),
          `This cutscene ends at ${cutscene.length}`,
        );
        const lengthOf = (stream: number) =>
            streamLength(catalog.records, stream),
          tunes = input.times
            ? readMusic(
                cutscene,
                record,
                catalog.records,
                scores,
                spokenParts(cutscene, lengthOf),
              )
            : [],
          music = (time: number) =>
            tunes.flatMap(({ sequence, from, volume, channels }) => {
              const level = volume[time - from];
              return level && channels.some((levels) => levels[time - from])
                ? [
                    {
                      sequence: "sequence:" + sequence,
                      seconds: (time - from) / ticksPerSecond,
                      level,
                    },
                  ]
                : [];
            });
        const bubbles = readBubbles(cutscene, texts),
          speech = (time: number) => {
            const voice = voiceAt(cutscene, lengthOf, time);
            return (
              voice && {
                stream: "stream:" + voice.stream,
                seconds: voice.elapsed,
                level: voice.level,
              }
            );
          };
        const describe = (index: number) => {
          const track = cutscene.tracks[index];
          return {
            track: index,
            kind: trackKinds[track.kind] ?? track.kind,
            subject:
              track.kind === trackKind.camera ? undefined : track.subject,
            looksAt:
              track.kind === trackKind.camera
                ? {
                    [lookMode.angles]: "its own angles",
                    [lookMode.track]: "track " + track.target,
                    [lookMode.actor]: "actor " + (track.target & 255),
                  }[track.subject]
                : undefined,
            used: isPlaced(track),
            points: track.points.length,
            values: (keys[index] ?? []).length,
          };
        };
        const summary = {
          asset: record.id,
          revision: project?.revision,
          start: cutscene.start,
          length: cutscene.length,
          cameras: input.times?.map((time) => {
            const camera = cameraAt(cutscene, liveCamera(cutscene, time), time);
            if (!camera) return { time, camera };
            const { distance: _, ...view } = camera;
            return { time, camera: view };
          }),
          heard: input.times?.map((time) => ({
            time,
            speech: speech(time),
            music: music(time),
            subtitles: bubbles.flatMap((bubble) => {
              const state = bubbleAt(bubble, time);
              return state
                ? [
                    {
                      text: displayText(bubble.pages[state.page]),
                      shape: bubble.shape,
                      page: state.page,
                      pages: bubble.pages.length,
                      opacity: state.text,
                    },
                  ]
                : [];
            }),
          })),
          coverage,
        };
        if (input.track === undefined)
          return {
            ...summary,
            shots: shots(cutscene),
            ...page(
              cutscene.tracks.map(({ index }) => describe(index)),
              input.offset,
              input.limit,
            ),
          };
        const track = cutscene.tracks[input.track];
        requireThat(track, "Choose one of the script's tracks");
        const rows = sceneRecords({ catalog }, record.scene),
          cast = readCast(
            cutscene,
            catalog.actors[record.scene],
            catalog.motions,
          );
        const member =
            track.kind === trackKind.actor
              ? cast.get(track.subject)
              : undefined,
          faceModel = catalog.faces[member?.actor.body ?? -1],
          face =
            member && faceModel
              ? readFace(
                  member,
                  faceModel,
                  cutscene,
                  speakerCues(
                    record.id,
                    cutscene,
                    mouthCues(cutscene, catalog.records),
                  ).get(track.subject),
                )
              : null;
        const placement = (time: number) => {
          if (track.kind === trackKind.actor) {
            const state = actorAt(cast, track.subject, time);
            if (!state) return null;
            const { id: _, old, carrier, motion, ...place } = state,
              { body } = cast.get(track.subject)!.actor;
            return {
              shown: body !== null && place.opacity > 0,
              ...place,
              ...motion,
              fadingFrom: old,
              face: face && faceAt(face, time),
              heldBy: carrier,
            };
          }
          const row = movedRecord(rows, track),
            last = trackOf(cutscene, track.kind, track.subject);
          if (!row || !last) return null;
          return {
            shown: objectSwitches(cutscene, time).get(track.subject) ?? true,
            position: row.position,
            rotation: row.rotation,
            scale: row.scale,
            // The game leaves pieces baked into the level where they are.
            // The game applies the last track of an object that has two.
            ...objectAt(last, row, time),
          };
        };
        const moves =
          track.kind === trackKind.actor || track.kind === trackKind.prop;
        return {
          ...summary,
          ...describe(track.index),
          moves: moves ? movedRecord(rows, track)?.id : undefined,
          placements: moves
            ? input.times?.map((time) => ({ time, placement: placement(time) }))
            : undefined,
          height: track.height,
          points: track.points.map(([x, y, z, straight]) => ({
            position: [x, y, z],
            curved: straight === 0,
          })),
          ...page(
            (keys[track.index] ?? []).map(([time, channel, value, even]) => ({
              time,
              channel: channels[channel] ?? channel,
              value,
              curved: even === 0,
            })),
            input.offset,
            input.limit,
          ),
        };
      },
    ),
    registerTool(
      "cutscene_times",
      "Read what can change in a cutscene: its length, cuts, camera points, the direction, roll and zoom of cameras, the animations of characters, subtitles, speech and sounds. Times are in 1/60 s, and length is the time of the end. Each cut and part has an id for the steps of changes_preview, its time, its original time and the first and last time it can move to. The first cut only sets the camera that the cutscene opens with, so it cannot move. A new cut has no original time, one with another camera has its originalCamera, and removedCuts lists those that are gone. One with afterEnd only happens if the cutscene gets longer. The id stays the same when it moves, but two identical sounds of a track that move past each other swap theirs, so read this again then. A part has one or more events, which can also move by themselves. A subtitle has its text by index, with codes for colors and buttons in braces, such as {red}. It also has the place of its bubble in percent, pageRoom with the times at which a new page can start, and removedPages. A new subtitle, recording or sound has no original time, removedParts lists those of the original that are gone, and lateParts new ones after the end. Captions are words without a bubble, by the index of their text. Speech takes its subtitles along, listed in takesAlong, and the mouth movements that the script stores, unless it moves alone, which has a range of its own. Each camera has the world position of the points of its path, and the original points if they changed. One with canFilm set to false follows something that has no place, so no cut can go to it. Its shots list when it is live, with its yaw, pitch, roll and vertical field of view in degrees at the start of each. If one of those was set by hand, changed has its values before and after at the time when they differ most. Each of the characters has its animations with the ID, start and range of each. run is repeat, once (which then holds), fit (once until the next start) or still (its first pose), ticks is how long one run takes and speed 1 is normal. count is how many animations it has, numbered from 0, and removed lists those of the original that are gone. Events in lost are after the end now, and those in gained were after it in the original. Only parts are paged. Pass a project revision to include pending edits.",
      {
        ...asset,
        project: text.optional(),
        revision: index.optional(),
        ...paged,
      },
      "read",
      async (input, catalog) => {
        const project = input.project ? projects.requireRevision(input) : null,
          edits = project?.edits ?? {},
          { parts, ...times } = describeCutscene(
            await openCutscene(catalog, input.id, edits),
            edits[input.id] as CutsceneEdit | undefined,
          );
        return {
          asset: input.id,
          revision: project?.revision,
          ...times,
          ...page(parts, input.offset, input.limit),
          coverage,
        };
      },
    ),
  ] as const;
}
