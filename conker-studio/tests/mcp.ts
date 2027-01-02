import type { ToolResults } from "../mcp/server.ts";
import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { validateBytes } from "gltf-validator";
import { unzipSync } from "fflate";
import { pixels, flip } from "../src/studio/pack/pack.ts";
import type { TextureEdit } from "../src/studio/types.ts";

const rom = process.env.TEST_ROM,
  pack = process.env.TEST_PACK;
assert(rom, "Set TEST_ROM to a US image");
const dir = await fs.mkdtemp(
  path.join(process.env.TEST_ROOT || os.tmpdir(), "studio-"),
);
const file = (name: string) => path.join(dir, name),
  projectPath = file("Editor.cstudio");
const launch = async (args: string[] = []) => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      "mcp/server.ts",
      "--rom",
      rom,
      "--project",
      projectPath,
      "--input",
      dir,
      "--output",
      dir,
      ...args,
    ],
  });
  const client = new Client({ name: "studio-test", version: "1.0.0" });
  await client.connect(transport);
  const list = await client.listTools();
  assert(list.tools.length >= 16);
  type Failure = { error: { code: string; currentRevision?: number } };
  type Args = Record<string, unknown>;
  function call<N extends keyof ToolResults>(
    name: N,
    args?: Args,
  ): Promise<ToolResults[N]>;
  function call(
    name: keyof ToolResults,
    args: Args,
    error: string,
  ): Promise<Failure>;
  async function call(
    name: keyof ToolResults,
    args: Args = {},
    error: string | null = null,
  ): Promise<unknown> {
    const response = await client.callTool({ name, arguments: args });
    const value = response.structuredContent;
    if (error)
      assert.equal(
        (value as Failure)?.error?.code,
        error,
        JSON.stringify(response.content).slice(0, 450),
      );
    else
      assert(
        !response.isError,
        name + " " + JSON.stringify(response.content).slice(0, 450),
      );
    return value;
  }
  return { client, call };
};
const uri = "conker://studio/session";
const snapshot = async (client: Client) => {
  const content = (await client.readResource({ uri })).contents[0];
  assert("text" in content);
  const text = content.text;
  return JSON.parse(text);
};
const first = await launch(["--export", "--pack", file("absent.rtz")]);
let source: string, id: string, refs;
try {
  const { call } = first;
  const info = await call("catalog_open");
  source = info.source;
  assert(info.warnings.length && info.models === 1485);
  const found = await call("asset_search", {
    source,
    kind: "texture",
    query: "1693",
  });
  id = found.results.find((result) => result.label === "Texture 1693")!.id;
  refs = await call("asset_references", { source, id, direction: "incoming" });
  assert.deepEqual(
    refs.edges.map((edge) => edge.from),
    ["model:01-0112-00", "model:09-0113-00"],
  );
  await call("project_create", { source, name: "Read only" }, "DENIED");
  await call(
    "changes_preview",
    {
      source,
      project: "readonly",
      revision: 0,
      changes: [
        {
          op: "replace",
          target: id,
          file: "nothing.png",
          orientation: "preview",
        },
      ],
    },
    "DENIED",
  );
  await call(
    "texture_export",
    {
      source,
      id,
      layer: "Original",
      orientation: "preview",
      file: "../outside.png",
    },
    "DENIED",
  );
  await call("asset_inspect", { source: "wrong", id }, "SOURCE_MISMATCH");
  console.log(
    "Read-only access, source binding and missing pack fallback passed",
  );
} finally {
  await first.client.close();
}
const second = await launch([
  "--write",
  "--export",
  "--build",
  ...(pack ? ["--pack", pack] : []),
]);
try {
  const { call, client } = second;
  const list = await client.listResources();
  assert(list.resources.some((resource) => resource.uri === uri));
  let events = 0;
  client.setNotificationHandler(
    ResourceUpdatedNotificationSchema,
    (notification) => {
      if (notification.params.uri === uri) events++;
    },
  );
  await client.subscribeResource({ uri });
  assert.equal((await call("catalog_open")).source, source);
  assert.deepEqual(
    await call("asset_references", { source, id, direction: "incoming" }),
    refs,
  );
  const fetch = async (kind: string, query = "") =>
    (await call("asset_search", { source, kind, query, limit: 100 })).results;
  const pages = new Set();
  for (let i = 0; i < 1485; i += 100) {
    const rows = await call("asset_search", {
      source,
      kind: "model",
      offset: i,
      limit: 100,
    });
    assert(rows.coverage);
    rows.results.forEach((result) => pages.add(result.id));
  }
  assert.equal(pages.size, 1485);
  const model = "model:01-0000-00";
  const routes = [];
  for (const [logical, sound, time] of [
    [312, 1598, 5],
    [313, 1599, 30],
    [73, null, null],
  ]) {
    const row = (
      await fetch(
        "route",
        "route:01-0000-00 anim_" + String(logical).padStart(4, "0"),
      )
    ).find((result) => result.id.endsWith(String(logical)));
    assert(row);
    routes.push(row.id);
    const action = await call("asset_inspect", { source, id: row.id });
    if (sound) {
      assert(
        action.record.events.some(
          (event) => event.time === time && event.target === "sound:" + sound,
        ),
      );
      const callers = await call("asset_references", {
        source,
        id: "sound:" + sound,
        direction: "incoming",
      });
      assert(
        callers.edges.some(
          (edge) => edge.from === row.id && edge.time === time,
        ),
      );
    }
  }
  const eventPage = await call("event_commands", {
    source,
    id: routes[0],
    limit: 1,
  });
  assert(
    eventPage.more &&
      eventPage.next === 1 &&
      eventPage.results[0].target === "sound:1598",
  );
  const nextEvent = await call("event_commands", {
    source,
    id: routes[0],
    offset: eventPage.next,
    limit: 1,
  });
  assert.equal(nextEvent.results[0].attachments?.[0].entry, 17);
  const callerPage = await call("reference_walk", {
    source,
    id: "sound:1598",
    direction: "incoming",
    depth: 2,
    limit: 1,
  });
  assert(callerPage.more && callerPage.results[0].evidence === "decoded");
  const programs = await call("event_commands", {
    source,
    id: "program:144",
    limit: 100,
  });
  assert.equal(programs.total, 709);
  assert(
    programs.results.some((operation) => operation.branches?.length === 2),
  );
  const pair = ":bank02_entry_0000_pair_0102_anim_0124";
  for (const [name, table, arg] of [
    ["01-0000-00", 0, 503316530],
    ["01-0128-00", 128, 16777266],
  ]) {
    const { record } = await call("asset_inspect", {
      source,
      id: "route:" + name + pair,
    });
    assert.equal(record.table, table);
    assert.equal(record.pair, 102);
    assert.equal(record.events[2].time, 5);
    assert.equal(record.events[2].arg, arg);
  }
  // One entry has a number in its header that the others lack, and the other
  // names nodes that it does not hold.
  const nodes = async (scene: number) =>
    call("scene_records", { source, scene, kind: "node", limit: 1 });
  assert.equal((await nodes(26)).total, 141);
  const nest = await nodes(38);
  assert.equal(nest.total, 19);
  assert.deepEqual(nest.results[0].node!.neighbors, [253, 253, 253, 253, 253]);
  assert.equal((await nodes(0)).total, 0);
  const { record: point } = await call("asset_inspect", {
    source,
    id: "node:38:0",
  });
  assert.deepEqual(point.node, nest.results[0].node);
  const [end] = (
    await call("scene_records", {
      source,
      scene: 26,
      kind: "node",
      offset: 140,
    })
  ).results;
  const neighbors = async (id: string) =>
    (
      await call("asset_references", { source, id, direction: "outgoing" })
    ).edges.filter((edge) => edge.role === "Neighbor");
  // Each node lists its own neighbors, whatever their numbers.
  assert.deepEqual(
    (await neighbors(end.id)).map((edge) => edge.to),
    end
      .node!.neighbors.filter((index) => index !== 255)
      .map((index) => "node:26:" + index),
  );
  assert(
    (await neighbors("node:38:0")).every((e) => e.evidence === "unresolved"),
  );
  const race = await call("asset_search", { source, query: "race", limit: 1 });
  assert.notEqual(race.results[0].kind, "node");
  const cutscene = await call("cutscene_tracks", {
    source,
    id: "script:33:1",
    times: [0, 1605],
  });
  assert.equal(cutscene.length, 1700);
  assert.equal(cutscene.cameras!.length, 2);
  assert(
    cutscene.cameras!.every(({ camera }) => camera?.position.length === 3),
  );
  const cameraless = await call("cutscene_tracks", {
    source,
    id: "script:4:0",
    times: [0],
  });
  assert.deepEqual(cameraless.cameras, [{ time: 0, camera: null }]);
  assert("shots" in cameraless && !cameraless.shots.length);
  assert("shots" in cutscene && cutscene.shots.length === 6);
  const linked = async (direction: "incoming" | "outgoing") =>
    (
      await call("asset_references", {
        source,
        id: "script:2:3",
        direction,
        limit: 100,
      })
    ).edges.map((edge) => (direction === "incoming" ? edge.from : edge.to));
  assert((await linked("incoming")).includes("program:88"));
  const used = await linked("outgoing");
  for (const id of ["character:2:13", "stream:253", "sequence:87", "bank:0:87"])
    assert(used.includes(id), `No link to ${id}`);
  const { heard } = await call("cutscene_tracks", {
    source,
    id: "script:6:8",
    times: [1252, 1300, 1919, 1925],
  });
  // Speech starts a moment after its event.
  assert.deepEqual(
    heard!.map(({ speech }) => speech?.stream),
    [undefined, "stream:3", undefined, "stream:6"],
  );
  assert.deepEqual(
    heard!.map(({ subtitles }) => subtitles.map(({ text }) => text)),
    [[], ["EAT LEAD, MUTHER BUZZER!"], [], []],
  );
  // Music makes room for speech, and one song starts the voice that sings it.
  const quieter = heard!.map(({ music }) => music[0]);
  assert(quieter.every(({ sequence }) => sequence === "sequence:1"));
  assert(quieter[1].level < quieter[0].level);
  // Scene 54 also starts one with every channel off.
  const quiet = await call("cutscene_tracks", {
    source,
    id: "script:54:1",
    times: [100],
  });
  assert.deepEqual(
    quiet.heard![0].music.map(({ sequence }) => sequence),
    ["sequence:85"],
  );
  const song = await call("cutscene_tracks", {
    source,
    id: "script:53:0",
    times: [0, 1900],
  });
  assert.deepEqual(
    song.heard!.map(({ music, speech }) => [
      ...music.map(({ sequence }) => sequence),
      speech?.stream,
    ]),
    [
      ["sequence:75", undefined],
      ["sequence:75", "sequence:66", "stream:239"],
    ],
  );
  const track = await call("cutscene_tracks", {
    source,
    id: "script:33:1",
    track: 0,
    limit: 1,
  });
  assert("points" in track && track.kind === "camera" && track.more);
  // Conker rides the pitchfork of actor 10 here.
  const rider = await call("cutscene_tracks", {
    source,
    id: "script:1:8",
    track: 1,
    times: [100],
  });
  assert("placements" in rider && rider.kind === "actor");
  const riding = rider.placements![0].placement!;
  assert("animation" in riding && riding.animation === 90);
  assert.deepEqual(riding.heldBy, { id: 10, joint: 0 });
  // Conker speaks here, and the records in the stream shape his mouth.
  const speaker = await call("cutscene_tracks", {
    source,
    id: "script:6:2",
    track: 1,
    times: [559, 745],
  });
  assert("placements" in speaker && speaker.subject === 1);
  const mouths = speaker.placements!.map(({ placement }) => {
    assert(placement && "face" in placement && placement.face);
    return placement.face.mouth;
  });
  assert.deepEqual(mouths[0], { from: 0, to: 4, amount: 1 });
  assert.deepEqual([mouths[1].from, mouths[1].to], [0, 3]);
  assert(mouths[1].amount > 0.4 && mouths[1].amount < 0.5);
  const moved = await call("cutscene_tracks", {
    source,
    id: "script:33:1",
    track: 9,
    times: [600],
  });
  assert("placements" in moved && moved.moves === "scenery:33:2");
  assert.deepEqual(moved.placements![0].placement, {
    shown: true,
    position: [-4, -55, -2],
    rotation: [20, 56, -86],
    scale: [1, 1, 1],
  });
  // Two tracks move this object, and the game applies the last one.
  const doubled = await call("cutscene_tracks", {
    source,
    id: "script:10:5",
    track: 15,
    times: [0],
  });
  assert("placements" in doubled);
  const last = doubled.placements![0].placement!;
  assert.deepEqual(last.position, [-629, -160, 628]);
  const bodiless = await call("cutscene_tracks", {
    source,
    id: "script:20:1",
    track: 2,
    times: [100],
  });
  assert("placements" in bodiless);
  assert.equal(bodiless.placements![0].placement!.shown, false);
  await assert.rejects(
    call("cutscene_tracks", { source, id: "script:33:1", times: [1701] }),
    /ends at 1700/,
  );
  await assert.rejects(
    call("cutscene_tracks", { source, id: "script:33:1", track: 999 }),
    /one of the script's tracks/,
  );
  await assert.rejects(
    call("cutscene_tracks", { source, id: "scene:33" }),
    /Choose a scene script/,
  );
  const trigger = (
    await call("scene_records", { source, scene: 1, kind: "trigger" })
  ).results[0];
  assert.deepEqual(trigger.dimensions, [1494, 878, 652]);
  assert.deepEqual(
    trigger.bounds!.min.map((coordinate) => Math.round(coordinate * 100)),
    [-91975, 99700, -158961],
  );
  const sphere = (
    await call("scene_records", { source, scene: 1, kind: "sphere" })
  ).results[0];
  assert.equal(sphere.radius, 300);
  assert.deepEqual(sphere.bounds!.min, [874, 867, -1278]);
  assert.deepEqual(sphere.bounds!.max, [1474, 1467, -678]);
  const level = await call("scene_records", {
    source,
    scene: 1,
    kind: "placement",
  });
  assert(level.total);
  const [firstNode, secondNode] = level.results;
  assert.notEqual(firstNode.id, secondNode.id);
  assert.equal(firstNode.model, secondNode.model);
  assert.deepEqual(firstNode.position, [1174, 1167, -978]);
  assert.deepEqual(secondNode.position, [611, 78, 112]);
  for (const x of [firstNode, secondNode])
    assert.deepEqual(
      (await call("asset_inspect", { source, id: x.id })).record.position,
      x.position,
    );
  // Bank 0E holds 962 characters. The loader leaves out all but 101.
  const cast = [];
  for (let scene = 0; scene < 69; scene++)
    cast.push(
      ...(
        await call("scene_records", {
          source,
          scene,
          kind: "character",
          limit: 100,
        })
      ).results,
    );
  assert.equal(cast.length, 962);
  assert.equal(cast.filter(({ spawn }) => !spawn!.inactive).length, 101);
  assert.equal(cast.filter((row) => !row.model).length, 25);
  // Twelve others have a model whose table lists no animations.
  assert.equal(cast.filter((row) => row.startPair !== undefined).length, 925);
  assert.equal(cast.filter((row) => row.path).length, 921);
  const [haystack] = cast.filter(({ scene }) => scene === 1);
  assert.equal(haystack.id, "character:1:5");
  assert.equal(haystack.model, "01-0013-00");
  assert.deepEqual(haystack.position, [315, 0, -1509]);
  assert.equal(haystack.spawn!.id, 6);
  assert.deepEqual(haystack.path!.points[1], [-1114, 0, -1425, 80]);
  assert.deepEqual(haystack.editable, []);
  // The armed hive keeps its rockets folded until a later animation. The beetle's
  // behavior first tests a number that is 0 when it starts.
  for (const [id, animation, pair] of [
    ["character:6:11", 5, 5],
    ["character:6:24", 3, 2],
    // One test in its behavior always passes in a multiplayer scene.
    ["character:36:19", 0, 1],
  ])
    assert.deepEqual(
      cast
        .filter((row) => row.id === id)
        .map((row) => [row.startAnimation, row.startPair]),
      [[animation, pair]],
    );
  // The offset sits behind a pointer, and one of them is negative.
  for (const [model, offset] of [
    ["01-0000-00", 43],
    ["01-0095-00", -7],
  ])
    assert.equal(
      (
        await call("asset_inspect", {
          source,
          id: cast.find((row) => row.model === model)!.id,
        })
      ).record.modelOffsetY,
      offset,
    );
  const position = level.results[0].position;
  const exact = await call("scene_records", {
    source,
    scene: 1,
    min: position,
    max: position,
  });
  assert(exact.results.some((result) => result.id === level.results[0].id));
  const pose = await call("model_pose", {
    source,
    id: model,
    route: routes[0],
    frame: 5,
  });
  assert(
    pose.joints.length > 10 && pose.skinMatrices.length === pose.joints.length,
  );
  await fs.writeFile(file("pose.json"), JSON.stringify(pose));
  const glb = await call("model_export", {
    source,
    id: model,
    routes,
    layer: "Original",
    file: "three.glb",
  });
  const validation = await validateBytes(await fs.readFile(file(glb.file)));
  assert.equal(validation.issues.numErrors, 0);
  const compared = await call("model_compare", {
    source,
    id: model,
    file: "three.glb",
  });
  assert.equal(compared.changed, 0);
  const sound = await call("audio_export", {
    source,
    id: "sound:1598",
    start: 15,
    end: 2015,
    file: "test.wav",
  });
  assert.equal(sound.frames, 2000);
  assert.equal(sound.bytes, 4044);
  const speech = await call("audio_export", {
    source,
    id: "stream:9",
    file: "stream-9.wav",
  });
  assert(speech.cues > 0 && speech.channels > 0);
  const via = await call("asset_references", {
    source,
    id: "stream:2",
    direction: "incoming",
  });
  assert(
    via.edges.some(
      (edge) =>
        edge.from === "program:10" &&
        edge.via === "script:6:7" &&
        edge.evidence === "inferred",
    ),
  );
  const triggered = await call("asset_references", {
    source,
    id: "sequence:66",
    direction: "outgoing",
  });
  assert.equal(triggered.total, 5);
  const main = await call("audio_export", {
    source,
    id: "sequence:1",
    file: "theme.wav",
    end: 44100,
  });
  assert.equal(main.channels, 2);
  assert.equal(main.frames, 44100);
  const stems = [];
  for (const mix of [undefined, "Vocals", "Instrumental"]) {
    const name = (mix || "song") + ".wav";
    const song = await call("audio_export", {
      source,
      id: "sequence:66",
      mix,
      file: name,
      start: 31 * 22050,
      end: 33 * 22050,
    });
    assert.equal(song.mix, mix || "Full mix");
    assert.equal(song.vocalCues?.length, 8);
    if (mix === "Instrumental") assert.deepEqual(song.subtitles, []);
    else {
      assert.equal(song.subtitleEvidence, "estimated");
      assert.equal(
        song.subtitles.filter(
          (line) =>
            line.script?.startsWith("script:53:") &&
            line.script !== "script:53:6",
        ).length,
        27,
      );
      assert.equal(song.subtitles.filter((line) => line.descriptive).length, 2);
      assert.equal(
        song.subtitles.filter((line) => line.script === "script:53:6").length,
        11,
      );
      const active = song.subtitles.filter((line) => line.trimmed);
      assert.equal(active.length, 1);
      assert.equal(active[0].script, "script:53:0");
      assert.deepEqual(active[0].trimmed, [0, 2 * 22050]);
      assert(
        song.subtitles.every(
          (line, i, all) =>
            line.start < line.end && (!i || line.start >= all[i - 1].end),
        ),
      );
    }
    const pcm = await fs.readFile(file(name));
    assert(pcm.subarray(44).some((byte) => byte));
    stems.push(pcm);
  }
  for (let i = 44; i < stems[0].length; i += 2)
    assert(
      Math.abs(
        stems[0].readInt16LE(i) -
          stems[1].readInt16LE(i) -
          stems[2].readInt16LE(i),
      ) <= 1,
    );
  const dialogue = await call("asset_inspect", { source, id: "stream:19" });
  assert.equal(dialogue.record.playbacks![0].lines[0].start, 0);
  const links = await call("asset_references", {
    source,
    id: "stream:19",
    direction: "incoming",
  });
  for (const from of ["script:1:3", "scene:1"])
    assert(links.edges.some((edge) => edge.from === from));
  await call(
    "audio_export",
    { source, id: "sequence:0", file: "fail.wav" },
    "UNSUPPORTED",
  );
  await call("texture_export", {
    source,
    id,
    layer: "Original",
    orientation: "preview",
    file: "sample.png",
  });
  const project = (await call("project_create", { source, name: "Testing" }))
    .project;
  assert(project);
  const ctx = { source, project: project.id, revision: 0 };
  const textureEdit = {
    op: "replace",
    target: id,
    file: "sample.png",
    orientation: "preview",
  };
  const scene = {
    op: "transform",
    target: "trigger:1:0",
    fields: { dimensions: [170, 270, 370] },
  };
  const move = {
    op: "transform",
    target: "placement:1:0",
    fields: { position: [80, 120, 130] },
  };
  const preview = (...changes: object[]) =>
    call("changes_preview", { ...ctx, changes });
  const finish = (token: string, action: string) =>
    call("changes_finish", { ...ctx, token, action });
  await fs.writeFile(
    file("timing.vtt"),
    "WEBVTT\n\n00:00.000 --> 00:00.200\nStart\n\n00:01.000 --> 00:02.000\nMiddle",
  );
  const wav = {
    op: "audio",
    target: "stream:9",
    subtitles: "timing.vtt",
    file: "stream-9.wav",
    trim: [128, speech.frames - 128],
    loop: [400, 2400],
  };
  const soundEdit = { op: "audio", target: "sound:1598", trim: [1, 2000] };
  await call(
    "changes_preview",
    { ...ctx, changes: [soundEdit, { ...wav, loop: [0, 20] }] },
    "OUT_OF_RANGE",
  );
  const wavTx = await preview(wav, soundEdit);
  assert(!Object.hasOwn(wavTx.changes[0].value!, "wav"));
  await finish(wavTx.token, "rollback");
  const firstTx = await preview(textureEdit);
  await finish(firstTx.token, "rollback");
  await call(
    "changes_preview",
    {
      ...ctx,
      changes: [move, { ...scene, fields: { dimensions: [0, 1, 2] } }],
    },
    "OUT_OF_RANGE",
  );
  await call(
    "changes_preview",
    { ...ctx, changes: [textureEdit, textureEdit] },
    "CONFLICT",
  );
  const adjusted = await preview({
    op: "adjust",
    target: id,
    layer: "Original",
    scale: 2,
    hue: 45,
    alphaThreshold: 128,
  });
  assert.partialDeepStrictEqual(adjusted.changes[0].value, {
    orientation: "preview",
  });
  await finish(adjusted.token, "rollback");
  // One replacement can cover every key, and one color can be swapped.
  const { record: keyed } = await call("asset_inspect", { source, id });
  const everyKey = await preview({
    op: "adjust",
    target: id,
    layer: "Original",
    allKeys: true,
    replaceColor: { from: [0, 0, 0], to: [16, 32, 48], tolerance: 8 },
  });
  const { hash, otherHashes = [] } = everyKey.changes[0].value as TextureEdit;
  assert.deepEqual([hash, ...otherHashes].toSorted(), keyed.hashes!.toSorted());
  await finish(everyKey.token, "rollback");
  await call(
    "changes_preview",
    {
      ...ctx,
      changes: [
        { op: "adjust", target: id, layer: "Original", allKeys: true, hash },
      ],
    },
    "INVALID_INPUT",
  );
  await call(
    "changes_preview",
    {
      ...ctx,
      changes: [
        {
          op: "adjust",
          target: id,
          layer: "Original",
          region: { x: 9999, y: 0, width: 1, height: 1 },
        },
      ],
    },
    "OUT_OF_RANGE",
  );
  const transaction = await preview(textureEdit, scene, move);
  const accepted = await finish(transaction.token, "commit");
  assert.equal(accepted.project!.edits.length, 3);
  await call("project_save", ctx, "STALE");
  ctx.revision++;
  const projectValidation = await call("project_validate", ctx);
  assert.equal(projectValidation.validated, 3);
  assert.deepEqual(projectValidation.previewOnly.sort(), [
    "placement:1:0",
    "trigger:1:0",
  ]);
  assert(
    projectValidation.pending.includes("config:Release") &&
      projectValidation.pending.includes(id),
  );
  assert.deepEqual(
    projectValidation.configurations.find(
      (configuration) => configuration.configuration === "Release",
    )?.errors,
    [],
  );
  assert.deepEqual((await call("project_save", ctx)).project?.pending, []);
  await call("project_history", { ...ctx, direction: "undo" });
  ctx.revision++;
  await call("project_save", ctx);
  assert.equal(
    Object.keys(JSON.parse(await fs.readFile(projectPath, "utf8")).edits)
      .length,
    0,
  );
  await call("project_history", { ...ctx, direction: "redo" });
  ctx.revision++;
  await call("project_save", ctx);
  const observed = await snapshot(client);
  assert(events > 0 && observed.project.revision === ctx.revision);
  await client.unsubscribeResource({ uri });
  const config = { ...ctx, configuration: "Release" };
  const proposed = (await call("build_preview", config)).preview;
  assert.deepEqual(proposed.errors, []);
  const build = await call("build_package", { ...config, file: "test.rtz" });
  const checked = await call("build_verify", { ...config, file: "test.rtz" });
  assert.equal(checked.sha256, build.sha256);
  assert.deepEqual(checked.manifest, build.manifest);
  const changed = await fs.readFile(file("test.rtz"));
  changed[100] ^= 1;
  await fs.writeFile(file("changed.rtz"), changed);
  await call(
    "build_verify",
    { ...config, file: "changed.rtz" },
    "ARTIFACT_MISMATCH",
  );
  const archive = unzipSync(await fs.readFile(file("test.rtz")));
  assert.deepEqual(Object.keys(archive).sort(), proposed.entries.sort());
  const image = archive[build.manifest.files[0].path];
  assert.deepEqual(
    pixels(flip(image)).data,
    pixels(await fs.readFile(file("sample.png"))).data,
  );
  await call("build_package", { ...config, file: "test.rtz" }, "EXISTS");
  const again = await call("project_open", { source });
  assert.equal(again.project!.revision, 3);
  assert.deepEqual(
    (await call("asset_inspect", { source, id: scene.target })).override,
    scene.fields,
  );
  const batch: {
    op: string;
    target: string;
    hash: string;
    file: string;
    orientation: string;
  }[] = [];
  const keys = new Set([build.manifest.files[0].hash]);
  for (const { id: target } of await fetch("texture")) {
    const { record } = await call("asset_inspect", { source, id: target });
    const hash = record.hd || record.hashes?.[0];
    if (!hash || keys.has(hash)) continue;
    keys.add(hash);
    const file = "entry-" + batch.length + ".png";
    await call("texture_export", {
      source,
      id: target,
      layer: "Original",
      orientation: "preview",
      file,
    });
    batch.push({ op: "replace", target, hash, file, orientation: "preview" });
    if (batch.length === 12) break;
  }
  assert.equal(batch.length, 12);
  const more = await preview(...batch, {
    op: "profile",
    target: "config:Small",
    inputs: [batch[0].target],
    version: "2.1.0",
  });
  await finish(more.token, "commit");
  ctx.revision++;
  const minor = { ...ctx, configuration: "Small" };
  const smallBuild = await call("build_package", {
    ...minor,
    file: "small.rtz",
  });
  assert.equal(smallBuild.manifest.version, "2.1.0");
  assert.deepEqual(
    smallBuild.manifest.files.map((file) => file.id),
    [batch[0].target],
  );
  const release = { ...ctx, configuration: "Release" };
  const expanded = (await call("build_preview", release)).preview;
  assert.equal(expanded.files.length, 13);
  await call(
    "build_verify",
    { ...release, file: "test.rtz" },
    "ARTIFACT_MISMATCH",
  );
  const before = await fs.readFile(file("test.rtz"));
  const abort = new AbortController();
  const cancel = client.callTool(
    {
      name: "build_package",
      arguments: { ...release, file: "test.rtz", overwrite: true },
    },
    undefined,
    {
      signal: abort.signal,
      onprogress: (event) => {
        if (event.progress > 0) abort.abort();
      },
    },
  );
  await assert.rejects(cancel);
  assert(abort.signal.aborted);
  for (let i = 0; i < 100 && (await snapshot(client)).task; i++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal((await snapshot(client)).task, null);
  assert.deepEqual(before, await fs.readFile(file("test.rtz")));
  console.log(
    "MCP package verification, two configurations and in-progress cancellation preserved the prior RTZ",
  );
  // A script edit names a stored operand and builds a separate mod.
  const drunk = { op: "script", target: "program:0" };
  await call(
    "changes_preview",
    {
      ...ctx,
      changes: [{ ...drunk, values: [{ offset: 63, operand: 0, value: 0 }] }],
    },
    "INVALID_INPUT",
  );
  const scriptEdit = await preview({
    ...drunk,
    values: [{ offset: 62, operand: 0, value: 0 }],
  });
  await finish(scriptEdit.token, "commit");
  ctx.revision++;
  const pushed = await call("event_commands", {
    source,
    id: drunk.target,
    limit: 20,
  });
  assert.deepEqual(
    pushed.results.find((command) => command.offset === 62)?.args,
    [{ mode: "literal", value: 0 }],
  );
  const scripts = { ...ctx, configuration: "Scripts" };
  const mod = await call("build_package", { ...scripts, file: "mod.nrm" });
  assert.deepEqual(
    mod.manifest.files.map((file) => file.id),
    [drunk.target],
  );
  await call("build_verify", { ...scripts, file: "mod.nrm" });
  await call("project_history", { ...ctx, direction: "undo" });
  ctx.revision++;
  await call("project_history", { ...ctx, direction: "undo" });
  ctx.revision++;
  // Cutscene steps name what moves by an ID that stays the same.
  const script = { ...ctx, id: "script:2:3", limit: 100 };
  const inRom = await call("cutscene_times", script);
  assert.equal(inRom.length, inRom.originalLength);
  assert(!inRom.more && !inRom.lost.length);
  const speaking = inRom.results.find(
      (part) => "takesAlong" in part && part.takesAlong?.length,
    )!,
    shown = inRom.results.find((part) => "text" in part)!;
  assert("takesAlong" in speaking && "text" in shown);
  const shouted = shown.text.pages.map((_, i) => `{red}HI ${i}`);
  // The first cut only has a camera, because the cutscene opens with it.
  const [opening, cut, third] = inRom.cuts;
  assert(!("max" in opening) && cut.max !== undefined);
  const cutTo = cut.time < cut.max ? cut.time + 1 : cut.time - 1,
    spokenTo =
      speaking.time < speaking.max ? speaking.time + 1 : speaking.time - 1;
  const stepsOf = (...steps: object[]) => ({
    op: "cutscene",
    target: script.id,
    steps,
  });
  const {
    track: onAir,
    shots: [{ from }],
  } = inRom.cameras.find(({ shots }) => shots.length)!;
  for (const [steps, code] of [
    [[{ move: cut.id, to: cut.max + 1 }], "OUT_OF_RANGE"],
    [[{ move: "0:9999", to: 1 }], "NOT_FOUND"],
    [[{ move: opening.id, to: 9 }], "NOT_FOUND"],
    [[{ remove: opening.id }], "INVALID_INPUT"],
    [[{ remove: "0:9999" }], "NOT_FOUND"],
    [[{ cut: cut.id, camera: 1 }], "NOT_FOUND"],
    [[{ cutTo: cut.camera, at: cut.time }], "OUT_OF_RANGE"],
    [[{ cutTo: cut.camera, at: inRom.length }], "OUT_OF_RANGE"],
    [[{ cutTo: 1, at: cut.time + 5 }], "NOT_FOUND"],
    [[{ length: 40000 }], "OUT_OF_RANGE"],
    [[{ text: shown.text.index, pages: ["{pink}"] }], "INVALID_INPUT"],
    [[{ text: 9999, pages: ["No"] }], "NOT_FOUND"],
    [
      [{ text: shown.text.index, pages: ["Nine", ..."pages"] }],
      "INVALID_INPUT",
    ],
    [[{ camera: 1, point: 0, to: [0, 0, 0] }], "NOT_FOUND"],
    [[{ camera: 0, point: 99, to: [0, 0, 0] }], "NOT_FOUND"],
    [[{ camera: 1, set: "roll", to: 5, at: 0 }], "NOT_FOUND"],
    [
      [{ camera: onAir, set: "fieldOfView", to: 200, at: from }],
      "OUT_OF_RANGE",
    ],
    [[{ camera: onAir, set: "roll", to: 5, at: 32000 }], "OUT_OF_RANGE"],
    [[{ camera: onAir, set: "roll", to: null, at: from }], "INVALID_INPUT"],
  ] as const)
    await call(
      "changes_preview",
      { ...ctx, changes: [stepsOf(...steps)] },
      code,
    );
  const staged = await preview(
    stepsOf(
      { length: inRom.length + 60 },
      { move: cut.id, to: cutTo },
      { move: speaking.id, to: spokenTo },
      { text: shown.text.index, shape: "shout", pages: shouted },
    ),
  );
  const said = staged.changes[0].value as { length: number; cuts: object[] };
  assert.equal(said.length, inRom.length + 60);
  assert.equal(said.cuts.length, 1);
  await finish(staged.token, "commit");
  ctx.revision++;
  const now = await call("cutscene_times", { ...script, ...ctx }),
    partOf = (id: string) => now.results.find((part) => part.id === id)!;
  assert.equal(now.cuts.find(({ id }) => id === cut.id)?.time, cutTo);
  const by = spokenTo - speaking.time;
  for (const id of [speaking.id, ...speaking.takesAlong!]) {
    const part = partOf(id);
    assert.equal(part.time - part.original!, by, id);
  }
  assert.partialDeepStrictEqual(partOf(shown.id), {
    text: { shape: "shout", pages: shouted },
  });
  const tracks = { source, id: script.id, times: [0] };
  assert.equal((await call("cutscene_tracks", tracks)).length, inRom.length);
  assert.equal(
    (await call("cutscene_tracks", { ...tracks, ...ctx })).length,
    now.length,
  );
  // A camera turns to what it looked at, unless it should not.
  const [filming] = inRom.cameras,
    [x, y, z] = filming.points[0],
    { track: camera } = filming,
    movedBy = async (aim: "keep" | "leave") => {
      const { token, changes } = await preview(
        stepsOf({ camera, point: 0, to: [x + 100, y, z], aim }),
      );
      await finish(token, "rollback");
      return changes[0].value as { cameras: object[] };
    };
  assert.equal(filming.original, undefined);
  for (const aim of ["keep", "leave"] as const) {
    const [moved, ...others] = (await movedBy(aim)).cameras;
    assert.equal(others.length, 0);
    assert.partialDeepStrictEqual(moved, {
      track: camera,
      points: [[x + 100, y, z], ...filming.points.slice(1)],
      original: filming.points,
    });
    // What came with the path is no change of its own.
    assert.deepEqual(
      (moved as { changed?: object[] }).changed,
      aim === "keep" ? [] : undefined,
    );
  }
  // A zoom shows where the camera is live, and the way back leaves nothing.
  const zoomed = { camera: onAir, set: "fieldOfView", at: from },
    { fieldOfView } = inRom.cameras.find(({ track }) => track === onAir)!
      .shots[0],
    closer = await preview(stepsOf({ ...zoomed, to: fieldOfView! - 10 }));
  await finish(closer.token, "rollback");
  const [{ changed: zoomedValues }] = (
    closer.changes[0].value as {
      cameras: { changed: { name: string; before: number; after: number }[] }[];
    }
  ).cameras;
  assert.equal(zoomedValues.length, 1);
  assert.equal(zoomedValues[0].name, "fieldOfView");
  assert(Math.abs(zoomedValues[0].before - zoomedValues[0].after - 10) < 0.01);
  // A key comes and goes, at the start of a shot and later.
  for (const at of [from, from + 7]) {
    const key = { camera: onAir, set: "roll", at, scope: "moment" };
    await call(
      "changes_preview",
      { ...ctx, changes: [stepsOf({ ...key, to: null })] },
      "NOT_FOUND",
    );
    const added = await preview(stepsOf({ ...key, to: 25 }));
    await finish(added.token, "rollback");
    assert.partialDeepStrictEqual(added.changes[0].value, {
      cameras: [{ changed: [{ name: "roll", before: 0 }] }],
    });
    const gone = await preview(
      stepsOf({ ...key, to: 25 }, { ...key, to: null }),
    );
    await finish(gone.token, "rollback");
    assert.deepEqual((gone.changes[0].value as { cameras: [] }).cameras, []);
  }
  // Cuts come, go and change their camera. A new one can be named at once.
  const recut = [
      { cutTo: opening.camera, at: cut.time + 9 },
      { cut: "new:1", camera: third.camera },
      { cut: opening.id, camera: cut.camera },
      { remove: third.id },
    ],
    recutPreview = await preview(stepsOf(...recut));
  assert.partialDeepStrictEqual(recutPreview.changes[0].value, {
    cuts: [
      {
        id: opening.id,
        camera: cut.camera,
        originalCamera: opening.camera,
      },
      {},
      {
        id: "new:1",
        camera: third.camera,
        time: cut.time + 9,
        original: null,
      },
    ],
    removedCuts: [{ camera: third.camera, time: third.time }],
  });
  await finish(recutPreview.token, "rollback");
  const recutBack = await preview(
    stepsOf(
      ...recut,
      { remove: "new:1" },
      { cut: opening.id, camera: opening.camera },
      { cutTo: third.camera, at: third.time },
    ),
  );
  assert.partialDeepStrictEqual(recutBack.changes[0].value, {
    removedCuts: [],
  });
  assert.equal((recutBack.changes[0].value as { cuts: [] }).cuts.length, 1);
  await finish(recutBack.token, "rollback");
  // One that a shorter cutscene does not reach is still listed.
  const at = inRom.length - 5,
    late = await preview(
      stepsOf({ cutTo: opening.camera, at }, { length: at - 5 }),
    );
  await finish(late.token, "rollback");
  assert.deepEqual((late.changes[0].value as { cuts: object[] }).cuts.at(-1), {
    id: "new:1",
    camera: opening.camera,
    time: at,
    original: null,
    afterEnd: true,
  });
  // A point of a path goes back without the numbers of the original.
  const unmoved = await preview(
    stepsOf(
      { camera, point: 0, to: [x + 100, y, z] },
      { camera, point: 0, to: null },
    ),
  );
  await finish(unmoved.token, "rollback");
  assert.deepEqual((unmoved.changes[0].value as { cameras: [] }).cameras, []);

  // Subtitles, pages, recordings and sounds come and go, and captions change.
  {
    const talk = { ...ctx, id: "script:64:10", limit: 100 },
      original = await call("cutscene_times", talk),
      change = (...steps: object[]) => ({
        op: "cutscene",
        target: talk.id,
        steps,
      }),
      [greeting, answer] = original.results.filter((part) => "text" in part),
      [caption] = original.captions,
      [{ track: speaker }] = original.characters,
      [effect] = original.results.filter(({ kind }) => kind === "sound");
    assert("text" in greeting && "text" in answer && "sound" in effect);
    const [pageRoom] = greeting.pageRoom,
      { events: closing } = greeting,
      gap = closing.at(-1)!.time + 60,
      middle = greeting.time + 30;
    assert(gap + 130 < answer.time);
    for (const [step, code] of [
      [{ subtitle: "Hi", at: original.length - 5 }, "OUT_OF_RANGE"],
      [{ subtitle: "Hi", at: gap, until: gap + 3 }, "OUT_OF_RANGE"],
      [{ subtitle: "{pink}", at: gap }, "INVALID_INPUT"],
      [{ addPageTo: "99:0", at: gap, words: "Hi" }, "NOT_FOUND"],
      [{ addPageTo: greeting.id, at: gap, words: "Hi" }, "OUT_OF_RANGE"],
      [{ removePageOf: greeting.id, page: 99 }, "INVALID_INPUT"],
      [{ restorePageOf: greeting.id, page: 0 }, "INVALID_INPUT"],
      [{ place: greeting.id, at: gap, to: { up: 50 } }, "INVALID_INPUT"],
      [{ sound: 99999, track: speaker, at: gap }, "NOT_FOUND"],
      [{ sound: effect.sound, track: 9999, at: gap }, "NOT_FOUND"],
      [
        { sound: effect.sound, track: speaker, at: gap, until: gap + 60 },
        "OUT_OF_RANGE",
      ],
      [{ speech: 99999, track: speaker, at: gap }, "NOT_FOUND"],
      [{ caption: 9999, pages: ["Hi"] }, "NOT_FOUND"],
      [{ caption: caption.text, pages: ["{red}Hi"] }, "INVALID_INPUT"],
      [{ restore: greeting.id }, "NOT_FOUND"],
      [{ remove: "99:0" }, "NOT_FOUND"],
    ] as const)
      await call("changes_preview", { ...ctx, changes: [change(step)] }, code);
    const wordsOf = (pages: string[]) => pages.map((_, i) => `Words ${i}`),
      additions = [
        { subtitle: "Nobody asked", at: gap, shape: "shout" },
        { place: "subtitle:1", at: gap, to: { across: 20, up: 30, lean: 50 } },
        { addPageTo: greeting.id, at: pageRoom.min, words: "{red}More" },
        { place: greeting.id, at: middle, to: { across: 33 } },
        { remove: answer.id },
        { remove: effect.id },
        { sound: effect.sound, track: speaker, at: gap + 7 },
        // One that would never end stops when it is told.
        { sound: 865, track: speaker, at: gap + 9, until: gap + 90 },
        { caption: caption.text, pages: wordsOf(caption.pages) },
      ],
      added = await preview(change(...additions)),
      summary = added.changes[0].value as {
        parts: { id: string }[];
        removedParts: { id: string; canGoBack: boolean }[];
        captions: object[];
      };
    assert.deepEqual(
      summary.removedParts
        .map(({ id, canGoBack }) => [id, canGoBack])
        .toSorted(),
      [
        [answer.id, true],
        [effect.id, true],
      ].toSorted(),
    );
    assert.partialDeepStrictEqual(summary.captions, [
      { pages: wordsOf(caption.pages), original: caption.pages },
    ]);
    assert.deepEqual(summary.parts.map(({ id }) => id).toSorted(), [
      greeting.id,
      "loop:1",
      "sound:1",
      "subtitle:1",
    ]);
    await finish(added.token, "commit");
    ctx.revision++;
    const readTalk = () => call("cutscene_times", { ...talk, ...ctx }),
      edited = await readTalk(),
      editedPart = (id: string) =>
        edited.results.find((part) => part.id === id);
    const ofRevision = ({ revision: _, ...times }: typeof edited) => times;
    assert.partialDeepStrictEqual(editedPart("subtitle:1"), {
      time: gap,
      original: null,
      text: { shape: "shout", pages: ["Nobody asked"] },
      place: { across: 20, up: 30, lean: 50 },
    });
    assert.partialDeepStrictEqual(editedPart(greeting.id), {
      newPages: [greeting.text.pages.length > 1 ? 1 : 0],
    } satisfies object);
    assert.equal(editedPart(answer.id), undefined);
    // History takes it back, and it is still there after the project closes.
    for (const [direction, expected] of [
      ["undo", original],
      ["redo", edited],
    ] as const) {
      await call("project_history", { ...ctx, direction });
      ctx.revision++;
      assert.deepEqual(ofRevision(await readTalk()), ofRevision(expected));
    }
    await call("project_save", ctx);
    await call("project_close", ctx);
    ctx.revision = (await call("project_open", { source })).project!.revision;
    assert.deepEqual(ofRevision(await readTalk()), ofRevision(edited));
    const undone = await preview(
      change(
        { remove: "subtitle:1" },
        { remove: "sound:1" },
        { remove: "loop:1" },
        { place: greeting.id, at: middle, to: null },
        { removePageOf: greeting.id, page: 1 },
        { restore: answer.id },
        { restore: effect.id },
        { caption: caption.text, pages: caption.pages },
      ),
    );
    assert.equal(undone.changes[0].value, null);
    await finish(undone.token, "commit");
    ctx.revision++;
    assert.deepEqual(ofRevision(await readTalk()), ofRevision(original));
    // A page of the original has a way back of its own.
    const turnedBack = await preview(
      change(
        { removePageOf: greeting.id, page: 1 },
        { restorePageOf: greeting.id, page: 1 },
      ),
    );
    await finish(turnedBack.token, "rollback");
    assert.equal(turnedBack.changes[0].value, null);
  }
  // Characters play others, in other ways and at other times.
  const acting = inRom.characters.find(
      ({ animations }) =>
        animations.length > 2 && animations[1].min < animations[1].max,
    )!,
    [firstPlayed, played] = acting.animations,
    playedTo = played.time < played.max ? played.time + 1 : played.time - 1,
    another = played.animation ? 0 : 1,
    freeAt = played.time + 2,
    charactersOf = ({ changes }: Awaited<ReturnType<typeof preview>>) =>
      (changes[0].value as { characters: typeof inRom.characters }).characters;
  assert(freeAt < acting.animations[2].time);
  for (const [step, code] of [
    [{ animation: "9:9", play: 1 }, "NOT_FOUND"],
    [{ animation: played.id, play: acting.count }, "NOT_FOUND"],
    [{ animation: played.id, run: "once", ticks: 32000 }, "OUT_OF_RANGE"],
    [{ character: onAir, play: 0, at: freeAt }, "NOT_FOUND"],
    [{ character: 9999, play: 0, at: freeAt }, "NOT_FOUND"],
    [{ character: acting.track, play: 0, at: played.time }, "OUT_OF_RANGE"],
    [{ character: acting.track, play: acting.count, at: freeAt }, "NOT_FOUND"],
    [{ move: played.id, to: played.max + 1 }, "OUT_OF_RANGE"],
    [{ restore: played.id }, "NOT_FOUND"],
  ] as const)
    await call("changes_preview", { ...ctx, changes: [stepsOf(step)] }, code);
  // One that the ROM has before the first tick can go back there.
  const early = await preview({
    op: "cutscene",
    target: "script:1:11",
    steps: [
      { move: "3:0", to: 10 },
      { move: "3:0", to: -1 },
    ],
  });
  await finish(early.token, "rollback");
  assert.equal(early.changes[0].value, null);
  // The Cow's animation 9 starts again where it should hold its last pose.
  await call(
    "changes_preview",
    {
      ...ctx,
      changes: [
        {
          op: "cutscene",
          target: "script:0:3",
          steps: [
            { animation: "1:0", play: 9 },
            { animation: "1:0", run: "once", ticks: 10 },
          ],
        },
      ],
    },
    "INVALID_INPUT",
  );
  const replayed = await preview(
    stepsOf(
      { move: played.id, to: playedTo },
      { animation: played.id, play: another },
      { animation: played.id, run: "still" },
      { character: acting.track, play: another, at: freeAt },
      { animation: "animation:1", run: "repeat", ticks: 1 },
      { remove: acting.animations[2].id },
    ),
  );
  await finish(replayed.token, "rollback");
  const [replayedCharacter, ...unchanged] = charactersOf(replayed);
  assert.equal(unchanged.length, 0);
  assert.equal(replayedCharacter.track, acting.track);
  assert(!replayedCharacter.animations.some(({ id }) => id === firstPlayed.id));
  assert.partialDeepStrictEqual(replayedCharacter, {
    animations: [
      {
        id: played.id,
        animation: another,
        originalAnimation: played.animation,
        time: playedTo,
        original: played.time,
        run: "still",
      },
      { id: "animation:1", animation: another, time: freeAt, original: null },
    ],
    removed: [{ id: acting.animations[2].id, canGoBack: true }],
  });
  const replayedBack = await preview(
    stepsOf(
      { animation: played.id, play: another },
      { animation: played.id, run: "still" },
      { character: acting.track, play: another, at: freeAt },
      { remove: played.id },
      { restore: played.id },
      { remove: "animation:1" },
      { animation: played.id, play: played.animation },
      { animation: played.id, run: null },
    ),
  );
  await finish(replayedBack.token, "rollback");
  assert.deepEqual(charactersOf(replayedBack), []);
  const same = await preview(
    stepsOf(
      { move: speaking.id, to: spokenTo },
      { ...zoomed, to: fieldOfView! - 10 },
      { ...zoomed, to: null, scope: "camera" },
    ),
  );
  assert.deepEqual((same.changes[0].value as { cameras: [] }).cameras, []);
  await finish(same.token, "rollback");
  // The same steps back leave no edit.
  const undone = await preview(
    stepsOf(
      { move: speaking.id, to: speaking.time },
      { move: cut.id, to: cut.time },
      {
        text: shown.text.index,
        shape: shown.text.shape,
        pages: shown.text.pages,
      },
      { length: inRom.length },
    ),
  );
  assert.equal(undone.changes[0].value, null);
  await finish(undone.token, "rollback");
  const built = { ...scripts, ...ctx, file: "cutscene.nrm" };
  await call("build_package", built);
  await call("build_verify", built);
  await call("project_history", { ...ctx, direction: "undo" });
  ctx.revision++;
  const audioChanges = await preview(wav, soundEdit);
  await finish(audioChanges.token, "commit");
  ctx.revision++;
  const trim = await call("audio_export", {
    ...ctx,
    id: "stream:9",
    layer: "Project",
    file: "trim.wav",
  });
  assert.equal(trim.frames, speech.frames - 256);
  assert.equal(trim.subtitles[0].clipped, true);
  assert.deepEqual(trim.subtitles[0].trimmed, [0, 4410 - 128]);
  assert.deepEqual(trim.subtitles[1].trimmed, [22050 - 128, 44100 - 128]);
  const stride = trim.channels * 2;
  assert.deepEqual(
    (await fs.readFile(file("trim.wav"))).subarray(44),
    (await fs.readFile(file("stream-9.wav"))).subarray(
      44 + 128 * stride,
      -128 * stride,
    ),
  );
  const illegal = await preview({
    op: "profile",
    target: "config:Playtest",
    inputs: ["stream:9"],
    version: "1.0.1",
  });
  await finish(illegal.token, "commit");
  ctx.revision++;
  await call(
    "build_package",
    { ...ctx, configuration: "Playtest", file: "invalid.rtz" },
    "BUILD_BLOCKED",
  );
  await call("project_save", ctx);
  const edit = await preview({ ...scene, fields: { dimensions: [4, 5, 6] } });
  const updated = JSON.parse(await fs.readFile(projectPath, "utf8"));
  updated.revision++;
  await fs.writeFile(projectPath, JSON.stringify(updated));
  const stale = await call(
    "changes_finish",
    { ...ctx, token: edit.token, action: "commit" },
    "STALE",
  );
  assert.equal(stale.error.currentRevision, updated.revision);
  await finish(edit.token, "rollback");
  await call("project_close", ctx);
  const refreshed = await call("project_open", { source });
  assert.equal(refreshed.project!.revision, updated.revision);
  assert.deepEqual(JSON.parse(await fs.readFile(projectPath, "utf8")), updated);
  console.log(
    "Catalogue pagination, two route links, GLB, WAV, batch validation, undo/redo, save, RTZ pixels and stale rejection passed",
  );
} finally {
  await second.client.close();
}
const third = await launch(["--pack", file("test.rtz")]);
try {
  const response = await third.call("asset_inspect", { source, id });
  assert.equal(response.record.hd, "048bca7c11e0ba1d");
  console.log("Built RTZ reopened in native reader");
} finally {
  await third.client.close();
}
if (pack) {
  const fourth = await launch([
    "--pack",
    pack,
    "--layer",
    file("test.rtz"),
    "--write",
    "--export",
  ]);
  let order;
  try {
    const { call } = fourth;
    const { packs } = await call("catalog_open");
    assert.equal(packs.length, 2);
    order = packs.map((pack) => pack.id);
    const layers = () => call("texture_layers", { source, id });
    const initial = await layers();
    assert.equal(initial.layers.length, 3);
    assert.equal(initial.winner, order[1]);
    assert.notEqual(initial.layers[1].sha256, initial.layers[2].sha256);
    await fourth.client.subscribeResource({ uri });
    const { project } = await call("project_open", { source });
    assert(project);
    const observed = await snapshot(fourth.client);
    assert.equal(observed.project.revision, project.revision);
    const conflict = await call(
      "project_history",
      {
        source,
        project: project.id,
        revision: project.revision - 1,
        direction: "undo",
      },
      "STALE",
    );
    assert.equal(conflict.error.currentRevision, project.revision);
    const ctx = { source, project: project.id, revision: project.revision };
    const set = async (order: string[], disabled: string[] = []) => {
      const { token } = await call("changes_preview", {
        ...ctx,
        changes: [{ op: "packs", target: "packs", order, disabled }],
      });
      await call("changes_finish", { ...ctx, action: "commit", token });
      ctx.revision++;
    };
    await set(order);
    assert.equal((await layers()).winner, order[0]);
    await set(order, [order[0]]);
    assert.equal((await layers()).winner, order[1]);
    await set(order, order);
    assert.equal((await layers()).winner, undefined);
    const again = await call("texture_export", {
      source,
      id,
      layer: "HD",
      orientation: "preview",
      file: "original.png",
    });
    assert.equal(again.resolved, "Original");
    await set(order.slice().reverse());
    assert.equal((await layers()).winner, order[1]);
    await call("project_save", ctx);
  } finally {
    await fourth.client.close();
  }
  const fifth = await launch(["--pack", file("test.rtz"), "--layer", pack]);
  try {
    const { project } = await fifth.call("project_open", { source });
    assert(project);
    assert.deepEqual(project.packs, order.slice().reverse());
    assert.equal(
      (await fifth.call("texture_layers", { source, id })).winner,
      order[1],
    );
    console.log(
      "Pack ordering, disable, fallback, restore and independent reopen passed",
    );
  } finally {
    await fifth.client.close();
  }
  const sixth = await launch([
    "--pack",
    file("missing.rtz"),
    "--layer",
    file("test.rtz"),
  ]);
  try {
    const info = await sixth.call("catalog_open");
    assert.equal(info.pack, null);
    assert.equal(info.packs.length, 1);
    assert(
      info.warnings.some((warning) =>
        warning.includes("Optional pack missing"),
      ),
    );
    assert.equal(
      (await sixth.call("texture_layers", { source, id })).winner,
      info.packs[0].id,
    );
  } finally {
    await sixth.client.close();
  }
}
if (process.env.TEST_ROOT) console.log(dir);
else await fs.rm(dir, { recursive: true });
