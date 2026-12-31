import {
  ATLAS_COLS,
  ATLAS_ROWS,
  MANTRA_H,
  MANTRA_W,
  RANDOM_GLYPHS,
  buildGlyphAtlas,
  encodeMantras,
} from "./glyphAtlas";
import { GEO_POINTS, VOL_RES, buildSacredGeometry } from "./geometry";
import { Program, createTarget, deleteTarget, type Target } from "./gl";
import type { ProfileValues } from "./profiles";
import {
  MAP_H,
  MAP_W,
  SCAN_COLS,
  SCAN_ROWS,
  type FittedRoomGeometry,
  type ScanPose,
  type ScanTelemetry,
} from "./roomScanner";
import type { RoomOrientation, RoomRenderMode } from "./settings";
import * as S from "./shaders";

export const FRAME = { x: -7.8, y: -4.25, w: 15.6, h: 8.775 };

const AW = 320;
const AH = 180;
const AIR_STRANDS = 88;
const AIR_PER_STRAND = 38;
const DEITY_PARTICLE_COUNT = 360;

export interface KeyParams {
  gain: number;
  black: number;
  gate: number;
  bgUp: number;
  bgDown: number;
  lumaKey: number;
  dewarp: number;
  mirror: boolean;
  reset: boolean;
}

export interface CameraFrame {
  eye: [number, number, number];
  target: [number, number, number];
  right: [number, number, number];
  up: [number, number, number];
  forward: [number, number, number];
  fov: number;
  aspect: number;
}

export type ScanViewMode = "camera" | "orbit3d";

export interface SceneParams {
  p: ProfileValues;
  weights: number[];
  time: number;
  rainT: number;
  echoPhase: number;
  energy: number;
  power: number;
  crop: number[];
  mantraShare: number;
  kineticWarmth: number;
  relief: number;
  lineDensity: number;
  airRain: number;
  deityParticles: number;
  lightRays: number;
  anamorphicFlare: number;
  shadowSoftness: number;
  dofStrength: number;
  dofFocusOffset: number;
  dofAutoFocus: boolean;
  vintageWarmth: number;
  saturation: number;
  crtMicroMask: number;
  shadows: number;
  reflections: number;
  geometry: number;
  geoInteraction: number;
  glow: number;
  scanlines: number;
  exposure: number;
  drift: number;
  cameraOverride: {
    eye: [number, number, number];
    target: [number, number, number];
    roll: number;
    fov: number;
  } | null;
  pivotMarker: {
    pos: [number, number, number];
    alpha: number;
  } | null;
  orientation: RoomOrientation;
  roomMapOn: boolean;
  roomRenderMode: RoomRenderMode;
  roomPlaneStrength: number;
  spatialPlacement: number;
  scanActive: boolean;
  scanSweep: number;
  scanInfo: ScanTelemetry;
  scanPose: ScanPose;
  scanViewMode: ScanViewMode;
  fittedRoom: FittedRoomGeometry;
  showGuide: boolean;
  allowScanVisuals: boolean;
  underlayOpacity: number;
  dewarp: number;
  mirror: boolean;
  hot: Float32Array;
  hotColor: Float32Array;
}

function perspective(fovDeg: number, aspect: number, near: number, far: number) {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}

function lookAtRollBasis(eye: number[], at: number[], rollRad: number) {
  const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (a: number[]) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  const cross = (a: number[], b: number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const z = norm(sub(eye, at));
  const up = [Math.sin(rollRad), Math.cos(rollRad), 0];
  const x = norm(cross(up, z));
  const y = cross(z, x);
  const view = new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1,
  ]);
  return { view, right: x, up: y };
}

function multiply(a: Float32Array, b: Float32Array) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] =
        a[r] * b[c * 4] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  private useFloat = true;
  private progs!: Record<
    | "key"
    | "blur"
    | "sim"
    | "figure"
    | "air"
    | "particles"
    | "lattice"
    | "shaft"
    | "geo"
    | "cloud"
    | "mesh"
    | "scanMesh"
    | "underlay"
    | "guide"
    | "dof"
    | "down"
    | "up"
    | "streak"
    | "composite",
    Program
  >;
  private vao: WebGLVertexArrayObject;
  private meshVao: WebGLVertexArrayObject;
  private meshBuf: WebGLBuffer;
  private meshVerts = 0;
  private scanVao: WebGLVertexArrayObject;
  private scanBuf: WebGLBuffer;
  private scanVerts = 0;
  private guideVao: WebGLVertexArrayObject;
  private guideBuf: WebGLBuffer;
  private guideVerts = 0;

  private video: WebGLTexture;
  private atlas: WebGLTexture;
  private mantra: WebGLTexture;
  private geo: WebGLTexture;
  private geoVol: WebGLTexture;
  private roomMap: WebGLTexture;
  private scanPosTex: WebGLTexture;
  private scanMetaTex: WebGLTexture;
  private mantraCount = 0;

  private key: Target[];
  private tmp: Target;
  private soft: Target;
  private wideDown: Target;
  private wideTmp: Target;
  private wide: Target;
  private state: Target[] = [];
  private keyIndex = 0;
  private stateIndex = 0;

  private scene: Target | null = null;
  private dofOut: Target | null = null;
  private bloom: Target[] = [];
  private streak: Target[] = [];

  gridX = 0;
  gridY = 0;
  private disposed = false;

  private uploadGlyphAtlas() {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, buildGlyphAtlas());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4);
    gl.generateMipmap(gl.TEXTURE_2D);
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }

  /** Builds a real unified 3D triangulated room surface mesh (80 x 45 = 7,200 triangles with barycentric edges). */
  private buildTriangulatedRoomMesh(nx: number, ny: number) {
    const gl = this.gl;
    const verts: number[] = [];
    const pushV = (u: number, v: number, b0: number, b1: number, b2: number) => {
      verts.push(u, v, b0, b1, b2);
    };
    for (let j = 0; j < ny; j++) {
      const v0 = j / ny;
      const v1 = (j + 1) / ny;
      for (let i = 0; i < nx; i++) {
        const u0 = i / nx;
        const u1 = (i + 1) / nx;
        pushV(u0, v0, 1, 0, 0);
        pushV(u1, v0, 0, 1, 0);
        pushV(u1, v1, 0, 0, 1);
        pushV(u0, v0, 1, 0, 0);
        pushV(u1, v1, 0, 1, 0);
        pushV(u0, v1, 0, 0, 1);
      }
    }
    this.meshVerts = verts.length / 5;
    gl.bindVertexArray(this.meshVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 20, 8);
    gl.bindVertexArray(null);
  }

  /** Builds the static 360° world-space Polycam triangulated mesh VBO (128 x 55 quads = 14,080 triangles). */
  private buildWorldScanMesh(cols: number, rows: number) {
    const gl = this.gl;
    const verts: number[] = [];
    const pushTri = (
      a0: number, a1: number,
      b0: number, b1: number,
      c0: number, c1: number,
    ) => {
      // Vertex A
      verts.push(a0, a1, b0, b1, c0, c1, 1, 0, 0);
      // Vertex B
      verts.push(b0, b1, c0, c1, a0, a1, 0, 1, 0);
      // Vertex C
      verts.push(c0, c1, a0, a1, b0, b1, 0, 0, 1);
    };
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols; c++) {
        const c1 = (c + 1) % cols;
        pushTri(c, r, c1, r, c1, r + 1);
        pushTri(c, r, c1, r + 1, c, r + 1);
      }
    }
    this.scanVerts = verts.length / 9;
    gl.bindVertexArray(this.scanVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.scanBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 36, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 36, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 36, 16);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 36, 24);
    gl.bindVertexArray(null);
  }

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("WebGL2 nav pieejams šajā pārlūkprogrammā.");
    this.useFloat = !!(
      gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float")
    );
    gl.getExtension("OES_texture_float_linear");
    this.gl = gl;

    const p = (vs: string, fs: string) => new Program(gl, vs, fs);
    this.progs = {
      key: p(S.FULLSCREEN_VS, S.KEY_FS),
      blur: p(S.FULLSCREEN_VS, S.BLUR_FS),
      sim: p(S.FULLSCREEN_VS, S.SIM_FS),
      figure: p(S.FIGURE_VS, S.GLYPH_FS),
      air: p(S.AIR_VS, S.GLYPH_FS),
      particles: p(S.PARTICLES_VS, S.GLYPH_FS),
      lattice: p(S.LATTICE_VS, S.GLYPH_FS),
      shaft: p(S.SHAFT_VS, S.SHAFT_FS),
      geo: p(S.GEO_VS, S.GEO_FS),
      cloud: p(S.CLOUD_VS, S.CLOUD_FS),
      mesh: p(S.MESH_VS, S.MESH_FS),
      scanMesh: p(S.SCAN_MESH_VS, S.SCAN_MESH_FS),
      underlay: p(S.FULLSCREEN_VS, S.UNDERLAY_FS),
      guide: p(S.GUIDE_VS, S.GUIDE_FS),
      dof: p(S.FULLSCREEN_VS, S.DOF_FS),
      down: p(S.FULLSCREEN_VS, S.DOWN_FS),
      up: p(S.FULLSCREEN_VS, S.UP_FS),
      streak: p(S.FULLSCREEN_VS, S.STREAK_FS),
      composite: p(S.FULLSCREEN_VS, S.COMPOSITE_FS),
    };
    this.vao = gl.createVertexArray()!;
    this.meshVao = gl.createVertexArray()!;
    this.meshBuf = gl.createBuffer()!;
    this.buildTriangulatedRoomMesh(80, 45);
    this.scanVao = gl.createVertexArray()!;
    this.scanBuf = gl.createBuffer()!;
    this.buildWorldScanMesh(SCAN_COLS, SCAN_ROWS);
    this.guideVao = gl.createVertexArray()!;
    this.guideBuf = gl.createBuffer()!;

    const tex = (min: number, mag: number) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };

    this.video = tex(gl.LINEAR, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

    this.atlas = tex(gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
    this.uploadGlyphAtlas();
    if (typeof document !== "undefined" && document.fonts) {
      void document.fonts.ready.then(() => {
        if (!this.disposed) this.uploadGlyphAtlas();
      });
    }

    this.mantra = tex(gl.NEAREST, gl.NEAREST);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, MANTRA_W, MANTRA_H);

    this.geo = tex(gl.NEAREST, gl.NEAREST);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, GEO_POINTS, 6);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GEO_POINTS, 6, gl.RGBA, gl.FLOAT, buildSacredGeometry());

    // 3D Volumetric Density Field for Sacred Geometry particle illumination
    this.geoVol = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, this.geoVol);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.R8,
      VOL_RES,
      VOL_RES,
      VOL_RES,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      new Uint8Array(VOL_RES * VOL_RES * VOL_RES),
    );

    this.roomMap = tex(gl.LINEAR, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, MAP_W, MAP_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(MAP_W * MAP_H * 4));

    this.scanPosTex = tex(gl.NEAREST, gl.NEAREST);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, SCAN_COLS, SCAN_ROWS);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      SCAN_COLS,
      SCAN_ROWS,
      gl.RGBA,
      gl.FLOAT,
      new Float32Array(SCAN_COLS * SCAN_ROWS * 4),
    );

    this.scanMetaTex = tex(gl.NEAREST, gl.NEAREST);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SCAN_COLS, SCAN_ROWS);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      SCAN_COLS,
      SCAN_ROWS,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(SCAN_COLS * SCAN_ROWS * 4),
    );

    const fOpts = { useFloat: this.useFloat };
    this.key = [createTarget(gl, AW, AH, fOpts), createTarget(gl, AW, AH, fOpts)];
    this.tmp = createTarget(gl, AW, AH, fOpts);
    this.soft = createTarget(gl, AW, AH, fOpts);
    this.wideDown = createTarget(gl, AW / 2, AH / 2, fOpts);
    this.wideTmp = createTarget(gl, AW / 2, AH / 2, fOpts);
    this.wide = createTarget(gl, AW / 2, AH / 2, fOpts);
    this.setDensity(192);
  }

  setGeoVolume(data: Uint8Array) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_3D, this.geoVol);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, VOL_RES, VOL_RES, VOL_RES, gl.RED, gl.UNSIGNED_BYTE, data);
  }

  private buildRoomWireframe(
    floorY: number,
    roomDepth: number,
    fitted: FittedRoomGeometry,
    scan: ScanTelemetry,
    isAlign: boolean,
  ) {
    const gl = this.gl;
    const pts: number[] = [];
    const push = (a: number[], b: number[], c: number[]) => {
      pts.push(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    };

    const backZ = -roomDepth * 0.56;
    const nearZ = 4.0;
    const leftX = Math.max(-13, Math.min(-6, fitted.leftWallX));
    const rightX = Math.min(13, Math.max(6, fitted.rightWallX));
    const topY = floorY + fitted.ceilingH;

    const fStr = isAlign ? 0.95 : Math.max(0.18, scan.floorPct);
    const bStr = isAlign ? 0.95 : Math.max(0.12, scan.backWallPct);
    const sStr = isAlign ? 0.95 : Math.max(0.10, scan.sideWallsPct);
    const cStr = isAlign ? 0.85 : Math.max(0.08, scan.ceilingPct);

    const colFloor = [0.14 * fStr, 0.78 * fStr, 0.46 * fStr];
    const colBack = [0.98 * bStr, 0.70 * bStr, 0.22 * bStr];
    const colSide = [0.35 * sStr, 0.86 * sStr, 0.54 * sStr];
    const colCeil = [0.55 * cStr, 0.65 * cStr, 0.42 * cStr];
    const colPillar = [1.0, 0.74, 0.26];

    const stepsX = 10;
    for (let k = 0; k <= stepsX; k++) {
      const x = leftX + (rightX - leftX) * (k / stepsX);
      push([x, floorY, nearZ], [x, floorY, backZ], colFloor);
    }
    for (let k = 0; k <= 6; k++) {
      const z = nearZ + (backZ - nearZ) * (k / 6);
      push([leftX, floorY, z], [rightX, floorY, z], k === 6 ? colBack : colFloor);
    }

    const backH = floorY + (topY - floorY) * (isAlign ? 1 : Math.max(0.15, scan.backWallPct));
    for (let k = 0; k <= 6; k++) {
      const x = leftX + (rightX - leftX) * (k / 6);
      push([x, floorY, backZ], [x, backH, backZ], colBack);
    }
    for (let k = 1; k <= 4; k++) {
      const y = floorY + (backH - floorY) * (k / 4);
      push([leftX, y, backZ], [rightX, y, backZ], colBack);
    }

    const sideH = floorY + (topY - floorY) * (isAlign ? 1 : Math.max(0.12, scan.sideWallsPct));
    for (const sx of [leftX, rightX]) {
      for (let k = 0; k <= 4; k++) {
        const z = nearZ + (backZ - nearZ) * (k / 4);
        push([sx, floorY, z], [sx, sideH, z], colSide);
      }
      for (let k = 1; k <= 3; k++) {
        const y = floorY + (sideH - floorY) * (k / 3);
        push([sx, y, nearZ], [sx, y, backZ], colSide);
      }
    }

    push([leftX, topY, nearZ], [leftX, topY, backZ], colCeil);
    push([rightX, topY, nearZ], [rightX, topY, backZ], colCeil);
    push([leftX, topY, backZ], [rightX, topY, backZ], colCeil);
    push([leftX, topY, nearZ], [rightX, topY, nearZ], colCeil);

    for (const pil of fitted.pillars) {
      const hw = pil.w * 0.5;
      const py1 = Math.min(topY, floorY + pil.h);
      const z0 = Math.max(backZ, pil.z);
      const z1 = z0 + 0.85;
      push([pil.x - hw, floorY, z1], [pil.x - hw, py1, z1], colPillar);
      push([pil.x + hw, floorY, z1], [pil.x + hw, py1, z1], colPillar);
      push([pil.x - hw, py1, z1], [pil.x + hw, py1, z1], colPillar);
      push([pil.x - hw, py1, z0], [pil.x - hw, py1, z1], colPillar);
      push([pil.x + hw, py1, z0], [pil.x + hw, py1, z1], colPillar);
    }

    this.guideVerts = pts.length / 6;
    gl.bindVertexArray(this.guideVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.guideBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindVertexArray(null);
  }

  uploadRoomMap(rgba: Uint8Array) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.roomMap);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, MAP_W, MAP_H, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  }

  uploadScanMesh(posRGBA: Float32Array, metaRGBA: Uint8Array) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.scanPosTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SCAN_COLS, SCAN_ROWS, gl.RGBA, gl.FLOAT, posRGBA);
    gl.bindTexture(gl.TEXTURE_2D, this.scanMetaTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SCAN_COLS, SCAN_ROWS, gl.RGBA, gl.UNSIGNED_BYTE, metaRGBA);
  }

  /** Draws subtle 3D pivot reticle & optional live scanning camera frustum wireframe. */
  private drawGizmos(
    vp: Float32Array,
    pivot: { pos: [number, number, number]; alpha: number } | null,
    frustum: { pose: ScanPose; aspect: number } | null,
  ) {
    const gl = this.gl;
    const pts: number[] = [];
    const push = (a: number[], b: number[], c: number[]) => {
      pts.push(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    };

    if (pivot && pivot.alpha > 0.01) {
      const [px, py, pz] = pivot.pos;
      const s = 0.28;
      const r = 0.16;
      const a = pivot.alpha;
      const cMain = [1.0 * a, 0.84 * a, 0.45 * a];
      const cSub = [0.42 * a, 0.92 * a, 0.80 * a];
      // Crisp 3D crosshair
      push([px - s, py, pz], [px + s, py, pz], cMain);
      push([px, py - s, pz], [px, py + s, pz], cMain);
      push([px, py, pz - s], [px, py, pz + s], cMain);
      // Small 3D diamond ring in XZ + XY
      push([px - r, py, pz], [px, py, pz - r], cSub);
      push([px, py, pz - r], [px + r, py, pz], cSub);
      push([px + r, py, pz], [px, py, pz + r], cSub);
      push([px, py, pz + r], [px - r, py, pz], cSub);
    }

    if (frustum) {
      const { origin, yaw, pitch, roll, fov } = frustum.pose;
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      const F = [sy * cp, sp, -cy * cp];
      const rLen = Math.hypot(-F[2], F[0]) || 1;
      const R0 = [-F[2] / rLen, 0, F[0] / rLen];
      const U0 = [
        R0[1] * F[2] - R0[2] * F[1],
        R0[2] * F[0] - R0[0] * F[2],
        R0[0] * F[1] - R0[1] * F[0],
      ];
      const cr = Math.cos(roll), sr = Math.sin(roll);
      const R = [R0[0] * cr + U0[0] * sr, R0[1] * cr + U0[1] * sr, R0[2] * cr + U0[2] * sr];
      const U = [-R0[0] * sr + U0[0] * cr, -R0[1] * sr + U0[1] * cr, -R0[2] * sr + U0[2] * cr];

      const d = 1.85;
      const hy = Math.tan((fov * Math.PI) / 360) * d;
      const hx = hy * frustum.aspect;
      const corner = (sx: number, sy_: number) => [
        origin[0] + F[0] * d + R[0] * hx * sx + U[0] * hy * sy_,
        origin[1] + F[1] * d + R[1] * hx * sx + U[1] * hy * sy_,
        origin[2] + F[2] * d + R[2] * hx * sx + U[2] * hy * sy_,
      ];
      const tl = corner(-1, 1);
      const tr = corner(1, 1);
      const br = corner(1, -1);
      const bl = corner(-1, -1);
      const cCone = [1.0, 0.80, 0.36];
      const cFrame = [0.35, 0.96, 0.84];
      push(origin, tl, cCone);
      push(origin, tr, cCone);
      push(origin, br, cCone);
      push(origin, bl, cCone);
      push(tl, tr, cFrame);
      push(tr, br, cFrame);
      push(br, bl, cFrame);
      push(bl, tl, cFrame);
    }

    if (!pts.length) return;
    gl.bindVertexArray(this.guideVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.guideBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    this.progs.guide.use().m4("uVP", vp);
    gl.drawArrays(gl.LINES, 0, pts.length / 6);
    gl.bindVertexArray(this.vao);
  }

  setDensity(cols: number) {
    if (cols === this.gridX) return;
    const gl = this.gl;
    this.gridX = cols;
    this.gridY = Math.round(cols * 0.44);
    this.state.forEach((t) => deleteTarget(gl, t));
    this.state = [
      createTarget(gl, this.gridX, this.gridY, { mipmap: true, useFloat: this.useFloat }),
      createTarget(gl, this.gridX, this.gridY, { mipmap: true, useFloat: this.useFloat }),
    ];
  }

  setMantras(text: string, include1111 = true) {
    const gl = this.gl;
    const { data, count } = encodeMantras(text, include1111);
    gl.bindTexture(gl.TEXTURE_2D, this.mantra);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, MANTRA_W, MANTRA_H, gl.RED, gl.UNSIGNED_BYTE, data);
    this.mantraCount = count;
  }

  private pass(target: Target | null, w?: number, h?: number) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.w : w!, target ? target.h : h!);
  }

  private fullscreen() {
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  private blur(src: Target, tmp: Target, dst: Target, radius: number) {
    const b = this.progs.blur.use();
    this.pass(tmp);
    b.tex("uTex", 0, src.tex).f2("uStep", radius / src.w, 0);
    this.fullscreen();
    this.pass(dst);
    b.tex("uTex", 0, tmp.tex).f2("uStep", 0, radius / src.h);
    this.fullscreen();
  }

  analyze(source: TexImageSource, k: KeyParams) {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.video);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

    const prev = this.key[this.keyIndex];
    this.keyIndex ^= 1;
    const next = this.key[this.keyIndex];
    this.pass(next);
    this.progs.key
      .use()
      .tex("uVideo", 0, this.video)
      .tex("uPrev", 1, prev.tex)
      .f("uGain", k.gain)
      .f("uBlack", k.black)
      .f("uGate", k.gate)
      .f("uBgUp", k.bgUp)
      .f("uBgDown", k.bgDown)
      .f("uLumaKey", k.lumaKey)
      .f("uDewarp", k.dewarp)
      .f("uReset", k.reset ? 1 : 0)
      .i("uMirror", k.mirror ? 1 : 0);
    this.fullscreen();

    this.blur(next, this.tmp, this.soft, 1.0);
    this.pass(this.wideDown);
    this.progs.blur.use().tex("uTex", 0, this.soft.tex).f2("uStep", 0, 0);
    this.fullscreen();
    this.blur(this.wideDown, this.wideTmp, this.wide, 2.2);
    this.blur(this.wide, this.wideTmp, this.wide, 1.3);
  }

  simulate(dt: number, crop: number[], trailTau: number, hot: Float32Array) {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    const prev = this.state[this.stateIndex];
    this.stateIndex ^= 1;
    const next = this.state[this.stateIndex];
    this.pass(next);
    this.progs.sim
      .use()
      .tex("uPrev", 0, prev.tex)
      .tex("uSoft", 1, this.soft.tex)
      .tex("uWide", 2, this.wide.tex)
      .f4("uCrop", crop[0], crop[1], crop[2], crop[3])
      .f4("uFrame", FRAME.x, FRAME.y, FRAME.w, FRAME.h)
      .v4v("uHot", hot)
      .f("uDt", dt)
      .f("uTrailTau", trailTau);
    this.fullscreen();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, next.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  private ensureScene(w: number, h: number) {
    if (this.scene && this.scene.w === w && this.scene.h === h) return;
    const gl = this.gl;
    if (this.scene) deleteTarget(gl, this.scene);
    if (this.dofOut) deleteTarget(gl, this.dofOut);
    this.bloom.forEach((t) => deleteTarget(gl, t));
    this.streak.forEach((t) => deleteTarget(gl, t));
    this.scene = createTarget(gl, w, h, { withCoc: true, useFloat: this.useFloat });
    this.dofOut = createTarget(gl, w, h, { useFloat: this.useFloat });
    this.bloom = [2, 4, 8, 16, 32].map((d) =>
      createTarget(gl, Math.max(2, Math.round(w / d)), Math.max(2, Math.round(h / d)), {
        useFloat: this.useFloat,
      }),
    );
    const sw = Math.max(2, Math.round(w / 4));
    const sh = Math.max(2, Math.round(h / 4));
    this.streak = [
      createTarget(gl, sw, sh, { useFloat: this.useFloat }),
      createTarget(gl, sw, sh, { useFloat: this.useFloat }),
    ];
  }

  render(s: SceneParams): CameraFrame | null {
    const gl = this.gl;
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    if (w < 2 || h < 2) return null;
    this.ensureScene(w, h);

    const p = s.p;
    const ori = s.orientation;
    const aspect = w / h;

    // Dedicated Polycam AR Scanning mode (Console view only — NEVER in Projector Mode!)
    const isScanWorkspace =
      s.allowScanVisuals && (s.scanInfo.state === "scanning" || s.scanInfo.state === "processing");
    const isArCameraView = isScanWorkspace && s.scanViewMode === "camera";

    let cam: [number, number, number];
    let target: [number, number, number];
    let rollRad = ori.camRoll;
    let fovDeg = ori.camFov;

    if (isArCameraView) {
      // Lock 3D WebGL camera 1:1 with the live scanning camera pose so 3D mesh overlays pixels exactly!
      const sp = s.scanPose;
      const cp = Math.cos(sp.pitch), snp = Math.sin(sp.pitch);
      const cy = Math.cos(sp.yaw), sny = Math.sin(sp.yaw);
      cam = [sp.origin[0], sp.origin[1], sp.origin[2]];
      target = [sp.origin[0] + sny * cp, sp.origin[1] + snp, sp.origin[2] - cy * cp];
      rollRad = sp.roll;
      fovDeg = sp.fov;
    } else if (s.cameraOverride) {
      cam = [...s.cameraOverride.eye] as [number, number, number];
      target = [...s.cameraOverride.target] as [number, number, number];
      rollRad = s.cameraOverride.roll;
      fovDeg = s.cameraOverride.fov;
    } else {
      // Calm, grounded architectural camera with gentle meditative breathing (no fast depth shifts!)
      const yaw = p.camYaw + ori.camYaw + Math.sin(s.time * 0.032) * 0.045 * s.drift;
      const dist = Math.max(9.0, Math.min(28.0, p.camDist));
      const camY = Math.max(
        ori.floorY + 1.2,
        Math.min(9.5, p.camY + (ori.camHeight - 1.75) * 1.4 + Math.sin(s.time * 0.024) * 0.16 * s.drift),
      );
      cam = [Math.sin(yaw) * dist, camY, Math.cos(yaw) * dist];
      const targetY = -0.25 + Math.tan(ori.camPitch) * dist * 0.52;
      target = [0, targetY, 0];
    }

    const basis = lookAtRollBasis(cam, target, rollRad);
    const vp = multiply(perspective(fovDeg, aspect, 0.25, 95), basis.view);
    const fwdRaw = [target[0] - cam[0], target[1] - cam[1], target[2] - cam[2]];
    const fwdLen = Math.hypot(fwdRaw[0], fwdRaw[1], fwdRaw[2]) || 1;
    const camFrame: CameraFrame = {
      eye: cam,
      target,
      right: basis.right as [number, number, number],
      up: basis.up as [number, number, number],
      forward: [fwdRaw[0] / fwdLen, fwdRaw[1] / fwdLen, fwdRaw[2] / fwdLen],
      fov: fovDeg,
      aspect,
    };

    const dist = Math.hypot(cam[0] - target[0], cam[1] - target[1], cam[2] - target[2]);
    const light = [p.lightX + Math.sin(s.time * 0.08) * 0.85, p.lightY, p.lightZ];
    const relief = p.relief * s.relief;
    const state = this.state[this.stateIndex].tex;

    // ── Fast, Crystal-Clear Polycam 3D Scanning Workspace Pass ──
    if (isScanWorkspace) {
      gl.bindVertexArray(this.vao);
      this.pass(this.scene);
      gl.disable(gl.BLEND);
      gl.clearBufferfv(gl.COLOR, 0, [0.025, 0.032, 0.034, 1]);
      gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);

      // In Camera AR view, show crisp natural live camera feed underneath the growing 3D mesh!
      if (isArCameraView) {
        this.progs.underlay
          .use()
          .tex("uVideo", 0, this.video)
          .f("uOpacity", 1.0)
          .f("uNatural", 1.0)
          .f("uDewarp", s.dewarp)
          .i("uMirror", s.mirror ? 1 : 0);
        this.fullscreen();
      }

      // Render persistent 360° World-Space Polycam 3D Triangulated Mesh directly on top!
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(this.scanVao);
      this.progs.scanMesh
        .use()
        .tex("uScanPos", 0, this.scanPosTex)
        .tex("uScanMeta", 1, this.scanMetaTex)
        .m4("uVP", vp)
        .f3("uCam", cam)
        .f3("uBase", p.base)
        .f3("uKineticHot", p.kineticHot)
        .f("uTime", s.time)
        .f("uMeshAlpha", isArCameraView ? 0.94 : 1.0)
        .f("uArMode", 1.0);
      gl.drawArrays(gl.TRIANGLES, 0, this.scanVerts);
      gl.bindVertexArray(this.vao);

      // In 3D Orbit Inspection view during scanning, show the live camera frustum & pivot reticle!
      gl.blendFunc(gl.ONE, gl.ONE);
      this.drawGizmos(
        vp,
        s.pivotMarker,
        !isArCameraView ? { pose: s.scanPose, aspect } : null,
      );

      // Clean pass-through composite (no heavy CRT blur/vignette obscuring scan edges!)
      gl.disable(gl.BLEND);
      this.pass(null, w, h);
      this.progs.composite
        .use()
        .tex("uScene", 0, this.scene!.tex)
        .tex("uBloom", 1, this.scene!.tex)
        .tex("uStreak", 2, this.scene!.tex)
        .f2("uRes", w, h)
        .f3("uHalo", p.halo)
        .f3("uFlare", p.flare)
        .f3("uTubeGlow", p.tubeGlow)
        .f("uTime", s.time)
        .f("uBloomAmt", 0)
        .f("uStreakAmt", 0)
        .f("uVintageWarmth", 0)
        .f("uSaturation", 1)
        .f("uCrtMicro", 0)
        .f("uExposure", 1)
        .f("uScanlines", 0)
        .f("uPower", 1)
        .f("uBypassFilmic", 1.0);
      this.fullscreen();
      return camFrame;
    }

    // Optical Depth of Field focal distance: Auto-focus on dancers or manual rack-focus offset
    const baseFocal = s.dofAutoFocus
      ? Math.hypot(cam[0], cam[1], cam[2] - relief * 0.45)
      : Math.max(4.5, dist - 2.0);
    const focalDist = Math.max(3.0, baseFocal + s.dofFocusOffset);
    const dofAmount = Math.min(1.8, p.dofBlur * s.dofStrength);
    const geoCenter = [0, 2.05, p.geoDepthZ + 0.35];
    const geoHalf = p.geoScale * 4.85 * 1.3;

    const bindScene = (prog: Program) => {
      prog
        .use()
        .tex("uState", 0, state)
        .tex("uMantra", 2, this.mantra)
        .tex("uRoomMap", 3, this.roomMap)
        .tex3D("uGeoVol", 4, this.geoVol)
        .f4("uFrame", FRAME.x, ori.floorY + 0.05, FRAME.w, FRAME.h)
        .f4("uCrop", s.crop[0], s.crop[1], s.crop[2], s.crop[3])
        .f3("uCam", cam)
        .f3("uLight", light)
        .f3("uGeoCenter", geoCenter)
        .f("uGeoHalf", geoHalf)
        .f("uGeoInteract", s.geoInteraction * (s.geometry > 0.02 ? 1.0 : 0.0))
        .f3("uGeoColor", p.geo)
        .f3("uFlow", [p.flowDown, p.flowUp, p.flowSide])
        .f("uRelief", relief)
        .f("uRainT", s.rainT)
        .f("uTailK", p.tailLen)
        .f("uLineDensity", s.lineDensity)
        .f("uFloor", ori.floorY)
        .f("uShadow", p.shadow * s.shadows)
        .f("uShadowSoft", s.shadowSoftness)
        .f("uFocalDist", focalDist)
        .f("uDofStrength", dofAmount)
        .f("uKineticWarmth", s.kineticWarmth)
        .f("uRayGain", p.rayGain * s.lightRays)
        .f("uGoldAmt", p.gold * s.lightRays)
        .f("uEchoPhase", s.echoPhase)
        .f("uEnergy", s.energy)
        .f("uRoomDepth", ori.roomDepth)
        .f("uHorizonY", ori.horizonY)
        .f("uSpatialPlacement", s.spatialPlacement)
        .f("uRoomMapOn", s.roomMapOn ? 1 : 0)
        .f("uRoomPlaneStr", s.roomPlaneStrength)
        .f("uScanActive", s.scanActive ? 1 : 0)
        .f("uScanSweep", s.scanSweep)
        .f("uTime", s.time)
        .i("uMantraCount", this.mantraCount)
        .f("uMantraShare", s.mantraShare)
        .f3("uBase", p.base)
        .f3("uHead", p.head)
        .f3("uTail", p.tail)
        .f3("uKineticHot", p.kineticHot)
        .f3("uKineticCool", p.kineticCool)
        .f3("uRayColor", p.rayColor)
        .v4v("uHot", s.hot)
        .v3v("uHotColor", s.hotColor);
      return prog;
    };

    const bindGlyphs = (prog: Program) =>
      bindScene(prog)
        .m4("uVP", vp)
        .tex("uAtlasTex", 1, this.atlas)
        .f2("uAtlas", ATLAS_COLS, ATLAS_ROWS)
        .i("uRandomCount", RANDOM_GLYPHS)
        .f("uCrtMicro", s.crtMicroMask);

    // ── Pass 1: 3D Living Code Scene -> MRT (Color RGBA16F + Optical CoC RG16F) ──
    gl.bindVertexArray(this.vao);
    this.pass(this.scene);
    gl.disable(gl.BLEND);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 1]);
    gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);

    if (s.underlayOpacity > 0.01) {
      this.progs.underlay
        .use()
        .tex("uVideo", 0, this.video)
        .f("uOpacity", s.underlayOpacity)
        .f("uNatural", 0.0)
        .f("uDewarp", s.dewarp)
        .i("uMirror", s.mirror ? 1 : 0);
      this.fullscreen();
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    // ── Unified 3D Reconstructed Room Polygon Mesh (Real 360° World Scan Mesh + Point Cloud) ──
    const isActivelyAligning = s.scanInfo.state === "aligning";
    const wantPolygon =
      (isActivelyAligning && s.allowScanVisuals) ||
      (s.roomMapOn && (s.roomRenderMode === "polygon" || s.roomRenderMode === "hybrid"));
    const wantCloud =
      (isActivelyAligning && s.allowScanVisuals) ||
      (s.roomMapOn && (s.roomRenderMode === "pointcloud" || s.roomRenderMode === "hybrid"));

    if (wantPolygon && s.scanInfo.pointsCount > 60) {
      const scanAlpha = isActivelyAligning
        ? 0.85
        : s.roomRenderMode === "polygon"
          ? 0.65 * s.roomPlaneStrength
          : 0.34 * s.roomPlaneStrength;
      gl.bindVertexArray(this.scanVao);
      this.progs.scanMesh
        .use()
        .tex("uScanPos", 0, this.scanPosTex)
        .tex("uScanMeta", 1, this.scanMetaTex)
        .m4("uVP", vp)
        .f3("uCam", cam)
        .f3("uBase", p.base)
        .f3("uKineticHot", p.kineticHot)
        .f("uTime", s.time)
        .f("uMeshAlpha", scanAlpha)
        .f("uArMode", isActivelyAligning ? 0.6 : 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, this.scanVerts);
      gl.bindVertexArray(this.vao);
    } else if (wantPolygon) {
      const meshAlpha = isActivelyAligning
        ? 0.90
        : s.roomRenderMode === "polygon"
          ? 0.64 * s.roomPlaneStrength
          : 0.30 * s.roomPlaneStrength;
      gl.bindVertexArray(this.meshVao);
      bindScene(this.progs.mesh).m4("uVP", vp).f("uMeshAlpha", meshAlpha);
      gl.drawArrays(gl.TRIANGLES, 0, this.meshVerts);
      gl.bindVertexArray(this.vao);
    }

    if (wantCloud) {
      const cloudAlpha = isActivelyAligning
        ? 0.95
        : s.roomRenderMode === "pointcloud"
          ? 0.72 * s.roomPlaneStrength
          : 0.36 * s.roomPlaneStrength;
      bindScene(this.progs.cloud)
        .m4("uVP", vp)
        .i2("uMapDim", MAP_W, MAP_H)
        .f("uPx", h)
        .f("uCloudAlpha", cloudAlpha);
      gl.drawArrays(gl.POINTS, 0, MAP_W * MAP_H);
    }

    // ── Cinematic Volumetric Light Shafts with Real Crepuscular Dancer Shadows ──
    if (s.lightRays * p.rayGain > 0.02) {
      const sh = this.progs.shaft
        .use()
        .tex("uState", 0, state)
        .f4("uFrame", FRAME.x, ori.floorY + 0.05, FRAME.w, FRAME.h)
        .m4("uVP", vp)
        .f3("uCam", cam)
        .f3("uCamR", basis.right)
        .f3("uCamU", basis.up)
        .f3("uLight", light)
        .f("uFloor", ori.floorY)
        .f("uShadow", p.shadow * s.shadows)
        .v4v("uHot", s.hot)
        .v3v("uHotColor", s.hotColor)
        .f3("uRayColor", p.rayColor)
        .f3("uKineticHot", p.kineticHot)
        .f("uTime", s.time)
        .f("uAmount", p.rayGain * s.lightRays * 0.85);
      sh.i("uHalo", 0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 7);
      sh.i("uHalo", 1);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 6);
    }

    // ── 3D Volumetric Sacred Geometry occupying room volume ──
    if (s.geometry > 0.01) {
      bindScene(this.progs.geo)
        .m4("uVP", vp)
        .tex("uGeo", 1, this.geo)
        .fv("uW", s.weights)
        .f("uSpin", p.geoSpin)
        .f("uScale", p.geoScale)
        .f("uBright", p.geoBright * s.geometry * 1.12)
        .f("uPx", h)
        .f("uGeoDepthZ", p.geoDepthZ);
      gl.drawArrays(gl.POINTS, 0, GEO_POINTS * 2);
    }

    // ── 6-Branch 3D Code Curtains + Real 3D Scanned Room Matrix Code Shell + Reflective Floor ──
    const hasWorldScan = s.scanInfo.pointsCount > 60;
    const lat = bindGlyphs(this.progs.lattice);
    lat
      .tex("uScanPos", 5, this.scanPosTex)
      .tex("uScanMeta", 6, this.scanMetaTex)
      .f("uHasWorldScan", hasWorldScan ? 1.0 : 0.0)
      .fv("uW", s.weights)
      .f("uFold", p.fold)
      .f("uFoldFreq", p.foldFreq)
      .f("uReflect", p.reflect * s.reflections);

    const drawLattice = (kind: number, cols: number, rows: number, amount: number) => {
      lat.i("uKind", kind).i2("uDim", cols, rows).f("uAmount", amount);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cols * rows);
    };
    // When a real 3D room scan is active, soften generic abstract back-wall slightly so real scanned architecture leads!
    drawLattice(0, 136, 52, p.wall * (hasWorldScan && s.roomMapOn ? 0.56 : 1.0));
    drawLattice(1, 112, 46, p.mid * (hasWorldScan && s.roomMapOn ? 0.72 : 1.0));
    if (s.roomMapOn || s.scanActive) {
      drawLattice(4, hasWorldScan ? SCAN_COLS : 128, hasWorldScan ? SCAN_ROWS : 46, hasWorldScan ? 1.22 : 1.0);
    }
    drawLattice(2, 128, 36, 1.0); // Reflective perspective floor

    // ── Hanging 3D Air Matrix Rain Strings suspended throughout the 3D room volume ──
    const airAmt = p.air * s.airRain;
    if (airAmt > 0.02) {
      bindGlyphs(this.progs.air)
        .f3("uCamR", basis.right)
        .f3("uCamU", basis.up)
        .i("uStrands", AIR_STRANDS)
        .i("uPerStrand", AIR_PER_STRAND)
        .f("uAirAmt", airAmt);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, AIR_STRANDS * AIR_PER_STRAND);
    }

    // ── Organized 3D Upright Matrix Rain Micro-Streams (anchored to room columns & scanned 3D edges) ──
    const partAmt = p.particles * s.deityParticles;
    if (partAmt > 0.02) {
      bindGlyphs(this.progs.particles)
        .tex("uScanPos", 5, this.scanPosTex)
        .tex("uScanMeta", 6, this.scanMetaTex)
        .f("uHasWorldScan", hasWorldScan ? 1.0 : 0.0)
        .f3("uCamR", basis.right)
        .f3("uCamU", basis.up)
        .i("uCount", DEITY_PARTICLE_COUNT)
        .f("uParticleAmt", partAmt);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, DEITY_PARTICLE_COUNT);
    }

    // ── Sculpted 3D Dancers placed realistically in 3D space via scanned room depth ──
    const fig = bindGlyphs(this.progs.figure);
    fig.i2("uDim", this.gridX, this.gridY).f("uReflect", p.reflect * s.reflections);
    const drawFigure = (layer: number, mirror: number) => {
      const step = layer === 1 ? 2 : 1;
      fig.i("uLayer", layer).f("uMirrorPass", mirror);
      gl.drawArraysInstanced(
        gl.TRIANGLE_STRIP,
        0,
        4,
        Math.ceil(this.gridX / step) * Math.ceil(this.gridY / step),
      );
    };
    drawFigure(2, 0);
    drawFigure(1, 0);
    drawFigure(0, 0);
    drawFigure(0, 1);

    // ── Near foreground macro rain columns (creamy DoF bokeh) ──
    bindGlyphs(this.progs.lattice)
      .fv("uW", s.weights)
      .f("uFold", p.fold)
      .f("uFoldFreq", p.foldFreq)
      .f("uReflect", p.reflect * s.reflections)
      .i("uKind", 3)
      .i2("uDim", 40, 26)
      .f("uAmount", 0.94);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 40 * 26);

    // ── Live 3D Reconstructed Room Wireframe & Camera Alignment Guide (hidden in Projector Mode) ──
    const showRoomMesh =
      s.allowScanVisuals &&
      (s.showGuide ||
        s.scanInfo.state === "scanning" ||
        s.scanInfo.state === "processing" ||
        s.scanInfo.state === "aligning");
    if (showRoomMesh) {
      this.buildRoomWireframe(
        ori.floorY,
        ori.roomDepth,
        s.fittedRoom,
        s.scanInfo,
        s.scanInfo.state === "aligning" || s.showGuide,
      );
      gl.bindVertexArray(this.guideVao);
      this.progs.guide.use().m4("uVP", vp);
      gl.drawArrays(gl.LINES, 0, this.guideVerts);
      gl.bindVertexArray(this.vao);
    }

    // ── Console-only 3D Orbit Pivot Crosshair Marker (never shown in Projector Mode) ──
    if (s.pivotMarker && s.pivotMarker.alpha > 0.01) {
      this.drawGizmos(vp, s.pivotMarker, null);
    }

    // ── Pass 2: Real Optical Depth of Field (Vogel Disc Bokeh) ──
    gl.disable(gl.BLEND);
    this.pass(this.dofOut);
    const maxBokehPx = Math.min(18.0, (h / 1080) * 11.0 * dofAmount);
    this.progs.dof
      .use()
      .tex("uScene", 0, this.scene!.tex)
      .tex("uCoc", 1, this.scene!.cocTex!)
      .f2("uTexel", 1 / w, 1 / h)
      .f("uMaxRadius", maxBokehPx);
    this.fullscreen();

    // ── Pass 3: Dual-Kawase Vacuum-Tube Phosphor Halation Bloom ──
    let src: Target = this.dofOut!;
    const down = this.progs.down.use();
    for (const t of this.bloom) {
      this.pass(t);
      down.tex("uTex", 0, src.tex).f2("uTexel", 0.5 / t.w, 0.5 / t.h);
      this.fullscreen();
      src = t;
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const up = this.progs.up.use();
    for (let i = this.bloom.length - 2; i >= 0; i--) {
      const from = this.bloom[i + 1];
      this.pass(this.bloom[i]);
      up.tex("uTex", 0, from.tex).f2("uTexel", 1 / from.w, 1 / from.h).f("uWeight", 0.84);
      this.fullscreen();
    }

    // ── Pass 3b: Subtle Cinematic Anamorphic Lens Flare Streaks (High-Threshold Optical Glint) ──
    gl.disable(gl.BLEND);
    const stProg = this.progs.streak.use();
    this.pass(this.streak[0]);
    stProg.tex("uTex", 0, this.bloom[1].tex).f("uStep", 3.2 / this.streak[0].w).f("uThreshold", 0.72);
    this.fullscreen();
    this.pass(this.streak[1]);
    stProg.tex("uTex", 0, this.streak[0].tex).f("uStep", 8.5 / this.streak[1].w).f("uThreshold", 0.0);
    this.fullscreen();

    // ── Pass 4: Cinema 35mm / AgX-Inspired Filmic Composite ──
    this.pass(null, w, h);
    this.progs.composite
      .use()
      .tex("uScene", 0, this.dofOut!.tex)
      .tex("uBloom", 1, this.bloom[0].tex)
      .tex("uStreak", 2, this.streak[1].tex)
      .f2("uRes", w, h)
      .f3("uHalo", p.halo)
      .f3("uFlare", p.flare)
      .f3("uTubeGlow", p.tubeGlow)
      .f("uTime", s.time)
      .f("uBloomAmt", 0.24 * p.bloom * s.glow)
      .f("uStreakAmt", 0.20 * p.streak * s.anamorphicFlare * s.glow)
      .f("uVintageWarmth", s.vintageWarmth)
      .f("uSaturation", s.saturation)
      .f("uCrtMicro", s.crtMicroMask)
      .f("uExposure", s.exposure)
      .f("uScanlines", s.scanlines)
      .f("uPower", s.power)
      .f("uBypassFilmic", 0.0);
    this.fullscreen();
    return camFrame;
  }

  dispose() {
    this.disposed = true;
    const gl = this.gl;
    if (this.scene) deleteTarget(gl, this.scene);
    if (this.dofOut) deleteTarget(gl, this.dofOut);
    [
      ...this.bloom,
      ...this.streak,
      ...this.state,
      ...this.key,
      this.tmp,
      this.soft,
      this.wideDown,
      this.wideTmp,
      this.wide,
    ].forEach((t) => deleteTarget(gl, t));
    [
      this.video,
      this.atlas,
      this.mantra,
      this.geo,
      this.geoVol,
      this.roomMap,
      this.scanPosTex,
      this.scanMetaTex,
    ].forEach((t) => gl.deleteTexture(t));
    Object.values(this.progs).forEach((p) => gl.deleteProgram(p.p));
    gl.deleteBuffer(this.meshBuf);
    gl.deleteVertexArray(this.meshVao);
    gl.deleteBuffer(this.scanBuf);
    gl.deleteVertexArray(this.scanVao);
    gl.deleteBuffer(this.guideBuf);
    gl.deleteVertexArray(this.guideVao);
    gl.deleteVertexArray(this.vao);
  }
}
