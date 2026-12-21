import type {
  MeshPart,
  MeshGroup,
  RenderOptions,
  CameraProjection,
} from "../viewer/viewerTypes.ts";
import * as T from "three";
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
const wrap = (n: number) =>
  n === 10497
    ? T.RepeatWrapping
    : n === 33648
      ? T.MirroredRepeatWrapping
      : T.ClampToEdgeWrapping;
function create({ p, points }: MeshGroup) {
  const geo = new T.BufferGeometry();
  for (const [name, size] of [
    ["position", 3],
    ["uv", 2],
    ["tint", 3],
    ["edge", 3],
  ] as const)
    geo.setAttribute(
      name,
      new T.BufferAttribute(new Float32Array(p.indices.length * size), size),
    );
  p.indices.forEach((idx, i) => {
    const v = points[idx];
    geo.attributes.uv.setXY(i, v[3], v[4]);
    geo.attributes.tint.setXYZ(i, v[5] / 255, v[6] / 255, v[7] / 255);
    geo.attributes.edge.array[3 * i + (i % 3)] = 1;
  });
  // Most parts can use fixed-function culling. Mixed spans keep their
  // draw order and part ID by marking all three corners of each triangle.
  const flags = p.cullBack;
  if (typeof flags === "string") {
    const cull = new Uint8Array(p.indices.length);
    for (let i = 0; i < flags.length; i++)
      if (flags[i] === "B") cull.fill(1, 3 * i, 3 * i + 3);
    geo.setAttribute("cull", new T.BufferAttribute(cull, 1));
  }
  const material = new T.ShaderMaterial({
    defines: typeof flags === "string" ? { MIXED_CULL: 1 } : {},
    vertexShader,
    fragmentShader,
    side: T.DoubleSide,
    uniforms: Object.fromEntries(
      "pic textured plain wire hover tintBack autoCull flip mode opacity"
        .split(" ")
        .map((k) => [k, { value: null }]),
    ),
  });
  const mesh = new T.Mesh(geo, material);
  mesh.frustumCulled = false;
  return mesh;
}
class Pane {
  renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  scene = new T.Scene();
  camera = new T.Camera();
  meshes = new Map<MeshPart, ReturnType<typeof create>>();
  get timer() {
    return !!this.renderer
      .getContext()
      .getExtension("EXT_disjoint_timer_query_webgl2");
  }
  draw(slot: HTMLCanvasElement, groups: MeshGroup[], o: Options) {
    const { w, h, mat, origin, scale, distance, ox, oy, perspective } = o.proj;
    const canvas = this.renderer.domElement;
    if (canvas !== slot) {
      for (const attr of Array.from(canvas.attributes))
        canvas.removeAttribute(attr.name);
      for (const attr of Array.from(slot.attributes))
        canvas.setAttribute(attr.name, attr.value);
      slot.replaceWith(canvas);
    }
    if (
      this.renderer.getSize(new T.Vector2()).x !== w ||
      this.renderer.getSize(new T.Vector2()).y !== h ||
      canvas !== slot
    )
      this.renderer.setSize(w, h, false);
    const camera = this.camera;
    camera.matrixAutoUpdate = false;
    const v = new T.Matrix4()
      .fromArray([...mat, 0, 0, 0, 1])
      .transpose()
      .multiply(
        new T.Matrix4().makeTranslation(-origin[0], -origin[1], -origin[2]),
      );
    if (perspective) v.elements[14] -= distance;
    camera.matrix.copy(v).invert();
    camera.matrixWorldNeedsUpdate = true;
    // Match the padded viewport, including the shared pan offset in Compare.
    const near = distance * 0.015,
      k = (perspective ? 0.015 : 1) / scale;
    const bounds = [-ox * k, (w - ox) * k, oy * k, (oy - h) * k] as const;
    if (perspective)
      camera.projectionMatrix.makePerspective(...bounds, near, distance * 1000);
    else
      camera.projectionMatrix.makeOrthographic(
        ...bounds,
        -1e5 / scale,
        1e5 / scale,
      );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    const active = new Set(groups.map((g) => g.p));
    for (const [p, m] of this.meshes)
      if (!active.has(p)) {
        m.material.uniforms.pic.value?.dispose();
        m.geometry.dispose();
        m.material.dispose();
        this.scene.remove(m);
        this.meshes.delete(p);
      }
    for (const group of groups) {
      const { p, points, ghost } = group;
      let mesh = this.meshes.get(p);
      if (!mesh) {
        mesh = create(group);
        this.meshes.set(p, mesh);
        this.scene.add(mesh);
      }
      const pos = mesh.geometry.attributes.position;
      p.indices.forEach((idx, i) => {
        const v = points[idx];
        pos.setXYZ(i, v[0], v[1], v[2]);
      });
      pos.needsUpdate = true;
      const mat = mesh.material,
        u = mat.uniforms;
      const image =
        o.preview?.part === p.index
          ? o.preview
          : o.project?.get(p.image) || (o.hd && p.hd) || p.original;
      if (mesh.userData.image !== image) {
        u.pic.value?.dispose();
        u.pic.value = null;
        mesh.userData.image = image;
        if (image) {
          const t = new T.DataTexture(
            new Uint8Array(image.data.buffer as ArrayBuffer),
            image.w,
            image.h,
          );
          t.wrapS = wrap(p.wrap[0]);
          t.wrapT = wrap(p.wrap[1]);
          t.needsUpdate = true;
          u.pic.value = t;
        }
      }
      const autoCull = (o.back ?? "auto") === "auto";
      mat.side =
        o.back === "hide" || (autoCull && p.cullBack === true)
          ? T.FrontSide
          : T.DoubleSide;
      mat.transparent = !!ghost;
      mat.depthWrite = !ghost;
      mat.forceSinglePass = true;
      const hover = o.hover === p.index;
      for (const [name, value] of Object.entries({
        hover,
        plain: !!o.untextured,
        textured: !!image,
        flip: !!image?.flip,
        wire: !!o.wire,
        autoCull,
        tintBack: o.back === "tint",
        mode: o.alpha === "mask" ? 2 : o.alpha === "opaque" ? 1 : 0,
        opacity: ghost ? (hover ? 0.56 : 0.216) : 1,
      }))
        u[name].value = value;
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
  geo: { groups: MeshGroup[] },
  o: Options,
) {
  const i = Number(slot.dataset.n) || 0;
  return (panes[i] ??= new Pane()).draw(slot, geo.groups, o);
}
export const timerAvailable = () => panes[0]?.timer;
