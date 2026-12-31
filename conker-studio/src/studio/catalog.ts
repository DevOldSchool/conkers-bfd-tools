import type {
  Data,
  NativeIndex,
  Asset,
  Edge,
  Project,
  Review,
  Draft,
  RouteEvent,
  AudioInfo,
} from "./types.ts";
import { schedule } from "./audio/sequence.ts";
import { displayText, indexDialogue } from "./audio/dialogue.ts";
import { cutsceneName } from "./scripts/referenceNames.ts";
import { isDraft, draftRecord } from "./scenes/placements.ts";
import { PackStack } from "./layers.ts";
import { describeUse, neighborNodes, nodeUse } from "./scenes/navigation.ts";
import { characterLabel } from "./scenes/characters.ts";
import { motionInfo } from "../models/animationNames.ts";

// Descriptive listening labels from the MIT US decomp audio sequence map.
import sequenceNames from "./audio/sequenceNames.json" with { type: "json" };
// Event names from the same decomp. Its source is a list in the debug build.
import {
  behaviorTable,
  loadBehaviors,
  startingBehavior,
} from "./scripts/behaviorNames.ts";
import { valueNames } from "./scripts/valueNames.ts";
import { loadCutsceneLists } from "./scenes/cutsceneEdit.ts";
import { loadProgram } from "./scripts/eventProgram.ts";
import eventNames from "./scripts/eventNames.json" with { type: "json" };
export const spaces = [
  "Models",
  "Textures",
  "Audio",
  "Scenes",
  "Cutscenes",
  "Scripts",
  "Mod Builder",
];
export const sceneSpace = 3;
export const cutsceneSpace = 4;
export const scriptSpace = 5;
export const builderSpace = 6;
/** A scene script without a camera has nothing to watch. */
export const isCutscene = (row: Pick<Asset, "kind" | "cameras">) =>
  row.kind === "script" && row.cameras > 0;
const chapters: Record<string, number[]> = {
  Hungover: [41, 46],
  Windy: [0, 6, 39, 44],
  "Bats Tower": [7, 10, 11, 18, 23],
  "Barn Boys": [1, 12, 16],
  Sloprano: [53, 55],
  "Uga Buga": [2, 20, 25, 49, 50, 66, 67, 68],
  Spooky: [60, 61, 65],
  "It's War": [4, 14, 19, 27, 28, 30, 35, 38, 40, 47],
  Heist: [54, 56, 57, 58, 59, 64],
  Multiplayer: [26, 36, 43, 45, 48, 51, 52, 63],
  "Throne Room": [24],
  Title: [29],
  Intro: [33],
  Gregg: [34],
  Logos: [37],
};
export const sceneName = (scene: number) =>
  (Object.keys(chapters).find((name) => chapters[name].includes(scene)) ||
    "Unassigned") +
  " · Scene " +
  scene;
export function requireThat(
  condition: unknown,
  message: string,
  code = "INVALID_INPUT",
  field = "",
): asserts condition {
  if (!condition) throw Object.assign(new Error(message), { code, field });
}
export const coverage =
  "Partial • Stored references only. Scene exits are inferred. Runtime choices and unresolved native calls can change which branch runs.";
const opNames: Record<number, string> = {
  7: "Collision slot",
  9: "Sound",
  90: "Callback",
  105: "Attach",
  106: "Remove attachment",
};
export const textureId = (name: string) =>
  "texture:" + name.replace(/\.png$/, "");
export const routeId = (model: string, key: string) =>
  "route:" + model + ":" + key;
const cap = (text: string) => text[0].toUpperCase() + text.slice(1);
export function createCatalog(
  data: Data,
  index: NativeIndex,
  sequenceBank?: Uint8Array,
  read?: (key: string) => Promise<Uint8Array>,
) {
  requireThat(
    data.sourceId === index.source,
    "Catalogue and ROM differ",
    "SOURCE_MISMATCH",
  );
  const records = new Map<string, Asset>(),
    incoming = new Map<string, Edge[]>(),
    outgoing = new Map<string, Edge[]>(),
    issues = [
      ...index.issues,
      ...data.problems.map((name) => "Unreadable model " + name),
    ];
  const add = (
    record: Partial<Omit<Asset, "members">> & {
      members?: Asset["members"] | number[][];
    } & Pick<Asset, "id" | "label" | "space" | "kind">,
    aliases = "",
  ) => {
    requireThat(!records.has(record.id), "Duplicate record " + record.id);
    record.search = (
      record.label +
      " " +
      record.id +
      " " +
      record.kind +
      " " +
      aliases
    ).toLowerCase();
    records.set(record.id, record as Asset);
    return record as Asset;
  };
  const link = (
    from: string,
    to: string,
    role: string,
    evidence = "decoded",
    details: Partial<Edge> = {},
  ) => {
    const edge = { from, to, role, evidence, ...details };
    if (!outgoing.has(from)) outgoing.set(from, []);
    if (!incoming.has(to)) incoming.set(to, []);
    outgoing.get(from)!.push(edge);
    incoming.get(to)!.push(edge);
  };
  const materials = new Map<number, string[]>();
  for (const texture of index.textures) {
    const id = textureId(texture.name),
      format =
        ["RGBA", "YUV", "CI", "IA", "I"][texture.fmt] + (4 << texture.size);
    const hashes = data.hashes[texture.name] || [],
      hd = data.selected?.[texture.name];
    add(
      {
        id,
        kind: "texture",
        space: 1,
        label: "Texture " + texture.id,
        native: texture.id,
        image: texture.name,
        category: "Materials",
        w: texture.w,
        h: texture.h,
        format,
        hashes,
        hd,
        details: texture,
      },
      [
        format,
        texture.w + "x" + texture.h,
        ...hashes,
        hd ? "HD" : "Original",
        "material",
      ].join(" "),
    );
    if (!materials.has(texture.id)) materials.set(texture.id, []);
    materials.get(texture.id)!.push(id);
  }
  for (const picture of index.pictures || []) {
    const id = textureId(picture.image),
      native = picture.native,
      family = picture.family;
    const category =
      family === "sprite"
        ? "Sprites"
        : family === "font"
          ? "Fonts"
          : family.startsWith("hud-")
            ? "HUD & menus"
            : /effect|particle|light/.test(family)
              ? "Effects"
              : "Texture storage";
    const label =
      family === "sprite"
        ? "Sprite " + native + " · Frame " + (picture.frame + 1)
        : family === "font"
          ? "Glyph " +
            native +
            " · " +
            (picture.character ?? String.fromCharCode(native))
          : "Resource " +
            native +
            (picture.level ? " · Plane " + picture.level : "");
    add(
      {
        ...picture,
        id,
        label,
        space: 1,
        kind: "texture",
        category,
        hashes: [],
      },
      [category, family, picture.format, picture.w + "x" + picture.h].join(" "),
    );
    if (!Array.isArray(data.png) && data.png) data.png[picture.image] = true;
    if (picture.level != null) {
      for (const material of materials.get(native) || [])
        link(
          material,
          id,
          "Source plane · " + picture.level,
          "shared resource",
        );
      if (picture.level)
        link(textureId("flat-" + native + "-0"), id, "Plane " + picture.level);
    }
    if (picture.frames && picture.format === "RGBA16")
      link(
        id,
        textureId("sprite-" + native + "-" + picture.frame + "-I4"),
        "Intensity plane",
      );
  }
  for (const [key, item] of Object.entries(data.items)) {
    const id = "model:" + key;
    const label = item.name === "Unnamed" ? key : item.name;
    add(
      {
        id,
        kind: "model",
        space: 0,
        label,
        key,
        tris: item.tris,
        parts: item.materials.length,
        clips: item.total,
        ...(item.nameHint && { nameHint: item.nameHint }),
      },
      [item.nameHint, ...(item.aliases || [])].join(" "),
    );
    item.materials.forEach((image, part) => {
      if (image) {
        const texture = records.get(textureId(image));
        if (texture && key.startsWith("04-") && !texture.scenery) {
          texture.scenery = true;
          texture.search += " scenery environment";
        }
        link(id, textureId(image), "Part " + (part + 1), "decoded", {
          part,
        });
      }
    });
    for (const [slot, clip] of item.routes.entries()) {
      const match =
        /^bank02_entry_(\d+)_pair_(\d+)(?:_anim_(\d+)|(_preview))?$/.exec(clip);
      if (!match) {
        issues.push("Unrecognised clip " + clip);
        continue;
      }
      const archive = +match[1],
        pair = +match[2],
        logical = match[3] === undefined ? null : +match[3],
        table =
          logical === null
            ? null
            : (item.routeTable ?? Number(key.slice(3, 7)));
      const source =
        table === null || logical === null
          ? undefined
          : index.tables[table]?.[logical];
      const name = motionInfo(key, clip);
      const route = routeId(key, clip),
        motion = "motion:" + archive + ":" + pair;
      const events: RouteEvent[] = [];
      if (logical !== null && source?.[0] !== pair)
        issues.push("Unresolved route " + route);
      if (source?.[0] === pair)
        for (const [time, operation, arg] of source[1]) {
          const event: RouteEvent = {
            id: route + ":event:" + events.length,
            time,
            op: operation,
            arg,
            meaning: opNames[operation] || "Unknown operation",
            index: events.length,
          };
          if (operation === 9) {
            // func_1506BF5C masks 11 bits. Upper bits select conditions,
            // deferred execution and environment-dependent substitutions.
            const number = arg & 2047,
              sound = "sound:" + number;
            event.sound = number;
            event.flags = arg >>> 11;
            event.target = sound;
            if (!records.has(sound))
              add(
                {
                  id: sound,
                  kind: "sound",
                  space: 2,
                  label:
                    number === 1598
                      ? "Slingshot draw"
                      : number === 1599
                        ? "Slingshot stow"
                        : "Sound " + number,
                  native: number,
                },
                "event " + number,
              );
            link(
              route,
              sound,
              "Sound at " + Number(time.toFixed(2)),
              "decoded",
              {
                time,
                event: event.index,
              },
            );
          }
          if (operation === 105 || operation === 106) {
            event.attachments = (index.attachments?.[arg] || []).map(
              ([kind, entry, updater]) => {
                const prop = kind
                  ? "model:09-" + String(entry).padStart(4, "0") + "-00"
                  : null;
                if (prop)
                  link(
                    route,
                    prop,
                    "Attachment " + arg + " at " + time,
                    data.items[prop.slice(6)] ? "decoded" : "unresolved",
                    { time, event: event.index },
                  );
                return { kind, entry, updater, prop };
              },
            );
          }
          events.push(event);
        }
      if (!records.has(motion))
        add({
          id: motion,
          label: "Archive " + archive + " · Pair " + pair,
          kind: "motion",
          space: 0,
          archive,
          pair,
        });
      add(
        {
          id: route,
          kind: "route",
          space: 0,
          label:
            label +
            " · " +
            (logical ?? "Preview") +
            (name ? " · " + name.name : ""),
          model: key,
          slot,
          key: clip,
          archive,
          pair,
          logical,
          table,
          events,
          eventStatus:
            logical == null
              ? "unrouted"
              : source?.[0] === pair
                ? "decoded"
                : "missing",
          name,
        },
        "table " + table + " pair " + pair + " archive " + archive,
      );
      link(id, route, "Animation");
      link(route, motion, "Motion");
    }
  }
  const instruments = new Map<number, AudioInfo[]>();
  for (const [i, audio] of index.audio.entries()) {
    // Instrument 0 holds the sound effects, which no sequence plays.
    if (audio.keys && audio.instrument) {
      if (!instruments.has(audio.instrument))
        instruments.set(audio.instrument, []);
      instruments.get(audio.instrument)!.push(audio);
    }
    const stream = audio.format === "MP3",
      sequence = audio.format === "Sequence";
    const id = stream
      ? "stream:" + audio.slot
      : sequence
        ? "sequence:" + audio.slot
        : "bank:" + audio.instrument + ":" + audio.slot;
    add(
      {
        ...audio,
        id,
        space: 2,
        kind: stream ? "stream" : sequence ? "sequence" : "bank",
        label: stream
          ? "MP3 stream " + audio.slot
          : sequence
            ? "Sequence " +
              audio.slot +
              " · " +
              ((sequenceNames as Record<number, string>)[audio.slot] ||
                "Unknown")
            : "Instrument " + audio.instrument + " · " + audio.slot,
        native: i,
      },
      audio.format +
        " " +
        (stream
          ? "dialogue"
          : sequence
            ? "music"
            : audio.instrument
              ? "instrument"
              : // The game counts its sounds from one.
                "effect sound " + (audio.slot + 1)),
    );
    if (!sequence && !stream) {
      const sample = "sample:" + audio.sample;
      if (!records.has(sample))
        add(
          {
            ...audio,
            id: sample,
            kind: "sample",
            space: 2,
            label: "Sample " + audio.sample.split("-")[1],
          },
          audio.format,
        );
      link(id, sample, "Wave sample");
      // sndp_play_sound passes sound - 1 to sndp_alloc_state (US 80017470).
      if (!audio.instrument && records.has("sound:" + (audio.slot + 1)))
        link(
          "sound:" + (audio.slot + 1),
          id,
          "Base effect · instrument 0",
          "decoded",
        );
    }
  }
  // Compact tracks can request MPEG streams through controllers 27/26.
  // These requests are separate from the notes in the instrument preview.
  if (sequenceBank)
    for (const audio of index.audio) {
      if (audio.format !== "Sequence") continue;
      const id = "sequence:" + audio.slot;
      let major = 0;
      try {
        for (const event of schedule(
          sequenceBank.subarray(audio.offset, audio.offset + audio.bytes),
        )) {
          if (event.status !== 11) continue;
          if (event.key === 27) major = event.value!;
          if (event.key === 26)
            link(
              id,
              "stream:" + (major * 100 + event.value!),
              "Stream trigger · " + event.time.toFixed(3) + " s",
              "decoded",
              {
                event: event.track + "." + event.tick,
                tick: event.tick,
                seconds: event.time,
              },
            );
        }
      } catch (error) {
        issues.push(
          id + " · " + (error instanceof Error ? error.message : String(error)),
        );
      }
    }
  for (let scene = 0; scene < 69; scene++) {
    const id = "scene:" + scene;
    add({ id, space: 3, kind: "scene", scene, label: sceneName(scene) });
    for (let slot = 0; slot < 4; slot++) {
      const model = "04-" + String(scene).padStart(4, "0") + "-0" + slot;
      if (!data.items[model]) continue;
      const row = add(
        {
          id: "initial:" + scene + ":" + slot,
          kind: "initial",
          space: 3,
          scene,
          label: slot === 3 ? "Collision · Slot 3" : "Scenery · Slot " + slot,
          collisionIncluded: slot === 0 || slot === 3,
          model,
          index: slot,
          position: [0, 0, 0],
        },
        sceneName(scene),
      );
      link(id, row.id, "Initial slot");
      link(row.id, "model:" + model, "Model");
    }
  }
  const nodeGroups = new Map(
    index.scenes.map(({ kind, scene, index, node }) => [
      `${kind}:${scene}:${index}`,
      node?.group,
    ]),
  );
  for (const record of index.scenes) {
    const id = record.kind + ":" + record.scene + ":" + record.index;
    const model = record.model ? records.get("model:" + record.model) : null;
    const label =
      (model?.label ||
        (record.kind === "trigger" && record.type === 8
          ? "Possible exit to " + record.mode
          : record.kind === "spriteSlot"
            ? "Sprite slot"
            : record.kind === "sphere"
              ? "Look-at point"
              : record.node
                ? describeUse(nodeUse(record, (id) => nodeGroups.get(id))).label
                : record.spawn
                  ? characterLabel(record.spawn)
                  : cap(record.kind))) +
      " · " +
      record.index;
    add(
      { ...record, id, space: 3, label },
      [
        sceneName(record.scene),
        record.model,
        record.spawn && "actor " + record.index,
      ]
        .filter(Boolean)
        .join(" "),
    );
    link("scene:" + record.scene, id, "Contains");
    if (record.model)
      link(
        id,
        "model:" + record.model,
        "Model",
        model ? "decoded" : "unresolved",
      );
    if (record.kind === "trigger" && record.type === 8)
      link(
        id,
        "scene:" + record.mode,
        "Possible exit",
        record.mode! < 69 ? "inferred" : "unresolved",
      );
    if (record.kind === "group")
      for (const [type, memberIndex] of record.members!) {
        const target = (
          { 2: "placement", 3: "sphere" } as Record<number, string>
        )[type];
        if (target)
          link(
            id,
            target + ":" + record.scene + ":" + memberIndex,
            "Member · " + type,
          );
      }
    for (const neighbor of neighborNodes(record))
      link(
        id,
        neighbor.id,
        "Neighbor",
        nodeGroups.has(neighbor.id) ? "decoded" : "unresolved",
      );
    if (record.kind === "spriteSlot") {
      const frame = textureId("sprite-" + record.sprite + "-0-RGBA16");
      if (records.has(frame)) link(id, frame, "Stored sprite choice");
    }
    if (record.handler) {
      const source = "handler:" + record.handler;
      if (!records.has(source))
        add({
          id: source,
          space: 3,
          kind: "handler",
          label: "Update handler " + record.handler,
          callbacks: record.callbacks,
          handler: record.handler,
        });
      link(id, source, "Shared update handler");
    }
  }
  const bySelector = new Map<string, string[]>();
  for (const record of records.values())
    if (record.selector != null) {
      const selector = record.scene + "-" + record.selector;
      if (!bySelector.has(selector)) bySelector.set(selector, []);
      bySelector.get(selector)!.push(record.id);
    }
  for (const row of index.logic || []) {
    const native = row.native;
    const id =
      row.kind === "script"
        ? "script:" + row.scene + ":" + native
        : row.kind + ":" + native;
    const scenes = row.kind === "script" ? [row.scene] : (row.scenes ?? []);
    const title = row.kind === "program" ? eventNames[native] : null;
    add(
      {
        ...row,
        id,
        space: scriptSpace,
        ...(title && { title }),
        label:
          row.kind === "program"
            ? "Event program " + native + (title ? " · " + title : "")
            : row.kind === "behavior"
              ? "Actor behavior · Table " + native
              : "Scene " + row.scene + " · Script " + native,
      },
      [
        ...scenes.map(sceneName),
        ...(row.kind === "script" && row.cameras > 0
          ? [
              "cutscene " + native,
              cutsceneName(row),
              ...row.texts.map(displayText),
            ]
          : []),
      ].join(" "),
    );
    if (row.kind === "script") {
      indexDialogue(records.get(id)!, records, link);
      link("scene:" + row.scene, id, "Stored script");
      const spawned = index.actors[row.scene] ?? [];
      for (const actor of new Set(row.actors ?? [])) {
        const target = `character:${row.scene}:${spawned.findIndex((spawn) => spawn.id === actor)}`;
        // The players have no record in a scene.
        if (records.has(target)) link(id, target, `Moves character ${actor}`);
      }
      if (row.next != null)
        link(id, `script:${row.scene}:${row.next}`, "Continues with");
      for (const selector of row.selectors) {
        const candidates = bySelector.get(row.scene + "-" + selector) || [];
        for (const target of candidates)
          link(
            id,
            target,
            "Model selector " + selector,
            candidates.length === 1 ? "decoded" : "inferred",
          );
      }
    }
    if (row.kind === "program")
      for (const scene of row.scenes) {
        link("scene:" + scene, id, "Declared event");
        for (const [offset, slot, other] of row.scriptRequests || []) {
          // One that names its scene is the same call in all of the event's.
          if (other !== null && scene !== row.scenes[0]) continue;
          const via = "script:" + (other ?? scene) + ":" + slot;
          if (!records.has(via)) continue;
          const role =
            "Conditional script " + slot + " @ 0x" + offset.toString(16);
          link(id, via, role, "inferred", { offset });
          for (const edge of outgoing.get(via) || []) {
            if (!edge.event) continue;
            link(id, edge.to, role + " · " + edge.role, "inferred", {
              offset,
              via,
              event: via + "." + offset + "." + edge.event,
            });
          }
        }
      }
  }
  for (const { id, spawn } of records.values()) {
    if (!spawn?.behavior) continue;
    const table = "behavior:" + behaviorTable(spawn.character);
    if (records.has(table)) link(id, table, "Behaviors");
  }
  const seen = new Set<string>();
  for (const record of records.values())
    if (
      record.kind === "route" &&
      record.table != null &&
      records.has("behavior:" + record.table)
    ) {
      const pair = record.model + ":" + record.table;
      if (!seen.has(pair))
        link(
          "model:" + record.model,
          "behavior:" + record.table,
          "Actor control table",
        );
      seen.add(pair);
    }
  const list = Array.from(records.values());
  let drafts = new Map<string, Draft>();
  const extra = new Map<string, Edge[]>();
  let reviews: Record<string, Review> = {};
  function syncDrafts(project?: Project | null) {
    for (const id of Object.keys(reviews)) delete get(id).review;
    reviews = project?.reviews || {};
    for (const [id, value] of Object.entries(reviews)) get(id).review = value;
    const next = Object.entries(project?.edits || {}).filter(
      (entry): entry is [string, Draft & import("./types.ts").Edit] =>
        isDraft(entry[0]) && !!entry[1].members,
    );
    if (
      next.length === drafts.size &&
      next.every(([id, draft]) => drafts.get(id) === draft)
    )
      return;
    for (const id of drafts.keys()) {
      records.delete(id);
      outgoing.delete(id);
      incoming.delete(id);
    }
    extra.clear();
    drafts = new Map(next);
    for (const [id, value] of drafts) {
      const row = add(
        draftRecord(id, value),
        "project group scene " + value.scene,
      );
      const edge = {
        from: "scene:" + value.scene,
        to: id,
        role: "Draft group",
        evidence: "project",
      };
      extra.set(edge.from, [...(extra.get(edge.from) || []), edge]);
      incoming.set(id, [edge]);
      for (const member of row.world) {
        const model = "model:" + member.model;
        const ref = {
          from: id,
          to: model,
          role: "Draft member " + member.id,
          evidence: "project",
        };
        extra.set(model, [...(extra.get(model) || []), ref]);
        outgoing.set(id, [...(outgoing.get(id) || []), ref]);
      }
    }
  }

  const categories: Record<string, number> = {};
  for (const row of list)
    if (row.category)
      categories[row.category] = (categories[row.category] || 0) + 1;
  if (categories.Materials)
    categories.Scenery = list.filter((row) => row.scenery).length;
  function get(id: string) {
    const record = records.get(id);
    requireThat(
      record,
      "Unknown asset. Search the active source.",
      "NOT_FOUND",
      id,
    );
    return record;
  }
  // IDs and hashes hold short terms by chance, so names come first. Nodes share
  // a few common names, so they follow the others that match as well.
  function namedFirst(matches: Asset[], terms: string[]) {
    const ranked: [Asset[], Asset[], Asset[]] = [[], [], []];
    for (const row of matches) {
      const name = [row.review?.name, row.label].join(" ").toLowerCase();
      const words = name.split(/[^\p{L}\p{N}]+/u);
      const rank = terms.every((term) => words.includes(term))
        ? 0
        : terms.every((term) => name.includes(term))
          ? 1
          : 2;
      ranked[rank].push(row);
    }
    const isNode = (row: Asset) => Number(row.kind === "node");
    return ranked.flatMap((rows) => rows.sort((a, b) => isNode(a) - isNode(b)));
  }
  function search({
    query = "",
    kind,
    space,
    offset = 0,
    limit = 50,
  }: {
    query?: string;
    kind?: string;
    space?: number;
    offset?: number;
    limit?: number;
  } = {}) {
    const terms = query.toLowerCase().trim().split(/\s+/);
    const all = drafts.size
      ? [...list, ...Array.from(drafts.keys(), get)]
      : list;
    const matches = all.filter(
      (row) =>
        (space == null || row.space === space) &&
        (!kind || row.kind === kind) &&
        terms.every(
          (term) =>
            row.search.includes(term) ||
            (row.review &&
              [row.review.name, row.review.tags, row.review.description]
                .join(" ")
                .toLowerCase()
                .includes(term)),
        ),
    );
    const results = query.trim() ? namedFirst(matches, terms) : matches;
    return {
      total: results.length,
      results: results.slice(offset, offset + limit),
      coverage,
    };
  }
  function refs(id: string) {
    const refs = {
      incoming: incoming.get(id) || [],
      outgoing: outgoing.get(id) || [],
      coverage,
    };
    if (extra.has(id)) {
      const key = id.startsWith("scene:") ? "outgoing" : "incoming";
      refs[key] = refs[key].concat(extra.get(id)!);
    }
    return refs;
  }
  function audioSource(id: string) {
    const row = get(id);
    if (row.kind === "sound") return records.get(refs(id).outgoing[0]?.to);
    return row;
  }
  /** Reads the stored commands of an event program. */
  async function program(id: string) {
    const row = get(id);
    requireThat(row.kind === "program", "Expected an event program");
    requireThat(read, "This catalog cannot read scripts");
    return loadProgram(row, read);
  }
  /** Reads all that a scene script stores. */
  async function cutscene(id: string) {
    const row = get(id);
    requireThat(row.kind === "script", "Expected a scene script");
    requireThat(read, "This catalog cannot read scripts");
    return loadCutsceneLists(row, read);
  }
  /** Names the plain numbers of an event program. */
  async function valueNamesFor(id: string) {
    const row = get(id);
    requireThat(read, "This catalog cannot read scripts");
    const scene = { records, actors: index.actors };
    return valueNames(scene, row, await loadBehaviors(scene, row, read));
  }
  /** What a scene's character does first. */
  async function startingBehaviorFor(id: string) {
    const { spawn } = get(id);
    requireThat(spawn, "Expected a character");
    requireThat(read, "This catalog cannot read scripts");
    return startingBehavior(records, spawn, read);
  }
  const catalog = {
    source: index.source,
    levelFaces: index.level_faces ?? {},
    levelDecals: index.level_decals ?? {},
    pinned: index.pinned ?? {},
    sceneAlpha: index.scene_alpha ?? {},
    pack: data.packId,
    records,
    actors: index.actors,
    motions: index.motions ?? {},
    faces: index.faces ?? {},
    attachments: index.attachments ?? {},
    partMotions: index.part_motions ?? {},
    list,
    categories,
    issues,
    search,
    get,
    refs,
    syncDrafts,
    audioSource,
    program,
    cutscene,
    valueNames: valueNamesFor,
    startingBehavior: startingBehaviorFor,
    instruments,
    data,
  };
  return Object.assign(catalog, { layers: new PackStack(catalog) });
}
