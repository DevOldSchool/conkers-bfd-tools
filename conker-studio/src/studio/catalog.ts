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
import { indexDialogue } from "./audio/dialogue.ts";
import { isDraft, draftRecord } from "./scenes/placements.ts";
import { PackStack } from "./layers.ts";
import { motionInfo } from "../models/animationNames.ts";

// Descriptive listening labels from the MIT US decomp audio sequence map.
import sequenceNames from "./audio/sequenceNames.json" with { type: "json" };
export const spaces = ["Models", "Textures", "Audio", "Scenes", "Mod Builder"];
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
export const sceneName = (n: number) =>
  (Object.keys(chapters).find((k) => chapters[k].includes(n)) || "Unassigned") +
  " · Scene " +
  n;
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
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
export function createCatalog(
  data: Data,
  index: NativeIndex,
  sequenceBank?: Uint8Array,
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
      ...data.problems.map((x) => "Unreadable model " + x),
    ];
  const add = (
    r: Partial<Omit<Asset, "members">> & {
      members?: Asset["members"] | number[][];
    } & Pick<Asset, "id" | "label" | "space" | "kind">,
    aliases = "",
  ) => {
    requireThat(!records.has(r.id), "Duplicate record " + r.id);
    r.search = (
      r.label +
      " " +
      r.id +
      " " +
      r.kind +
      " " +
      aliases
    ).toLowerCase();
    records.set(r.id, r as Asset);
    return r as Asset;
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
  for (const t of index.textures) {
    const id = textureId(t.name),
      format = ["RGBA", "YUV", "CI", "IA", "I"][t.fmt] + (4 << t.size);
    const hashes = data.hashes[t.name] || [],
      hd = data.selected?.[t.name];
    add(
      {
        id,
        kind: "texture",
        space: 1,
        label: "Texture " + t.id,
        native: t.id,
        image: t.name,
        category: "Materials",
        w: t.w,
        h: t.h,
        format,
        hashes,
        hd,
        details: t,
      },
      [
        format,
        t.w + "x" + t.h,
        ...hashes,
        hd ? "HD" : "Original",
        "material",
      ].join(" "),
    );
    if (!materials.has(t.id)) materials.set(t.id, []);
    materials.get(t.id)!.push(id);
  }
  for (const p of index.pictures || []) {
    const id = textureId(p.image),
      n = p.native,
      f = p.family;
    const category =
      f === "sprite"
        ? "Sprites"
        : f === "font"
          ? "Fonts"
          : f.startsWith("hud-")
            ? "HUD & menus"
            : /effect|particle|light/.test(f)
              ? "Effects"
              : "Texture storage";
    const label =
      f === "sprite"
        ? "Sprite " + n + " · Frame " + (p.frame + 1)
        : f === "font"
          ? "Glyph " + n + " · " + (p.character ?? String.fromCharCode(n))
          : "Resource " + n + (p.level ? " · Plane " + p.level : "");
    add(
      { ...p, id, label, space: 1, kind: "texture", category, hashes: [] },
      [category, f, p.format, p.w + "x" + p.h].join(" "),
    );
    if (!Array.isArray(data.png) && data.png) data.png[p.image] = true;
    if (p.level != null) {
      for (const material of materials.get(n) || [])
        link(material, id, "Source plane · " + p.level, "shared resource");
      if (p.level) link(textureId("flat-" + n + "-0"), id, "Plane " + p.level);
    }
    if (p.frames && p.format === "RGBA16")
      link(
        id,
        textureId("sprite-" + n + "-" + p.frame + "-I4"),
        "Intensity plane",
      );
  }
  for (const [key, m] of Object.entries(data.items)) {
    const id = "model:" + key;
    const label = m.name === "Unnamed" ? key : m.name;
    add(
      {
        id,
        kind: "model",
        space: 0,
        label,
        key,
        tris: m.tris,
        parts: m.materials.length,
        clips: m.total,
      },
      [m.nameHint, ...(m.aliases || [])].join(" "),
    );
    m.materials.forEach((image, i) => {
      if (image) {
        const texture = records.get(textureId(image));
        if (texture && key.startsWith("04-") && !texture.scenery) {
          texture.scenery = true;
          texture.search += " scenery environment";
        }
        link(id, textureId(image), "Part " + (i + 1), "decoded", { part: i });
      }
    });
    for (const [slot, k] of m.routes.entries()) {
      const match =
        /^bank02_entry_(\d+)_pair_(\d+)(?:_anim_(\d+)|(_preview))?$/.exec(k);
      if (!match) {
        issues.push("Unrecognised clip " + k);
        continue;
      }
      const archive = +match[1],
        pair = +match[2],
        logical = match[3] === undefined ? null : +match[3],
        table =
          logical === null ? null : (m.routeTable ?? Number(key.slice(3, 7)));
      const source =
        table === null || logical === null
          ? undefined
          : index.tables[table]?.[logical];
      const name = motionInfo(key, k);
      const rid = routeId(key, k),
        motion = "motion:" + archive + ":" + pair;
      const events: RouteEvent[] = [];
      if (logical !== null && source?.[0] !== pair)
        issues.push("Unresolved route " + rid);
      if (source?.[0] === pair)
        for (const [time, op, arg] of source[1]) {
          const event: RouteEvent = {
            id: rid + ":event:" + events.length,
            time,
            op,
            arg,
            meaning: opNames[op] || "Unknown operation",
            index: events.length,
          };
          if (op === 9) {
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
            link(rid, sound, "Sound at " + Number(time.toFixed(2)), "decoded", {
              time,
              event: event.index,
            });
          }
          if (op === 105 || op === 106) {
            event.attachments = (index.attachments?.[arg] || []).map(
              ([kind, entry, updater]) => {
                const prop = kind
                  ? "model:09-" + String(entry).padStart(4, "0") + "-00"
                  : null;
                if (prop)
                  link(
                    rid,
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
          id: rid,
          kind: "route",
          space: 0,
          label:
            label +
            " · " +
            (logical ?? "Preview") +
            (name ? " · " + name.name : ""),
          model: key,
          slot,
          key: k,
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
      link(id, rid, "Animation");
      link(rid, motion, "Motion");
    }
  }
  const instruments = new Map<number, AudioInfo[]>();
  for (const [i, a] of index.audio.entries()) {
    if (a.keys) {
      if (!instruments.has(a.instrument)) instruments.set(a.instrument, []);
      instruments.get(a.instrument)!.push(a);
    }
    const stream = a.format === "MP3",
      sequence = a.format === "Sequence";
    const id = stream
      ? "stream:" + a.slot
      : sequence
        ? "sequence:" + a.slot
        : "bank:" + a.instrument + ":" + a.slot;
    add(
      {
        ...a,
        id,
        space: 2,
        kind: stream ? "stream" : sequence ? "sequence" : "bank",
        label: stream
          ? "MP3 stream " + a.slot
          : sequence
            ? "Sequence " +
              a.slot +
              " · " +
              ((sequenceNames as Record<number, string>)[a.slot] || "Unknown")
            : "Instrument " + a.instrument + " · " + a.slot,
        native: i,
      },
      a.format +
        " " +
        (stream
          ? "dialogue"
          : sequence
            ? "music"
            : a.instrument
              ? "instrument"
              : "effect"),
    );
    if (!sequence && !stream) {
      const sample = "sample:" + a.sample;
      if (!records.has(sample))
        add(
          {
            ...a,
            id: sample,
            kind: "sample",
            space: 2,
            label: "Sample " + a.sample.split("-")[1],
          },
          a.format,
        );
      link(id, sample, "Wave sample");
      // sndp_play_sound passes sound - 1 to sndp_alloc_state (US 80017470).
      if (!a.instrument && records.has("sound:" + (a.slot + 1)))
        link(
          "sound:" + (a.slot + 1),
          id,
          "Base effect · instrument 0",
          "decoded",
        );
    }
  }
  // Compact tracks can request MPEG streams through controllers 27/26.
  // These requests are separate from the notes in the instrument preview.
  if (sequenceBank)
    for (const a of index.audio) {
      if (a.format !== "Sequence") continue;
      const id = "sequence:" + a.slot;
      let major = 0;
      try {
        for (const e of schedule(
          sequenceBank.subarray(a.offset, a.offset + a.bytes),
        )) {
          if (e.status !== 11) continue;
          if (e.key === 27) major = e.value!;
          if (e.key === 26)
            link(
              id,
              "stream:" + (major * 100 + e.value!),
              "Stream trigger · " + e.time.toFixed(3) + " s",
              "decoded",
              { event: e.track + "." + e.tick, tick: e.tick, seconds: e.time },
            );
        }
      } catch (error) {
        issues.push(
          id + " · " + (error instanceof Error ? error.message : String(error)),
        );
      }
    }
  for (let n = 0; n < 69; n++) {
    const id = "scene:" + n;
    add({ id, space: 3, kind: "scene", scene: n, label: sceneName(n) });
    for (let s = 0; s < 4; s++) {
      const model = "04-" + String(n).padStart(4, "0") + "-0" + s;
      if (!data.items[model]) continue;
      const row = add(
        {
          id: "initial:" + n + ":" + s,
          kind: "initial",
          space: 3,
          scene: n,
          label: s === 3 ? "Collision · Slot 3" : "Scenery · Slot " + s,
          collisionIncluded: s === 0 || s === 3,
          model,
          index: s,
          position: [0, 0, 0],
        },
        sceneName(n),
      );
      link(id, row.id, "Initial slot");
      link(row.id, "model:" + model, "Model");
    }
  }
  for (const r of index.scenes) {
    const id = r.kind + ":" + r.scene + ":" + r.index;
    const model = r.model ? records.get("model:" + r.model) : null;
    const label =
      (model?.label ||
        (r.kind === "trigger" && r.type === 8
          ? "Possible exit to " + r.mode
          : r.kind === "spriteSlot"
            ? "Sprite slot"
            : r.kind === "sphere"
              ? "Stored scene bound"
              : cap(r.kind))) +
      " · " +
      r.index;
    add(
      { ...r, id, space: 3, label },
      sceneName(r.scene) + " " + (r.model || ""),
    );
    link("scene:" + r.scene, id, "Contains");
    if (r.model)
      link(id, "model:" + r.model, "Model", model ? "decoded" : "unresolved");
    if (r.kind === "trigger" && r.type === 8)
      link(
        id,
        "scene:" + r.mode,
        "Possible exit",
        r.mode! < 69 ? "inferred" : "unresolved",
      );
    if (r.kind === "group")
      for (const [type, idx] of r.members!) {
        const target = (
          { 2: "placement", 3: "sphere" } as Record<number, string>
        )[type];
        if (target)
          link(id, target + ":" + r.scene + ":" + idx, "Member · " + type);
      }
    if (r.kind === "spriteSlot") {
      const frame = textureId("sprite-" + r.sprite + "-0-RGBA16");
      if (records.has(frame)) link(id, frame, "Stored sprite choice");
    }
    if (r.handler) {
      const source = "handler:" + r.handler;
      if (!records.has(source))
        add({
          id: source,
          space: 3,
          kind: "handler",
          label: "Update handler " + r.handler,
          callbacks: r.callbacks,
          handler: r.handler,
        });
      link(id, source, "Shared update handler");
    }
  }
  const bySelector = new Map<string, string[]>();
  for (const r of records.values())
    if (r.selector != null) {
      const k = r.scene + "-" + r.selector;
      if (!bySelector.has(k)) bySelector.set(k, []);
      bySelector.get(k)!.push(r.id);
    }
  for (const row of index.logic || []) {
    const n = row.native;
    const id =
      row.kind === "script"
        ? "script:" + row.scene + ":" + n
        : row.kind + ":" + n;
    add({
      ...row,
      id,
      space: row.kind === "behavior" ? 0 : 3,
      label:
        row.kind === "program"
          ? "Event program " + n
          : row.kind === "behavior"
            ? "Actor behavior · Table " + n
            : "Scene " + row.scene + " · Script " + n,
    });
    if (row.kind === "script") {
      indexDialogue(records.get(id)!, records, link);
      link("scene:" + row.scene, id, "Stored script");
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
        for (const [offset, slot] of row.scriptRequests || []) {
          const via = "script:" + scene + ":" + slot;
          if (!records.has(via)) continue;
          const role =
            "Conditional script " + slot + " @ 0x" + offset.toString(16);
          link(id, via, role, "inferred", { offset });
          for (const e of outgoing.get(via) || []) {
            if (!e.event) continue;
            link(id, e.to, role + " · " + e.role, "inferred", {
              offset,
              via,
              event: via + "." + offset + "." + e.event,
            });
          }
        }
      }
  }
  const seen = new Set<string>();
  for (const r of records.values())
    if (
      r.kind === "route" &&
      r.table != null &&
      records.has("behavior:" + r.table)
    ) {
      const k = r.model + ":" + r.table;
      if (!seen.has(k))
        link("model:" + r.model, "behavior:" + r.table, "Actor control table");
      seen.add(k);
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
      next.every(([id, v]) => drafts.get(id) === v)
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
  for (const r of list)
    if (r.category) categories[r.category] = (categories[r.category] || 0) + 1;
  if (categories.Materials)
    categories.Scenery = list.filter((r) => r.scenery).length;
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
  // IDs and hashes hold short terms by chance, so names come first.
  function namedFirst(matches: Asset[], terms: string[]) {
    const ranked: [Asset[], Asset[], Asset[]] = [[], [], []];
    for (const r of matches) {
      const name = [r.review?.name, r.label].join(" ").toLowerCase();
      const words = name.split(/[^\p{L}\p{N}]+/u);
      const rank = terms.every((t) => words.includes(t))
        ? 0
        : terms.every((t) => name.includes(t))
          ? 1
          : 2;
      ranked[rank].push(r);
    }
    return ranked.flat();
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
      (r) =>
        (space == null || r.space === space) &&
        (!kind || r.kind === kind) &&
        terms.every(
          (t) =>
            r.search.includes(t) ||
            (r.review &&
              [r.review.name, r.review.tags, r.review.description]
                .join(" ")
                .toLowerCase()
                .includes(t)),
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
    const r = get(id);
    if (r.kind === "sound") return records.get(refs(id).outgoing[0]?.to);
    return r;
  }
  const catalog = {
    source: index.source,
    levelFaces: index.level_faces ?? {},
    levelDecals: index.level_decals ?? {},
    pinned: index.pinned ?? {},
    sceneAlpha: index.scene_alpha ?? {},
    pack: data.packId,
    records,
    list,
    categories,
    issues,
    search,
    get,
    refs,
    syncDrafts,
    audioSource,
    instruments,
    data,
  };
  return Object.assign(catalog, { layers: new PackStack(catalog) });
}
