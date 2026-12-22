import type {
  MeshPart,
  MeshGroup,
  RenderOptions,
  CameraProjection,
} from "../viewer/viewerTypes.ts";
import * as THREE from "three";
type Options = RenderOptions & { proj: CameraProjection };
const vertexShader = `
attribute vec3 tint,edge;
#ifdef MIXED_CULL
attribute float cull;
varying float cullFace;
#endif
varying vec3 col,bary,pos;
varying vec2 tc;
void main(){
 vec4 v=modelViewMatrix*vec4(position,1.);
 gl_Position=projectionMatrix*v;
 #ifdef MIXED_CULL
 cullFace=cull;
 #endif
 pos=v.xyz;col=tint;tc=uv;bary=edge;
}`;
const fragmentShader = `
uniform sampler2D pic;
#ifdef MIXED_CULL
uniform bool autoCull;
varying float cullFace;
#endif
uniform bool textured,plain,wire,hover,tintBack,flip;
uniform int mode;
uniform float opacity;
varying vec3 col,bary,pos;
varying vec2 tc;
void main(){
 vec3 normal=normalize(cross(dFdx(pos),dFdy(pos)));
 float light=abs(dot(normal,vec3(.35,-.58,.74)));
 vec3 dist=bary/max(fwidth(bary),vec3(.000001));
 vec4 texel=textured?texture2D(pic,vec2(tc.x,flip?1.-tc.y:tc.y)):vec4(1.);
 bool cut=!plain&&texel.a<.5;
 #ifdef MIXED_CULL
 if(autoCull&&cullFace>.5&&!gl_FrontFacing)discard;
 #endif
 if(cut&&mode==0)discard;
 vec3 rgb=plain?vec3(.804,.847,.878)*(.52+.51*light):col*texel.rgb*(.76+.28*light);
 if(tintBack&&!gl_FrontFacing)rgb=vec3(.76,.51,1.);
 if(cut&&mode==2)rgb=vec3(1.,.267,.353);
 if(hover)rgb=mix(rgb,vec3(1.,.58,.25),.37);
 if(wire&&min(dist.x,min(dist.y,dist.z))<.72)rgb=plain?vec3(.07,.286,.39):vec3(.33,.87,1.);
 gl_FragColor=vec4(rgb,opacity);
}`;
const wrap = (mode: number) =>
  mode === 10497
    ? THREE.RepeatWrapping
    : mode === 33648
      ? THREE.MirroredRepeatWrapping
      : THREE.ClampToEdgeWrapping;
function create({ part, points }: MeshGroup) {
  const geometry = new THREE.BufferGeometry();
  for (const [name, size] of [
    ["position", 3],
    ["uv", 2],
    ["tint", 3],
    ["edge", 3],
  ] as const)
    geometry.setAttribute(
      name,
      new THREE.BufferAttribute(
        new Float32Array(part.indices.length * size),
        size,
      ),
    );
  part.indices.forEach((vertexIndex, i) => {
    const point = points[vertexIndex];
    geometry.attributes.uv.setXY(i, point[3], point[4]);
    geometry.attributes.tint.setXYZ(
      i,
      point[5] / 255,
      point[6] / 255,
      point[7] / 255,
    );
    geometry.attributes.edge.array[3 * i + (i % 3)] = 1;
  });
  // Most parts can use fixed-function culling. Mixed spans keep their
  // draw order and part ID by marking all three corners of each triangle.
  const flags = part.cullBack;
  if (typeof flags === "string") {
    const cull = new Uint8Array(part.indices.length);
    for (let i = 0; i < flags.length; i++)
      if (flags[i] === "B") cull.fill(1, 3 * i, 3 * i + 3);
    geometry.setAttribute("cull", new THREE.BufferAttribute(cull, 1));
  }
  const material = new THREE.ShaderMaterial({
    defines: typeof flags === "string" ? { MIXED_CULL: 1 } : {},
    vertexShader,
    fragmentShader,
    side: THREE.DoubleSide,
    uniforms: Object.fromEntries(
      "pic textured plain wire hover tintBack autoCull flip mode opacity"
        .split(" ")
        .map((name) => [name, { value: null }]),
    ),
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}
class Pane {
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  scene = new THREE.Scene();
  camera = new THREE.Camera();
  meshes = new Map<MeshPart, ReturnType<typeof create>>();
  get timer() {
    return !!this.renderer
      .getContext()
      .getExtension("EXT_disjoint_timer_query_webgl2");
  }
  draw(slot: HTMLCanvasElement, groups: MeshGroup[], options: Options) {
    const {
      w: width,
      h: height,
      mat: viewRotation,
      origin,
      scale,
      distance,
      originX,
      originY,
      perspective,
    } = options.proj;
    const canvas = this.renderer.domElement;
    if (canvas !== slot) {
      for (const attribute of Array.from(canvas.attributes))
        canvas.removeAttribute(attribute.name);
      for (const attribute of Array.from(slot.attributes))
        canvas.setAttribute(attribute.name, attribute.value);
      slot.replaceWith(canvas);
    }
    if (
      this.renderer.getSize(new THREE.Vector2()).x !== width ||
      this.renderer.getSize(new THREE.Vector2()).y !== height ||
      canvas !== slot
    )
      this.renderer.setSize(width, height, false);
    const camera = this.camera;
    camera.matrixAutoUpdate = false;
    const viewMatrix = new THREE.Matrix4()
      .fromArray([...viewRotation, 0, 0, 0, 1])
      .transpose()
      .multiply(
        new THREE.Matrix4().makeTranslation(-origin[0], -origin[1], -origin[2]),
      );
    if (perspective) viewMatrix.elements[14] -= distance;
    camera.matrix.copy(viewMatrix).invert();
    camera.matrixWorldNeedsUpdate = true;
    // Match the padded viewport, including the shared pan offset in Compare.
    const near = distance * 0.015,
      unitsPerPixel = (perspective ? 0.015 : 1) / scale;
    const bounds = [
      -originX * unitsPerPixel,
      (width - originX) * unitsPerPixel,
      originY * unitsPerPixel,
      (originY - height) * unitsPerPixel,
    ] as const;
    if (perspective)
      camera.projectionMatrix.makePerspective(...bounds, near, distance * 1000);
    else
      camera.projectionMatrix.makeOrthographic(
        ...bounds,
        -1e5 / scale,
        1e5 / scale,
      );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    const active = new Set(groups.map((group) => group.part));
    for (const [part, mesh] of this.meshes)
      if (!active.has(part)) {
        mesh.material.uniforms.pic.value?.dispose();
        mesh.geometry.dispose();
        mesh.material.dispose();
        this.scene.remove(mesh);
        this.meshes.delete(part);
      }
    for (const group of groups) {
      const { part, points, ghost } = group;
      let mesh = this.meshes.get(part);
      if (!mesh) {
        mesh = create(group);
        this.meshes.set(part, mesh);
        this.scene.add(mesh);
      }
      const positions = mesh.geometry.attributes.position;
      part.indices.forEach((vertexIndex, i) => {
        const point = points[vertexIndex];
        positions.setXYZ(i, point[0], point[1], point[2]);
      });
      positions.needsUpdate = true;
      const material = mesh.material,
        uniforms = material.uniforms;
      const image =
        options.preview?.part === part.index
          ? options.preview
          : options.project?.get(part.image) ||
            (options.hd && part.hd) ||
            part.original;
      if (mesh.userData.image !== image) {
        uniforms.pic.value?.dispose();
        uniforms.pic.value = null;
        mesh.userData.image = image;
        if (image) {
          const map = new THREE.DataTexture(
            new Uint8Array(image.data.buffer as ArrayBuffer),
            image.w,
            image.h,
          );
          map.wrapS = wrap(part.wrap[0]);
          map.wrapT = wrap(part.wrap[1]);
          map.needsUpdate = true;
          uniforms.pic.value = map;
        }
      }
      const autoCull = (options.back ?? "auto") === "auto";
      material.side =
        options.back === "hide" || (autoCull && part.cullBack === true)
          ? THREE.FrontSide
          : THREE.DoubleSide;
      material.transparent = !!ghost;
      material.depthWrite = !ghost;
      material.forceSinglePass = true;
      const hover = options.hover === part.index;
      for (const [name, value] of Object.entries({
        hover,
        plain: !!options.untextured,
        textured: !!image,
        flip: !!image?.flip,
        wire: !!options.wire,
        autoCull,
        tintBack: options.back === "tint",
        mode: options.alpha === "mask" ? 2 : options.alpha === "opaque" ? 1 : 0,
        opacity: ghost ? (hover ? 0.56 : 0.216) : 1,
      }))
        uniforms[name].value = value;
    }
    this.renderer.render(this.scene, camera);
    return canvas;
  }
}
const panes: Pane[] = [];
// Initialize WebGL while the importer runs. Reuse the context on first draw.
export function prepareViewport() {
  panes[0] ??= new Pane();
}
export function draw(
  slot: HTMLCanvasElement,
  geometry: { groups: MeshGroup[] },
  options: Options,
) {
  const paneIndex = Number(slot.dataset.n) || 0;
  return (panes[paneIndex] ??= new Pane()).draw(slot, geometry.groups, options);
}
export const timerAvailable = () => panes[0]?.timer;
