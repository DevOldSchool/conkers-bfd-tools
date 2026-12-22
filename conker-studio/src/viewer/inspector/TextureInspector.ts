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
const localTexture = (part: MeshPart) =>
  reviewState.preview &&
  reviewState.preview.id === viewerState.id &&
  reviewState.preview.part === part.index
    ? reviewState.preview
    : null;
function getLayer(part: MeshPart) {
  if (reviewState.layer === "preview" && localTexture(part)) return "preview";
  if (reviewState.layer === "hd" && part.hd) return "hd";
  return part.original
    ? "original"
    : part.hd
      ? "hd"
      : localTexture(part)
        ? "preview"
        : "original";
}
function visibleImage(part: MeshPart) {
  return { original: part.original, hd: part.hd, preview: localTexture(part) }[
    getLayer(part)
  ];
}
function dimensions(image: ViewerImage | null | undefined) {
  return image ? image.w + " × " + image.h : "Unavailable";
}

function textureInspector() {
  const model = viewerModel(),
    meshPart = selectedTexture(),
    shownImage = visibleImage(meshPart),
    layer = getLayer(meshPart),
    trial = localTexture(meshPart);
  const used =
    meshPart.texture >= 0
      ? allModelIds().filter((id) =>
          modelCatalog.items[id].tex?.includes(meshPart.texture),
        ).length
      : 0;
  return `<aside class="inspector texturePanel" aria-label="Inspector">${inspectorTop()}<div class="mapBody">
  <div class="line"><h2>${meshPart.texture >= 0 ? "Texture " + meshPart.texture : "Vertex colors"}</h2>
  ${viewerButton("part:" + (viewerState.part < 0 ? meshPart.index : -1), viewerState.part < 0 ? "target" : "cube", viewerState.part < 0 ? "Isolate selected part" : "Show whole model", "link", "", viewerState.part < 0 ? "Isolate" : "Whole model")}</div>
  <div class="selectWrap"><select id="partSelect" aria-label="Part to inspect">${model.order.map((item) => `<option value="${item.index}" ${meshPart === item ? "selected" : ""}>${padNumber(item.index + 1)} · ${escapeHtml(modelPartName(model, item))}${item.texture >= 0 ? " · Tex " + item.texture : ""}${item.image && !item.hd ? " · No HD" : ""}</option>`).join("")}</select>${viewerIcon("down", 16)}</div>
  ${
    !meshPart.image && !shownImage
      ? `<section class="empty mapEmpty">${viewerIcon("palette", 25)}<strong>No linked image</strong><p>This part uses vertex colors. Choose another part to inspect an image.</p>${model.order.some((part) => part.image) ? viewerButton("nextImage", "", "Go to a textured part", "soft", "", "Find a texture") : ""}</section>`
      : `
  <div class="mapBlock">
   <div class="mapSources" role="group" aria-label="Texture source">${[["original", "Original", meshPart.original], ["hd", "HD", meshPart.hd], ...(trial ? [["preview", "Preview", trial]] : [])].map(([source, label, image]) => `<button data-do="layer:${source}" ${pressedAttribute(layer === source)} ${!image ? "disabled" : ""}>${label}<small>${dimensions(typeof image === "string" ? undefined : image)}</small></button>`).join("")}</div>
   <div class="mapView ${shownImage ? "" : "mapEmpty"}" tabindex="0" aria-label="Texture preview, use zoom controls to inspect details">
    ${shownImage ? `<canvas id="mapCanvas" role="img" aria-label="Texture ${meshPart.texture}, ${reviewState.channel} channel${reviewState.uv ? ", UV overlay" : ""}"></canvas>` : "Image unavailable"}
   </div>
   <div class="mapToolbar">
    ${viewerButton("mapAlpha", "alpha", "Show alpha channel", "textTool", pressedAttribute(reviewState.channel === "alpha"), "Alpha") + viewerButton("mapUV", "wire", "Show UV triangle outlines", "textTool", pressedAttribute(reviewState.uv), "UV")}
    <div>${viewerButton("mapOut", "minus", "Zoom out of texture", "", reviewState.zoom <= 1 ? "disabled" : "")}<button class="mapFit" data-do="mapFit" aria-label="Fit texture">${reviewState.zoom === 1 ? "Fit" : reviewState.zoom + "×"}</button>${viewerButton("mapIn", "plus", "Zoom into texture", "", reviewState.zoom >= 8 ? "disabled" : "")}</div>
   </div>
  </div>
  ${reviewState.channel === "alpha" || reviewState.uv ? `<div class="mapCaption">${reviewState.channel === "alpha" ? "<span>White is opaque</span>" : ""}${reviewState.uv ? "<span><i></i>UV outlines</span>" : ""}</div>` : ""}
  ${shownImage && meshPart.vertices.some((vertex) => Math.max(vertex[5], vertex[6], vertex[7]) - Math.min(vertex[5], vertex[6], vertex[7]) > 3) ? `<small class="meshNote">${viewerIcon("palette", 16)}<span>Raw image shown here. The mesh adds the tint in 3D.</span></small>` : ""}
  <div class="mapInfo"><h3>RT64 hash</h3><div id="hashBlock" class="hashBlock" aria-live="polite"><small>Checking texture…</small></div>
  <div class="line">${used > 1 ? viewerButton("uses:" + meshPart.texture, "search", "Find models using texture " + meshPart.texture, "link", "", "Used by " + formatNumber(used) + " models") : "<small>Used by this model</small>"}<small>${formatNumber(meshPart.n)} triangles</small></div></div>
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

async function verifiedHashes(part: MeshPart) {
  const hashes = modelCatalog.imageHashes?.[part.image];
  if (!part.original || !Array.isArray(hashes)) return [];
  return hashes.filter((hash) => /^[a-f0-9]{16}$/i.test(hash));
}
async function showHashes(part: MeshPart) {
  const panel = $("#hashBlock");
  if (!panel) return;
  const hashes = await verifiedHashes(part);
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
        (hash) =>
          `<div class="hashLine">${modelCatalog.selected?.[part.image] === hash ? "<small>Used</small>" : ""}<input type="text" readonly value="${hash}" aria-label="RT64 hash ${hash}">${viewerButton("hash:" + hash, "copy", "Copy RT64 hash " + hash)}</div>`,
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
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {}
    if (!copied) {
      showNotice("Hash selected. Copy it with your keyboard.");
      return;
    }
  }
  const button = field.nextElementSibling;
  button!.innerHTML = viewerIcon("check");
  setTimeout(() => (button!.innerHTML = viewerIcon("copy")), 1500);
  showNotice("RT64 hash copied.");
}
function fitMapCanvas(canvas: ViewerCanvas, image: ViewerImage) {
  const box = canvas.parentElement!;
  const scale =
    Math.min(
      (box.clientWidth - 16) / image.w,
      (box.clientHeight - 16) / image.h,
    ) * reviewState.zoom;
  const width = image.w * scale,
    height = image.h * scale;
  if (scale > 0) {
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
  }
  return { w: width, h: height };
}
function drawTextureMap() {
  const panel = $(".texturePanel");
  if (!panel) return;
  const part = selectedTexture();
  showHashes(part);
  const canvas = $("#mapCanvas");
  if (!canvas) return;
  const image = visibleImage(part);
  if (!image) return;
  const box = canvas.parentElement!;
  const { w: width, h: height } = fitMapCanvas(canvas, image);
  if (width <= 0 || height <= 0) return;
  const dpr = Math.min(2, 4096 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  const ctx = canvas.getContext("2d")!,
    source = document.createElement("canvas"),
    layer = source.getContext("2d")!;
  source.width = image.w;
  source.height = image.h;
  if (reviewState.channel === "alpha") {
    const mask = layer.createImageData(image.w, image.h);
    for (let i = 0; i < mask.data.length; i += 4) {
      mask.data[i] = mask.data[i + 1] = mask.data[i + 2] = image.data[i + 3];
      mask.data[i + 3] = 255;
    }
    layer.putImageData(mask, 0, 0);
  } else layer.putImageData(new ImageData(image.data, image.w, image.h), 0, 0);
  ctx.imageSmoothingEnabled = false;
  if (image.flip) {
    ctx.save();
    ctx.translate(0, canvas.height);
    ctx.scale(1, -1);
  }
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  if (image.flip) ctx.restore();
  if (reviewState.uv) {
    ctx.beginPath();
    const ids = part.indices;
    for (let corner = 0; corner < ids.length; corner += 3) {
      const triangle = [0, 1, 2].map((j) => part.vertices[ids[corner + j]]);
      const tiles = (axis: number) => {
        const coordinates = triangle.map((vertex) => vertex[axis + 3]);
        if (part.wrap[axis] === 33071) return [0];
        const low = Math.floor(Math.min(...coordinates)),
          high = Math.floor(Math.max(...coordinates));
        return Array.from(
          { length: Math.min(6, high - low + 1) },
          (_, i) => low + i,
        );
      };
      const wrappedCoordinate = (value: number, axis: number, tile: number) =>
        part.wrap[axis] === 33648 && Math.abs(tile % 2) === 1
          ? 1 - (value - tile)
          : value - tile;
      for (const tileU of tiles(0))
        for (const tileV of tiles(1)) {
          for (let j = 0; j < 3; j++) {
            const vertex = triangle[j];
            ctx[j ? "lineTo" : "moveTo"](
              wrappedCoordinate(vertex[3], 0, tileU) * canvas.width,
              wrappedCoordinate(vertex[4], 1, tileV) * canvas.height,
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
function fileError(message: string) {
  const element = $(".fileError");
  if (!element) {
    showNotice(message);
    return;
  }
  element.textContent = message;
  element.hidden = false;
}
async function previewPNG(file: File, demo = false) {
  if (!file || !viewerState.model) return;
  const part = selectedTexture(),
    model = viewerModel(),
    request = ++imageRequest;
  let url;
  try {
    if (!part.image) throw Error("Select a part with a linked image first.");
    if (file.size > 16777216) throw Error("Choose a PNG smaller than 16 MB.");
    const bytes = new Uint8Array(await file.slice(0, 24).arrayBuffer());
    if (
      bytes.length !== 24 ||
      [137, 80, 78, 71, 13, 10, 26, 10].some((byte, i) => bytes[i] !== byte) ||
      String.fromCharCode(...bytes.slice(12, 16)) !== "IHDR"
    )
      throw Error("Choose a valid PNG file.");
    const view = new DataView(bytes.buffer),
      width = view.getUint32(16),
      height = view.getUint32(20);
    if (
      !width ||
      !height ||
      width > 4096 ||
      height > 4096 ||
      width * height > 8388608
    )
      throw Error("Use a PNG up to 8 megapixels and 4,096 pixels per side.");
    const element = new Image();
    element.src = url = URL.createObjectURL(
      new Blob([file], { type: "image/png" }),
    );
    await element.decode().catch(() => {
      throw Error("Could not read this PNG. Try another file.");
    });
    if (element.naturalWidth !== width || element.naturalHeight !== height)
      throw Error("The PNG size could not be verified.");
    if (
      model !== viewerState.model ||
      request !== imageRequest ||
      part !== selectedTexture()
    )
      return;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(element, 0, 0);
    reviewState.preview = {
      demo,
      id: viewerState.id,
      part: part.index,
      name: clean(file.name, 150),
      w: width,
      h: height,
      data: ctx.getImageData(0, 0, width, height).data,
      flip: true,
    };
    reviewState.tab = "texture";
    reviewState.layer = "preview";
    reviewState.channel = "color";
    reviewState.zoom = 1;
    viewerState.hd = true;
    viewerState.untextured = false;
    refreshPreview();
    if (part.original && part.original.w * height !== part.original.h * width)
      fileError(
        "Different aspect ratio. The preview stretches to fit the original UVs.",
      );
    else if (!demo)
      showNotice("Temporary PNG applied to part " + (part.index + 1) + ".");
  } catch (error) {
    if (request === imageRequest && model === viewerState.model)
      fileError(
        error instanceof Error ? error.message : "Could not read this PNG.",
      );
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}
function applyPreview(options: RenderOptions, style: string) {
  const trial = reviewState.preview;
  if (!trial || trial.id !== viewerState.id || viewerState.page === "gallery")
    return;
  if (
    style === "preview" ||
    (!style && reviewState.layer === "preview" && !viewerState.untextured)
  ) {
    options.preview = trial;
    options.hd = true;
  }
}

function selectTexture(index: number) {
  if (!viewerModel().parts[index]) return;
  reviewState.tex = index;
  reviewState.zoom = 1;
  reviewState.layer = localTexture(viewerModel().parts[index])
    ? "preview"
    : viewerState.hd
      ? "hd"
      : "original";
  if (viewerState.part >= 0 && viewerState.part !== index)
    selectModelPart(index, true);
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
