import { defaultClipName, modelLabel } from "../catalog/modelLabels.ts";
import {
  motionHint,
  motionQuery,
  motionSearch,
} from "../playback/motionSearch.ts";
import { readViewerJson } from "../rendering/modelLoader.ts";
import { clipReviewKey, reviewSearchText } from "../reviews/reviewState.ts";
import { viewerState } from "../state/viewerState.ts";
import type {
  ModelCatalogItem,
  ModelRoutes,
  SharedMotion,
  SharedMotionRows,
  ViewerCatalog,
} from "../viewerTypes.ts";

// rec.clips holds physical file references. The model's clips array holds
// logical route IDs. A file may appear several times on a single character.
function sharedMotionFiles(
  items: Record<string, Pick<ModelCatalogItem, "clips">>,
) {
  const groups = new Map<string, Map<string, number[]>>();
  for (const [id, rec] of Object.entries(items)) {
    rec.clips.forEach((file, n) => {
      if (!groups.has(file)) groups.set(file, new Map());
      const targets = groups.get(file)!;
      if (!targets.has(id)) targets.set(id, []);
      targets.get(id)!.push(n);
    });
  }
  for (const [file, targets] of groups)
    if (targets.size < 2) groups.delete(file);
  return groups;
}

function parseClipSource(key: string) {
  const parts =
    /^bank02_entry_(\d+)_pair_(\d+)(?:_anim_(\d+)|(_preview))?$/.exec(key);
  if (!parts) return null;
  const [, archive, pair, logical, preview] = parts;
  return { archive, pair, logical, preview: !!preview };
}

// Only the models sharing a track need their route keys read. Keep just
// those keys, never the meshes, texture data or decoded tracks.
async function indexSharedMotions<
  T extends Pick<ModelCatalogItem, "clips" | "routeTable">,
>(
  items: Record<string, T>,
  files: ReturnType<typeof sharedMotionFiles>,
  load: (
    id: string,
    rec: T,
  ) => Promise<Pick<ModelRoutes, "clips">> | Pick<ModelRoutes, "clips">,
) {
  const ids = new Set<string>();
  for (const targets of files.values())
    for (const id of targets.keys()) ids.add(id);
  const models = new Map(
    await Promise.all(
      Array.from(ids, async (id) => {
        const { clips } = await load(id, items[id]);
        return [id, { id, clips }] as const;
      }),
    ),
  );
  const groups = new Map<string, SharedMotion>();
  for (const [file, targets] of files) {
    const group: SharedMotion = { file, characters: [], playable: 0 };
    for (const [id, indexes] of targets) {
      const m = models.get(id)!;
      const routes = indexes.map((n) => {
        const key = m.clips[n],
          src = parseClipSource(key);
        if (
          !src ||
          (group.archive != null &&
            (src.archive !== group.archive || src.pair !== group.pair))
        )
          throw Error("Mismatched shared clip");
        group.archive = src.archive;
        group.pair = src.pair;
        return { m, n, key, ...src };
      });
      const preview = routes.every((r) => r.preview);
      if (!preview) group.playable++;
      const table = preview ? null : (items[id].routeTable ?? null);
      group.characters.push({ id, routes, preview, table });
    }
    group.characters.sort((a, b) => Number(a.preview) - Number(b.preview));
    groups.set(file, group);
  }
  return groups;
}

const sharedLibraries = new WeakMap<
  ViewerCatalog,
  {
    files: ReturnType<typeof sharedMotionFiles>;
    groups?: Map<string, SharedMotion>;
    rows?: SharedMotionRows | null;
    pending?: ReturnType<typeof indexSharedMotions> | null;
  }
>();
function sharedLibrary(lib: ViewerCatalog) {
  if (!sharedLibraries.has(lib))
    sharedLibraries.set(lib, { files: sharedMotionFiles(lib.items) });
  return sharedLibraries.get(lib)!;
}

function sharedMotionIndex(lib: ViewerCatalog) {
  const state = sharedLibrary(lib);
  if (!state.pending) {
    state.pending = indexSharedMotions(
      lib.items,
      state.files,
      (_id: string, rec: ModelCatalogItem) =>
        viewerState.model?.rec === rec
          ? viewerState.model
          : readViewerJson(rec.model),
    )
      .then((groups) => (state.groups = groups))
      .catch((err) => {
        state.pending = null;
        throw err;
      });
  }
  return state.pending;
}

function clipSearchText(m: ModelRoutes, n: number) {
  const key = m.clips[n];
  return [
    defaultClipName(m, n),
    key,
    key.replaceAll("_", " "),
    motionSearch(m, n),
    reviewSearchText(clipReviewKey(m, n)),
    motionHint(m, n),
  ]
    .join(" ")
    .toLowerCase();
}

// Search each alias independently, then group. A label on one route must
// never match a logical ID on a different route into the same motion.
function sharedSearchRows(groups: Map<string, SharedMotion>) {
  return Array.from(groups.values(), (group) => {
    const aliases = [];
    for (const { id, routes, table } of group.characters) {
      const model = modelLabel(id).toLowerCase();
      for (const r of routes)
        aliases.push({
          route: r,
          table,
          text: model + " " + clipSearchText(r.m, r.n),
        });
    }
    return { group, aliases };
  });
}

function searchShared(rows: SharedMotionRows, query: string) {
  const archives: number[] = [],
    tables: number[] = [];
  const match = motionQuery(
    query.replace(
      /\b(archive|table)\s+(\d+)\b/gi,
      (_: string, field: string, n: number) => {
        (field.toLowerCase() === "archive" ? archives : tables).push(Number(n));
        return " ";
      },
    ),
  );
  const hits = [];
  for (const { group, aliases } of rows) {
    if (!archives.every((n) => n === Number(group.archive))) continue;
    const hit = aliases.find(
      ({ route, text, table }) =>
        tables.every((n) => n === table) && match(route.key, text),
    );
    if (hit) hits.push({ group, route: hit.route });
  }
  return hits;
}

export {
  parseClipSource,
  searchShared,
  clipSearchText,
  sharedLibrary,
  sharedMotionIndex,
  sharedSearchRows,
  sharedLibraries,
  sharedMotionFiles,
  indexSharedMotions,
};
