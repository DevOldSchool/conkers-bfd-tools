import { modelPartName } from "../catalog/modelLabels.ts";
import { allModelIds } from "../catalog/modelSearch.ts";
import { selectModelPart } from "../catalog/modelSelection.ts";
import { clean, reviewState } from "../reviews/reviewState.ts";
import { refreshPreview } from "../shell/workspaceActions.ts";
import { modelCatalog } from "../state/viewerCatalog.ts";
import { viewerModel, viewerState } from "../state/viewerState.ts";
import { viewerIcon } from "../ui/ViewerIcon.ts";
import { showNotice } from "../ui/ViewerNotice.ts";
import {
  $,
  escapeHtml,
  formatNumber,
  padNumber,
  pressedAttribute,
  viewerButton,
} from "../ui/viewerControls.ts";
import type {
  MeshPart,
  RenderOptions,
  ViewerCanvas,
  ViewerImage,
} from "../viewerTypes.ts";
import { toggle } from "./ModelInspector.ts";
import { inspectorTop } from "./PartInspector.ts";

let imageRequest = 0;
export function cancelTexturePreview() {
  imageRequest++;
}

function selectedTexture() {
  return (
    viewerModel().parts[
      viewerState.part >= 0 ? viewerState.part : reviewState.tex
    ] || viewerModel().order[0]
  );
}
const localTexture = (p: MeshPart) =>
  reviewState.preview &&
  reviewState.preview.id === viewerState.id &&
  reviewState.preview.part === p.index
    ? reviewState.preview
    : null;
function getLayer(p: MeshPart) {
  if (reviewState.layer === "preview" && localTexture(p)) return "preview";
  if (reviewState.layer === "hd" && p.hd) return "hd";
  return p.original
    ? "original"
    : p.hd
      ? "hd"
      : localTexture(p)
        ? "preview"
        : "original";
}
function visibleImage(p: MeshPart) {
  return { original: p.original, hd: p.hd, preview: localTexture(p) }[
    getLayer(p)
  ];
}
function dimensions(pic: ViewerImage | null | undefined) {
  return pic ? pic.w + " × " + pic.h : "Unavailable";
}

function textureInspector() {
  const m = viewerModel(),
    p = selectedTexture(),
    pic = visibleImage(p),
    layer = getLayer(p),
    trial = localTexture(p);
  const used =
    p.texture >= 0
      ? allModelIds().filter((id) =>
          modelCatalog.items[id].tex?.includes(p.texture),
        ).length
      : 0;
  return `<aside class="inspector texturePanel" aria-label="Inspector">${inspectorTop()}<div class="mapBody">
  <div class="line"><h2>${p.texture >= 0 ? "Texture " + p.texture : "Vertex colors"}</h2>
  ${viewerButton("part:" + (viewerState.part < 0 ? p.index : -1), viewerState.part < 0 ? "target" : "cube", viewerState.part < 0 ? "Isolate selected part" : "Show whole model", "link", "", viewerState.part < 0 ? "Isolate" : "Whole model")}</div>
  <div class="selectWrap"><select id="partSelect" aria-label="Part to inspect">${m.order.map((t) => `<option value="${t.index}" ${p === t ? "selected" : ""}>${padNumber(t.index + 1)} · ${escapeHtml(modelPartName(m, t))}${t.texture >= 0 ? " · Tex " + t.texture : ""}${t.image && !t.hd ? " · No HD" : ""}</option>`).join("")}</select>${viewerIcon("down", 16)}</div>
  ${
    !p.image && !pic
      ? `<section class="empty mapEmpty">${viewerIcon("palette", 25)}<strong>No linked image</strong><p>This part uses vertex colors. Choose another part to inspect an image.</p>${m.order.some((t) => t.image) ? viewerButton("nextImage", "", "Go to a textured part", "soft", "", "Find a texture") : ""}</section>`
      : `
  <div class="mapBlock">
   <div class="mapSources" role="group" aria-label="Texture source">${[["original", "Original", p.original], ["hd", "HD", p.hd], ...(trial ? [["preview", "Preview", trial]] : [])].map(([k, label, im]) => `<button data-do="layer:${k}" ${pressedAttribute(layer === k)} ${!im ? "disabled" : ""}>${label}<small>${dimensions(typeof im === "string" ? undefined : im)}</small></button>`).join("")}</div>
   <div class="mapView ${pic ? "" : "mapEmpty"}" tabindex="0" aria-label="Texture preview, use zoom controls to inspect details">
    ${pic ? `<canvas id="mapCanvas" role="img" aria-label="Texture ${p.texture}, ${reviewState.channel} channel${reviewState.uv ? ", UV overlay" : ""}"></canvas>` : "Image unavailable"}
   </div>
   <div class="mapToolbar">
    ${viewerButton("mapAlpha", "alpha", "Show alpha channel", "textTool", pressedAttribute(reviewState.channel === "alpha"), "Alpha") + viewerButton("mapUV", "wire", "Show UV triangle outlines", "textTool", pressedAttribute(reviewState.uv), "UV")}
    <div>${viewerButton("mapOut", "minus", "Zoom out of texture", "", reviewState.zoom <= 1 ? "disabled" : "")}<button class="mapFit" data-do="mapFit" aria-label="Fit texture">${reviewState.zoom === 1 ? "Fit" : reviewState.zoom + "×"}</button>${viewerButton("mapIn", "plus", "Zoom into texture", "", reviewState.zoom >= 8 ? "disabled" : "")}</div>
   </div>
  </div>
  ${reviewState.channel === "alpha" || reviewState.uv ? `<div class="mapCaption">${reviewState.channel === "alpha" ? "<span>White is opaque</span>" : ""}${reviewState.uv ? "<span><i></i>UV outlines</span>" : ""}</div>` : ""}
  ${pic && p.vertices.some((v) => Math.max(v[5], v[6], v[7]) - Math.min(v[5], v[6], v[7]) > 3) ? `<small class="meshNote">${viewerIcon("palette", 16)}<span>Raw image shown here. The mesh adds the tint in 3D.</span></small>` : ""}
  <div class="mapInfo"><h3>RT64 hash</h3><div id="hashBlock" class="hashBlock" aria-live="polite"><small>Checking texture…</small></div>
  <div class="line">${used > 1 ? viewerButton("uses:" + p.texture, "search", "Find models using texture " + p.texture, "link", "", "Used by " + formatNumber(used) + " models") : "<small>Used by this model</small>"}<small>${formatNumber(p.n)} triangles</small></div></div>
  <section class="dropSection">
   <div class="line"><h3>Replacement preview</h3>${trial ? viewerButton("clearPNG", "trash", "Remove temporary PNG", "link", "", "Remove") : ""}</div>
   ${
     trial
       ? `<div class="trialRow"><span class="trialName"><strong>${escapeHtml(trial.name)}</strong><small>${dimensions(trial)} · In memory</small></span>${viewerButton("browsePNG", "upload", "Choose a different PNG", "soft", "", "Change")}</div>
    <div class="line orient">${toggle("flipPNG", "Flip vertically", trial.flip, "swap") + viewerButton("comparePNG", "compare", "Compare original and preview", "soft", "", "Compare")}</div>`
       : `<button class="dropArea" data-do="browsePNG">${viewerIcon("upload", 22)}<span>Drop a PNG or <b>browse</b><small>Preview on this part only</small></span></button>`
   }
   <small>${trial ? (trial.demo ? "Sample HD pack image. The library is unchanged." : "Temporary image. Changing models clears it.") : "Pack images flip vertically for model UVs."}</small>
   <p role="alert" class="fileError" hidden></p>
  </section>`
  }
 </div></aside>`;
}

async function verifiedHashes(p: MeshPart) {
  const hashes = modelCatalog.imageHashes?.[p.image];
  if (!p.original || !Array.isArray(hashes)) return [];
  return hashes.filter((x) => /^[a-f0-9]{16}$/i.test(x));
}
async function showHashes(p: MeshPart) {
  const panel = $("#hashBlock");
  if (!panel) return;
  const hashes = await verifiedHashes(p);
  if (!panel.isConnected) return;
  if (!hashes.length) {
    panel.innerHTML =
      "<small>No matching replacement in the selected pack.</small>";
    return;
  }
  panel.innerHTML =
    (hashes.length > 1
      ? `<small>${hashes.length} matching hashes. Check the target before replacing.</small>`
      : "") +
    hashes
      .map(
        (h) =>
          `<div class="hashLine">${modelCatalog.selected?.[p.image] === h ? "<small>Used</small>" : ""}<input type="text" readonly value="${h}" aria-label="RT64 hash ${h}">${viewerButton("hash:" + h, "copy", "Copy RT64 hash " + h)}</div>`,
      )
      .join("");
}
async function copyHash(hash: string) {
  if (!/^[\da-f]{16}$/i.test(hash)) return;
  const field = $('.hashLine input[value="' + hash + '"]') as HTMLInputElement;
  if (!field) return;
  try {
    await navigator.clipboard.writeText(hash);
  } catch {
    field.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {}
    if (!ok) {
      showNotice("Hash selected. Copy it with your keyboard.");
      return;
    }
  }
  const button = field.nextElementSibling;
  button!.innerHTML = viewerIcon("check");
  setTimeout(() => (button!.innerHTML = viewerIcon("copy")), 1500);
  showNotice("RT64 hash copied.");
}
function fitMapCanvas(c: ViewerCanvas, pic: ViewerImage) {
  const box = c.parentElement!;
  const scale =
    Math.min((box.clientWidth - 16) / pic.w, (box.clientHeight - 16) / pic.h) *
    reviewState.zoom;
  const w = pic.w * scale,
    h = pic.h * scale;
  if (scale > 0) {
    c.style.width = w + "px";
    c.style.height = h + "px";
  }
  return { w, h };
}
function drawTextureMap() {
  const panel = $(".texturePanel");
  if (!panel) return;
  const p = selectedTexture();
  showHashes(p);
  const c = $("#mapCanvas");
  if (!c) return;
  const pic = visibleImage(p);
  if (!pic) return;
  const box = c.parentElement!;
  const { w, h } = fitMapCanvas(c, pic);
  if (w <= 0 || h <= 0) return;
  const dpr = Math.min(2, 4096 / Math.max(w, h));
  c.width = Math.max(1, Math.round(w * dpr));
  c.height = Math.max(1, Math.round(h * dpr));
  const ctx = c.getContext("2d")!,
    tmp = document.createElement("canvas"),
    layer = tmp.getContext("2d")!;
  tmp.width = pic.w;
  tmp.height = pic.h;
  if (reviewState.channel === "alpha") {
    const mask = layer.createImageData(pic.w, pic.h);
    for (let i = 0; i < mask.data.length; i += 4) {
      mask.data[i] = mask.data[i + 1] = mask.data[i + 2] = pic.data[i + 3];
      mask.data[i + 3] = 255;
    }
    layer.putImageData(mask, 0, 0);
  } else layer.putImageData(new ImageData(pic.data, pic.w, pic.h), 0, 0);
  ctx.imageSmoothingEnabled = false;
  if (pic.flip) {
    ctx.save();
    ctx.translate(0, c.height);
    ctx.scale(1, -1);
  }
  ctx.drawImage(tmp, 0, 0, c.width, c.height);
  if (pic.flip) ctx.restore();
  if (reviewState.uv) {
    ctx.beginPath();
    const ids = p.indices;
    for (let k = 0; k < ids.length; k += 3) {
      const triangle = [0, 1, 2].map((j) => p.vertices[ids[k + j]]);
      const tiles = (axis: number) => {
        const coords = triangle.map((v) => v[axis + 3]);
        if (p.wrap[axis] === 33071) return [0];
        const low = Math.floor(Math.min(...coords)),
          high = Math.floor(Math.max(...coords));
        return Array.from(
          { length: Math.min(6, high - low + 1) },
          (_, i) => low + i,
        );
      };
      const coord = (v: number, i: number, t: number) =>
        p.wrap[i] === 33648 && Math.abs(t % 2) === 1 ? 1 - (v - t) : v - t;
      for (const u of tiles(0))
        for (const v of tiles(1)) {
          for (let j = 0; j < 3; j++) {
            const t = triangle[j];
            ctx[j ? "lineTo" : "moveTo"](
              coord(t[3], 0, u) * c.width,
              coord(t[4], 1, v) * c.height,
            );
          }
          ctx.closePath();
        }
    }
    ctx.lineWidth = dpr * 1.9;
    ctx.strokeStyle = "rgba(2,22,33,.78)";
    ctx.stroke();
    ctx.lineWidth = dpr * 0.95;
    ctx.strokeStyle = "#59ecff";
    ctx.stroke();
  }
  if (reviewState.zoom > 1 && box.dataset.z !== String(reviewState.zoom)) {
    box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
    box.scrollTop = (box.scrollHeight - box.clientHeight) / 2;
  }
  box.dataset.z = String(reviewState.zoom);
}
function fileError(msg: string) {
  const el = $(".fileError");
  if (!el) {
    showNotice(msg);
    return;
  }
  el.textContent = msg;
  el.hidden = false;
}
async function previewPNG(file: File, demo = false) {
  if (!file || !viewerState.model) return;
  const p = selectedTexture(),
    m = viewerModel(),
    request = ++imageRequest;
  let url;
  try {
    if (!p.image) throw Error("Select a part with a linked image first.");
    if (file.size > 16777216) throw Error("Choose a PNG smaller than 16 MB.");
    const bytes = new Uint8Array(await file.slice(0, 24).arrayBuffer());
    if (
      bytes.length !== 24 ||
      [137, 80, 78, 71, 13, 10, 26, 10].some((v, i) => bytes[i] !== v) ||
      String.fromCharCode(...bytes.slice(12, 16)) !== "IHDR"
    )
      throw Error("Choose a valid PNG file.");
    const d = new DataView(bytes.buffer),
      w = d.getUint32(16),
      h = d.getUint32(20);
    if (!w || !h || w > 4096 || h > 4096 || w * h > 8388608)
      throw Error("Use a PNG up to 8 megapixels and 4,096 pixels per side.");
    const im = new Image();
    im.src = url = URL.createObjectURL(new Blob([file], { type: "image/png" }));
    await im.decode().catch(() => {
      throw Error("Could not read this PNG. Try another file.");
    });
    if (im.naturalWidth !== w || im.naturalHeight !== h)
      throw Error("The PNG size could not be verified.");
    if (
      m !== viewerState.model ||
      request !== imageRequest ||
      p !== selectedTexture()
    )
      return;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(im, 0, 0);
    reviewState.preview = {
      demo,
      id: viewerState.id,
      part: p.index,
      name: clean(file.name, 150),
      w,
      h,
      data: ctx.getImageData(0, 0, w, h).data,
      flip: true,
    };
    reviewState.tab = "texture";
    reviewState.layer = "preview";
    reviewState.channel = "color";
    reviewState.zoom = 1;
    viewerState.hd = true;
    viewerState.untextured = false;
    refreshPreview();
    if (p.original && p.original.w * h !== p.original.h * w)
      fileError(
        "Different aspect ratio. The preview stretches to fit the original UVs.",
      );
    else if (!demo)
      showNotice("Temporary PNG applied to part " + (p.index + 1) + ".");
  } catch (e) {
    if (request === imageRequest && m === viewerState.model)
      fileError(e instanceof Error ? e.message : "Could not read this PNG.");
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}
function applyPreview(opt: RenderOptions, style: string) {
  const trial = reviewState.preview;
  if (!trial || trial.id !== viewerState.id || viewerState.page === "gallery")
    return;
  if (
    style === "preview" ||
    (!style && reviewState.layer === "preview" && !viewerState.untextured)
  ) {
    opt.preview = trial;
    opt.hd = true;
  }
}

function selectTexture(n: number) {
  if (!viewerModel().parts[n]) return;
  reviewState.tex = n;
  reviewState.zoom = 1;
  reviewState.layer = localTexture(viewerModel().parts[n])
    ? "preview"
    : viewerState.hd
      ? "hd"
      : "original";
  if (viewerState.part >= 0 && viewerState.part !== n) selectModelPart(n, true);
  refreshPreview();
}

export {
  localTexture,
  dimensions,
  textureInspector,
  drawTextureMap,
  selectTexture,
  copyHash,
  previewPNG,
  fileError,
  applyPreview,
  visibleImage,
  selectedTexture,
  fitMapCanvas,
};
