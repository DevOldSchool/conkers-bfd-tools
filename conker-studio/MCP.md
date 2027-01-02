# Conker Studio MCP

One local stdio server covers Models, Textures, Audio, Scenes, Scripts and Mod Builder. It starts the same Rust reader used by the desktop app. It works with the desktop closed. Nothing listens on a network port.

## Start read-only

From this directory, install dependencies with `npm ci` and build the native release reader with `npm run desktop`. Use Node.js 24 or later. Configure a stdio client to run Node directly with absolute paths. A client that uses an `mcpServers` object can use this example.

```json
{
  "mcpServers": {
    "conker-studio": {
      "command": "node",
      "args": [
        "/path/to/conkers-bfd-tools/conker-studio/mcp/server.ts",
        "--rom",
        "/private/input/conker_us.z64",
        "--pack",
        "/private/input/textures.rtz"
      ]
    }
  }
}
```

Omit the pack to work with original assets. Additional `--layer` arguments can name RT64 v5 packs. Missing optional inputs produce warnings. Pack order is saved by content fingerprint in a project. A missing pack falls through to the next enabled match. Without a project, later layers have higher priority.

The client controls paths and permissions when it starts the process. Tools cannot ask for new directories. The native reader can populate its local cache even during read-only inspection. The server emits MCP messages on stdout. It does not require a running game, Blender or a desktop window.

| Launch option                  | What it allows                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `--project /path/demo.cstudio` | Open one existing project. With write permission, create one at an unused path or save verified edits. |
| `--input /path/in`             | Read named replacement files, comparison GLBs and archives for verification.                           |
| `--output /path/out`           | Set an existing destination directory for enabled file operations.                                     |
| `--write`                      | Preview, commit, roll back, undo, redo and save project changes.                                       |
| `--export`                     | Write GLB, PNG and PCM16 WAV exports.                                                                  |
| `--build`                      | Write a verified RTZ or NRM build. It never installs the package.                                      |
| `--connect /path/to/socket`    | Join the explicitly authorised desktop project on Unix. Use this instead of a project path.            |
| `--control`                    | Navigate and frame an asset in the selected attached window.                                           |
| `--capture`                    | Capture a model or scene viewport. Also requires export permission and an output directory.            |

Use simple file names such as `blade.png` within the configured folders. Nested paths, symlinks as destination files, mismatched extensions and writes inside active source packs are rejected. Existing exports require an explicit `overwrite: true`. Keep the ROM, packs, projects, socket name and exported assets private.

## Inspect a source

1. Call `tools/list` to see input schemas and scope annotations. Call `studio_status` with `{}` to inspect available permissions and coverage without loading a ROM.
2. Call `catalog_open` with `{}`. Reuse its returned `source` in every subsequent call. Examine `warnings`, `categories` and `packs`. Use the returned IDs, even when labels change.
3. Try `asset_search` with `{"source":"<source>","kind":"texture","query":"1693","limit":40,"offset":0}`. Page in catalogue order, up to 100 rows per request. `asset_inspect` and `texture_layers` take the source and the selected `id`. Use `asset_references` with `direction` set to `incoming` to distinguish the two consumers. `reference_walk` follows multiple hops with a depth limit. Respect coverage, repetition and continuation fields.
4. Search `kind` `route` with query `route:01-0000-00 anim_0312`. Pass the exact returned route ID to `event_commands`. Its sound edge leads to `sound:1598`. Logical route 313 reaches `sound:1599`. Two routes using the same motion can have different events. Scene, script and actor command rows represent stored instructions. A candidate edge does not prove that the game executed it.
5. Use `scene_records` with a scene number and optional kind and position bounds. Add both project ID and revision to include edits. Inspect `placement:1:0` and `placement:1:1` individually to see different transforms for a shared model. Kind `character` lists the characters a scene stores. The last number of the ID is what a script passes to `actor()`, and `spawn.id` is what it passes to `spawnActor()`, which takes the first character with that ID. `spawn.inactive` is 1 for a character that is not there when the scene loads. The game adds it later, usually from a script or cutscene. `startAnimation` is the animation it starts with, by its number in the character's table, and `startPair` is its place in the model's animation archive. Some of these animations are not among the model's motions. `path` holds the character's path, with X, Y, Z and a value for each point. The first point is the middle of the area the character reacts in, with a radius of 8 times its value, or no limit for 0. Scripts count the points after it from 0. A record whose `spawn.character` is 255 has no such area, and its path is a plain line. Kind `node` lists the points of a scene's navigation graph. `node.neighbors` holds positions in that graph, and 255 for none, while scripts name a point by `node.id`. The label says what the game uses the point for. `spawn` holds the other stored fields, with names such as `unknown14` for bytes at that offset without a known purpose. Characters cannot be edited. Read a cutscene with `cutscene_tracks` and the ID of a scene script, such as `script:33:1`. It lists the tracks, the shots between cuts, where the game starts and the length, in 1/60 s. Add `track` to page its path points and values, or `times` to get the place, direction, roll and field of view of the live camera at up to 100 times before the end. `camera` is null in a script without one. `heard` lists the stream that speaks at each of those times, how far into it in seconds and how loud from 0 to 1, with the text of each subtitle. `music` lists the sequences that play in the same way, with the seconds since the sequence started or last jumped. The game does not store what already plays when a cutscene starts, so that music is a guess. Add project ID and revision to include the project's edits of the cutscene. `heard` follows the stored audio, not audio edits, and sound effects are not included. With `times` and the `track` of an actor or prop, `placements` gives where it is, whether it is shown, its rotation and scale. Some actors have no body and are never shown. What they wear and hold is not included, and neither is what earlier events do to objects. `asset_references` with the ID of the script gives the characters, objects, sounds and next script of a cutscene, and with `direction` set to `incoming` the event programs that can start it. A cutscene that the game's own code starts has none. An actor also has its opacity, its animation and frame, and `heldBy` with the actor and joint that hold it, which replace its own place. Its `face` has the two mouth shapes it is between, the numbers of its eye pictures, and the degrees that a command opens its jaw. The animation can move the jaw as well. `moves` is the scene record that the track moves, and is missing for the player. `cutscene_times` lists what can change in a cutscene, see below.

For `model_pose` or `model_export` use an asset such as `model:01-0000-00`. Pose frames start at zero at 30 fps. Export takes an explicit `routes` array. An empty array gives the bind pose. `model_compare` checks an input GLB against the source mesh and rig. `texture_export` requires `orientation` of `preview` for upright pixels or `pack` for RT64 row order. Use `Original`, `HD` or `Project` explicitly for model and texture exports. `audio_export` accepts Original or Project and an optional half-open sample range. It preserves sample rate and channel count. Project exports require the expected project ID and revision.

For dialogue, inspect a stream such as `stream:19`. Its `playbacks` array separates script events and includes inferred subtitle pages in source samples. Speakers remain unknown. Incoming references include conditional program calls with their script in `via`. Script ticks, sequence seconds and animation frames use separate clocks. WAV exports report clipped subtitle offsets for external captions or the first matched native track. Use `sequence:1` for a single-pass stereo instrument preview. Silent sequences have no WAV export. The optional `mix` field on `audio_export` selects `Full mix`, `Instrumental` or `Vocals` on vocal sequences. Sequence 66 defaults to the continuous listening reconstruction. Its `vocalCues` use absolute sample offsets on the reconstructed timeline. Full mix and Vocals include estimated `subtitles` on that timeline with range-relative `trimmed` offsets. Each cue identifies its stream and either a script page or a descriptive caption. Instrumental has no captions. Direct stream triggers remain separate outgoing references in the original clock. The preview uses source streams and ignores individual stream overrides.

## Make one reversible change

Call `project_open` with the source, or use `project_create` with the source and a name for an unused configured file. Keep the resulting `project.id` and `project.revision`. The following is an example `changes_preview` argument for a newly created project.

```json
{
  "source": "<source>",
  "project": "<project.id>",
  "revision": 0,
  "changes": [
    {
      "op": "transform",
      "target": "placement:1:0",
      "fields": { "position": [30, 30, 30] }
    }
  ]
}
```

- Inspect the affected IDs and validation results. Preview is all-or-nothing and holds one token in memory. A new preview replaces that token.
- Pass the same source, project and revision to `changes_finish`, plus `token` and `action` of `commit` or `rollback`. A commit makes one undo group. Rollback leaves the project untouched. Update the expected revision after every accepted change.
- Use `project_history` with `direction` of `undo` or `redo`. `project_save` atomically writes the checked revision and keeps session history. `project_close` refuses pending headless edits without explicit discard. Close or disconnect a live client without closing the desktop project.
- `changes_preview` also accepts `replace` for PNGs, `adjust` for color changes to an existing texture layer, `mesh` for compatible GLBs, `audio` for PCM replacements, trims, loops or optional caption tracks, `script` for numbers in an event program, `cutscene` for the times, subtitles, cameras and animations of a cutscene, `remove` for overrides, `packs` for priority and `profile` for named configurations. Check the tool schema for each variant. Use the RT64 `hash` from the chosen asset if a texture has multiple keys, or `allKeys` to replace every key that no other texture in the project uses. `adjust` takes a `layer` and optional `scale` of 1, 2 or 4, `region` in enlarged pixels, `hue`, `saturation`, `brightness`, `contrast`, `tint` with `tintAmount`, `alphaThreshold`, and `replaceColor` with `from`, `to` and `tolerance`. It gives the same pixels as the sliders in Studio. `script` takes `values` of `offset`, `operand` and `value`. Read `event_commands` first: the offset is the command's, the operand is its position in `args` from 0, and only operands with the `literal` mode can change. Sending the original number removes that edit. The first script edit adds a `Scripts` configuration that builds an NRM mod.
- `cutscene` takes the ID of a scene script as `target` and `steps` that apply in order. Read `cutscene_times` first, with project ID and revision to include earlier edits. It gives each cut, subtitle, recording and sound an `id`, its `time`, its `original` time, which new ones do not have, and `min` and `max` for where it can go. The first cut has no range, because the cutscene opens with its camera. Times are in 1/60 s. An `id` stays the same when things move, but the ranges change with every step. Only identical sounds of one track that move past each other swap their IDs. Read `cutscene_times` again after that, before you move one of them.
  - `{ "move": "<id>", "to": 300 }` moves a cut, or a subtitle or sound with all its events. A recording takes its subtitles and mouth movements along, unless `scope` is `alone`. To move one event of a part, use the `id` from its `events`. The first event has the `id` of the part, so it also needs a `scope` of `event`.
  - `{ "cutTo": 6, "at": 240 }` adds a cut to a camera, which stays until the next cut. New cuts have the IDs `new:1`, `new:2` and so on, and no `original` time. Choose from the `cameras` of `cutscene_times`, apart from those with `canFilm` set to false. One without keys at that time stands still. A new cut at the time and with the camera of one in `removedCuts` is that cut again, with its old ID.
  - `{ "cut": "<id>", "camera": 6 }` gives the shot after a cut another camera, and `{ "remove": "<id>" }` takes the cut away, so that the shot before it goes on. The cut that the cutscene opens with can only change its camera. Cuts with `afterEnd` do not happen unless the cutscene gets longer.
  - `{ "animation": "<id>", "play": 12 }` has a character play another animation in place of one. `characters` in `cutscene_times` lists the animations of each by `track`, and `count` says how many it has, numbered from 0. `{ "animation": "<id>", "run": "repeat", "ticks": 40 }` sets how it plays: `repeat` starts it again until the next one, `once` plays it once and holds the end, `fit` plays it once in the time until the next one, and `still` holds its first pose. `ticks` is the length of one run, for `repeat` and `once`, and without it a run is as long as at normal speed, or until the next animation if that is sooner. A few animations start again instead of holding the end, and refuse `once`. A `run` of `null` is the original one again.
  - `{ "character": 3, "play": 12, "at": 240 }` starts a new animation, which repeats until the next one. New ones have the IDs `animation:1`, `animation:2` and so on. `move` and `remove` take the IDs of animations too, and `{ "restore": "<id>" }` puts one back that `removed` lists, if `canGoBack` is true. Before its first animation, a character goes on with what it did before the cutscene.
  - `{ "length": 2000 }` sets the time of the end. `lost` in the preview lists the events that the cutscene then never reaches.
  - `{ "text": 4, "shape": "shout", "pages": ["{red}HEY", "YOU"] }` changes the text of a subtitle by its index. Leave out `shape` or `pages` to keep them. `pages` needs as many pages as the text has. Add or remove pages with the steps below.
  - `{ "subtitle": "Nobody asked", "at": 300, "until": 420, "shape": "shout" }` adds a subtitle with one page. Without `until` it closes after about two seconds, or sooner if another gets in its way. New ones have the IDs `subtitle:1`, `subtitle:2` and so on.
  - `{ "addPageTo": "<id>", "at": 360, "words": "Really" }` adds a page that starts at a time in the `pageRoom` of the subtitle. `{ "removePageOf": "<id>", "page": 1 }` removes one, counted from 0, and `{ "restorePageOf": "<id>", "page": 1 }` puts back one that `removedPages` lists, by its number in the original. A subtitle with `fixedPages` keeps its pages.
  - `{ "place": "<id>", "at": 300, "to": { "across": 20, "up": 65, "lean": 50 } }` moves the whole bubble so that it points there at that time, in percent from the left and from the bottom. At a `lean` of 50 its box is straight above. Leave out a number to keep it. The time has to be one at which the subtitle shows, and a `to` of `null` puts the bubble back.
  - `{ "sound": 88, "track": 1, "at": 300 }` plays a sound effect from a character, object or camera, by its track. A sound that never ends by itself stops at `until`, or after about two seconds. `{ "speech": 253, "track": 1, "at": 300 }` plays a recording, by its stream number. The IDs are `sound:1`, `loop:1` and `speech:1`.
  - `{ "remove": "<id>" }` also takes away a subtitle, recording or sound, and `{ "restore": "<id>" }` puts back one that `removedParts` lists, if `canGoBack` is true. A recording takes its mouth movement along. New ones that a shorter cutscene no longer reaches are in `lateParts`.
  - `{ "caption": 0, "pages": ["some time later . . ."] }` changes the words of a caption, by the `text` in `captions`. They have no codes, and need as many pages as before.
  - `{ "camera": 6, "point": 0, "to": [120, 300, -40] }` moves a point of a camera's path, counted from 0, to whole numbers. `cameras` lists them by track. The camera turns to go on looking at the same things, unless `aim` is `leave`. One that follows a character or track always does. A `to` of `null` puts the point back. Read `cutscene_tracks` with `times` and the project to see where it looks.
  - `{ "camera": 6, "set": "yaw", "to": -30, "at": 240 }` sets what a camera shows at a time when it is live, in degrees. `set` is `yaw` (higher turns left), `pitch` (higher tilts up), `roll` (higher leans left) or `fieldOfView` (from top to bottom, lower zooms in). One that follows a character or track has only `roll` and `fieldOfView`. `scope` says what else changes:
    - `shot`, the default, changes the rest of that shot by as much. Shots of one camera without another between them count as one, as in its `shots`.
    - `camera` changes all shots of the camera by as much.
    - `moment` gives the camera a key at that time. It moves there from the key before it or the start of the shot, and on to the next key. Without a next key, the rest of the shot changes by as much. The value that it already has there gives it a key that holds it.
  - A `to` of `null` with a `scope` of `moment` removes the key at that time. With `camera` it puts the value back in all shots. If the camera turned with its path, `yaw` and `pitch` go back to that direction, and otherwise to the original.
  - `shots` in `cameras` lists when each camera is live and its values at the start. The preview lists each value that was `changed` at the time when it differs most.
  - Steps that put everything back remove the edit, and so does the `remove` operation with the script as its `target`. There is no way yet to change music or where characters go.
- `project_validate` reports pending IDs, missing layers, preview-only edits and configuration problems. An editor preview can be valid even when a configuration cannot be built.

## Build and verify

Stage a compatible PNG, then call `build_preview` with the current source, project, revision and `configuration` such as `Release`. Check its input list, keys, version and errors. `build_package` adds a destination `file` such as `zz-review.rtz`. Recomp loads packs in file name order and the last one wins, so the prefix keeps the mod above an HD pack. It checks the generated archive before publication. `build_verify` reads an existing file from the input folder and compares the complete build to its revision and configuration. Saving a project and building a package are independent. Texture edits ship as RT64 packs, and edits to event scripts and cutscenes as NRM script mods. Other edits are previews. See the [editor guide](STUDIO.md) for preview support and the optional isolated playtest.

## Attach to a desktop

Open the project in the main window, then choose **Agent access (MCP)…** in **Settings**. The rail shows **Agent on** while access is on. Grant only the required capabilities and copy the private `--connect` argument into the local launcher. Use the same ROM and matching packs. Both the launcher and the desktop must allow a privileged operation. Switching projects, revoking access or quitting ends the grant.

Call `catalog_open`, then `project_open`. Choose one returned window label for `view_selection`, `view_focus` or `view_capture`. Include the project context. For focus and capture supply the exact `id` and `space` from the requested workspace. Models is 0, Textures 1, Audio 2, Scenes 3, Cutscenes 4 and Scripts 5. A scene script with a camera has both 4 and 5. In 4 it shows the cutscene through its camera, and the `time` of `view_focus` is then in 1/60 s. Captures of visible model, scene and cutscene viewports include camera and layer information. `unstagedTextures` lists textures drawn with edits that are not in the project yet. `project_open` lists every texture someone is editing, and `changes_preview` lists those that the change would touch. Studio keeps their edits, tells them about the change and asks before staging replaces your version. If they had already staged the texture, its editor closes with a message. Keep the window visible until drawing finishes. Attached changes use the same recovery file and undo history as manual edits.

## Notifications and failure handling

Subscribe to the MCP resource `conker://studio/session`. An update tells the client to reread the resource. It includes a sequence, project summary, affected IDs, current job and, when connected, the observed desktop state. It is a snapshot. After disconnecting, open the current context again before writing. An old token cannot be replayed against a newer revision.

Tools return JSON in `structuredContent` and a text fallback. On failure check `isError`, then `error.code`, `field`, `message` and any `currentRevision`. Refresh a changed source or project on `SOURCE_MISMATCH` or `STALE`. Retry `BUSY` after the existing operation ends. Resolve `RECOVERY` in the desktop app. Honour `DENIED` and `UNSUPPORTED`. Send a progress token for longer tasks. Cancellation before publication preserves an existing output. A save that has entered atomic publication is allowed to finish.

## Local verification

```sh
npm test
npm run desktop
TEST_ROM=/path/to/game.z64 TEST_PACK=/path/to/pack.rtz node tests/mcp.ts
```

The stdio test uses disposable project files. Omit `TEST_PACK` to skip the two-pack cases. Set `TEST_ROOT` to a private existing scratch directory to retain generated files for comparison. The [original viewer guide](README.md) covers the full model and clip tests.

For the release UI integration test, run `npx playwright install chromium` or set `TEST_CHROMIUM` to an existing Chromium executable. With the same source environment variables run `node tests/desktop.ts`. Set `TEST_CHROMIUM` to select a browser executable. The test loads the built interface and real reader, intercepts requests locally and substitutes in-memory dialogs and destinations. Native multi-window behaviour, OS dialogs and runtime playtests require separate desktop checks.

With the same setup, `node tests/cutscene-desktop.ts` adds, changes and removes subtitles, pages, sounds and captions in the built interface. It undoes, saves and reopens each kind of edit and compares the picture with the original.

`TEST_ROM=/path/to/game.z64 node tests/stored-cutscenes.ts` needs no interface. It makes eight random edits in every stored cutscene, checks that nothing else changes and takes them back by hand, which has to leave no edit. Add a number for other edits, and a share such as `0/3` to split the work. `node tests/stored-cutscenes.ts 2 0/3` does the first third with seed 2.

With the same setup, `node tests/attached-agent.ts` connects the MCP server to the built interface and edits one texture as an agent and as a person. It replaces only the native socket relay, so attaching to the desktop app itself needs a separate check.

Run `node tests/displays.ts` with the same environment and a headless Chromium build supporting virtual screen changes. It drives the seven workspace shortcuts, a keyboard divider, a saved layout and a pinned inspector across removal of a virtual monitor. Its IPC adapter sends the window geometry to the editor’s Rust sizing routine. It never changes the host display settings.

## Maintaining the server

`mcp/server.ts` connects the stdio transport and registers the feature groups in `mcp/tools/`. Each group returns its registered tools so TypeScript can derive `ToolResults` from the handlers. Keep the public tool names and response fields stable.

Use `toolRegistry.ts` for shared permission checks, write serialization, cancellation, notifications and error responses. `projectSession.ts` tracks the project revision, file hash and staged preview for one server instance. Desktop requests use the existing explicit connection.

Run `npm test` to check tool discovery and default permissions without game data. Run `node tests/mcp.ts` with the local test inputs for the native integration checks.
