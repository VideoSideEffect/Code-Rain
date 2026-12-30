import type { RoomOrientation } from "./settings";

export const MAP_W = 160;
export const MAP_H = 90;

// Persistent 360° x 132° World-Space 3D Polycam Scan Mesh resolution
export const SCAN_COLS = 128;
export const SCAN_ROWS = 56;
export const SCAN_VERTS = SCAN_COLS * SCAN_ROWS;

export type ScanState = "idle" | "scanning" | "processing" | "aligning" | "mapped";

export interface DetectedStructure {
  x: number;
  z: number;
  w: number;
  h: number;
}

export interface FittedRoomGeometry {
  horizonY: number;
  vanishX: number;
  backWallZ: number;
  leftWallX: number;
  rightWallX: number;
  ceilingH: number;
  recommendedPitch: number;
  recommendedYaw: number;
  pillars: DetectedStructure[];
}

export interface ScanPose {
  origin: [number, number, number];
  yaw: number; // radians, 0 = -Z forward, + right
  pitch: number; // radians, + up
  roll: number; // radians
  fov: number; // degrees
  hasImu: boolean;
}

export type ScanGuideStep = "center" | "left" | "right" | "floor" | "done";

export interface ScanTelemetry {
  state: ScanState;
  progress: number;
  elapsedSec: number;
  durationSec: number;
  framesCaptured: number;
  coverage: number;
  floorPct: number;
  backWallPct: number;
  sideWallsPct: number;
  ceilingPct: number;
  sectors: [number, number, number, number, number];
  detectedHorizon: number;
  vanishX: number;
  planesCount: number;
  pillarsCount: number;
  pointsCount: number;
  trianglesCount: number;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  motionParallaxActive: boolean;
  imuActive: boolean;
  sweepPhase: number;
  processStep: number;
  readyToFinish: boolean;
  guideStep: ScanGuideStep;
  guideChecks: { center: boolean; left: boolean; right: boolean; floor: boolean };
  guidePromptLv: string;
  guidePromptEn: string;
}

export interface SerializedRoomMap {
  version: 2 | 3;
  w: number;
  h: number;
  fitted: FittedRoomGeometry;
  planesCount: number;
  orientation?: Partial<RoomOrientation>;
  dataB64: string;
  scanCols?: number;
  scanRows?: number;
  scanRadiusB64?: string;
  scanMetaB64?: string;
  scanConfB64?: string;
  scanOrigin?: [number, number, number];
}

const ROOM_STORAGE_KEY = "vakuums-room-map-v3";
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

const EL_MIN = -1.12; // ~-64 deg (down toward floor)
const EL_MAX = 1.08; // ~+62 deg (up toward ceiling)

function wrapAngle(a: number) {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

/**
 * Polycam-Style Real-Time World-Space 3D Room Scanner:
 *   1. Tracks real live camera pose via Phone Gyroscope/IMU (when connected) fused with
 *      coarse-to-fine optical flow visual odometry (for any webcam, OBS, or demo feed).
 *   2. Extracts live architectural edges (Sobel gradient + corner features) and multi-frame
 *      motion-parallax disparity depth from every camera frame.
 *   3. Projects & accumulates every scanned surface into a persistent 360° world-space 3D
 *      triangulated mesh (128×56 = 14,080 triangles) anchored in room coordinates, so panning
 *      the phone builds the entire room progressively around you without losing scanned walls!
 *   4. Uploads live vertex positions (RGBA32F) + edge/class/freshness metadata (RGBA8) to WebGL2
 *      for real-time AR see-through mesh rendering AND 3D orbit inspection, while also keeping
 *      the projected 2D room-depth map (`mapRGBA`) synced for dancer spatial placement.
 */
export class RoomScanner {
  private canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;

  private currLuma = new Float32Array(MAP_W * MAP_H);
  private prevLuma = new Float32Array(MAP_W * MAP_H);
  private refLuma: Float32Array | null = null;
  private accumLuma = new Float32Array(MAP_W * MAP_H);
  private frameEdge = new Float32Array(MAP_W * MAP_H);
  private edgeBuf = new Float32Array(MAP_W * MAP_H);
  private cellHits = new Float32Array(MAP_W * MAP_H);

  // Motion-parallax 3D depth accumulator in camera frame
  private motionDepth = new Float32Array(MAP_W * MAP_H);
  private motionConf = new Float32Array(MAP_W * MAP_H);

  // Persistent 360° World-Space 3D Mesh Buffers (128 x 56)
  private worldDirX = new Float32Array(SCAN_VERTS);
  private worldDirY = new Float32Array(SCAN_VERTS);
  private worldDirZ = new Float32Array(SCAN_VERTS);
  private worldRadius = new Float32Array(SCAN_VERTS);
  private worldConf = new Float32Array(SCAN_VERTS);
  private worldEdge = new Float32Array(SCAN_VERTS);
  private worldClass = new Float32Array(SCAN_VERTS); // 0=floor, 0.5=wall/obj, 1.0=ceiling
  private worldFresh = new Float32Array(SCAN_VERTS);
  private worldLuma = new Float32Array(SCAN_VERTS);
  private worldParallaxWeight = new Float32Array(SCAN_VERTS);
  private smoothTmp = new Float32Array(SCAN_VERTS);

  /** Ready-to-upload WebGL RGBA32F world vertex buffer: [x, y, z, confidence] */
  readonly scanPosRGBA = new Float32Array(SCAN_VERTS * 4);
  /** Ready-to-upload WebGL RGBA8 world vertex metadata: [edge, surfaceClass, freshness, luma] */
  readonly scanMetaRGBA = new Uint8Array(SCAN_VERTS * 4);
  scanMeshDirty = true;

  /** Ready-to-upload WebGL RGBA8 projected room-depth map (160x90, bottom-left origin) */
  readonly mapRGBA = new Uint8Array(MAP_W * MAP_H * 4);
  dirty = true;

  state: ScanState = "idle";
  elapsedSec = 0;
  durationSec = 120;
  processElapsed = 0;
  processDuration = 1.4;
  framesCaptured = 0;

  coverage = 0;
  floorPct = 0;
  backWallPct = 0;
  sideWallsPct = 0;
  ceilingPct = 0;
  sectors: [number, number, number, number, number] = [0, 0, 0, 0, 0];

  // Live tracked scanning camera pose (world space)
  scanOrigin: [number, number, number] = [0, -0.8, 6.2];
  yawRad = 0;
  pitchRad = 0;
  rollRad = 0;
  fovDeg = 56;
  aspect = 16 / 9;

  // External phone IMU pose (relative to scan start)
  private imuLastMs = 0;
  private imuBaseYaw: number | null = null;
  private imuRawYaw = 0;
  private imuRawPitch = 0;
  private imuPitchZero = 0;

  private baseline = 0;
  private motionParallaxHits = 0;
  pointsCount = 0;
  trianglesCount = 0;

  detectedHorizon = 0.54;
  vanishX = 0.5;
  planesCount = 4;
  sweepPhase = 0;

  fitted: FittedRoomGeometry = {
    horizonY: 0.54,
    vanishX: 0.5,
    backWallZ: -5.2,
    leftWallX: -9.6,
    rightWallX: 9.6,
    ceilingH: 8.6,
    recommendedPitch: 0.02,
    recommendedYaw: 0.0,
    pillars: [],
  };

  constructor() {
    this.canvas.width = MAP_W;
    this.canvas.height = MAP_H;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true })!;
    this.precomputeWorldDirections();
    this.initDefaultSyntheticRoom();
    this.tryRestoreFromStorage();
  }

  private precomputeWorldDirections() {
    for (let r = 0; r < SCAN_ROWS; r++) {
      // r=0 -> bottom (EL_MIN), r=SCAN_ROWS-1 -> top (EL_MAX)
      const v = r / (SCAN_ROWS - 1);
      const el = EL_MIN + (EL_MAX - EL_MIN) * v;
      const cosEl = Math.cos(el);
      const sinEl = Math.sin(el);
      for (let c = 0; c < SCAN_COLS; c++) {
        // Full 360° azimuth: c = SCAN_COLS/2 corresponds to az = 0 (-Z forward)
        const u = c / SCAN_COLS;
        const az = (u - 0.5) * Math.PI * 2;
        const idx = r * SCAN_COLS + c;
        this.worldDirX[idx] = Math.sin(az) * cosEl;
        this.worldDirY[idx] = sinEl;
        this.worldDirZ[idx] = -Math.cos(az) * cosEl;
      }
    }
  }

  /** Computes clean architectural box-room intersection radius along world ray (dx, dy, dz). */
  private roomPriorAt(dx: number, dy: number, dz: number, floorY: number, roomDepth: number): { r: number; cls: number } {
    const ox = this.scanOrigin[0];
    const oy = this.scanOrigin[1];
    const oz = this.scanOrigin[2];
    const ceilY = floorY + this.fitted.ceilingH;
    const halfW = Math.max(6.8, roomDepth * 0.92);
    const backZ = -Math.max(4.5, roomDepth * 0.62);
    const frontZ = oz + Math.max(4.5, roomDepth * 0.55);

    let r = 18.0;
    let cls = 0.5;

    if (dy < -0.02) {
      const tf = (floorY - oy) / dy;
      if (tf > 0.6 && tf < r) {
        r = tf;
        cls = 0.14;
      }
    }
    if (dy > 0.02) {
      const tc = (ceilY - oy) / dy;
      if (tc > 0.6 && tc < r) {
        r = tc;
        cls = 0.86;
      }
    }
    if (dx > 0.01) {
      const tr = (halfW - ox) / dx;
      if (tr > 0.6 && tr < r) {
        r = tr;
        cls = 0.5;
      }
    } else if (dx < -0.01) {
      const tl = (-halfW - ox) / dx;
      if (tl > 0.6 && tl < r) {
        r = tl;
        cls = 0.5;
      }
    }
    if (dz < -0.01) {
      const tb = (backZ - oz) / dz;
      if (tb > 0.6 && tb < r) {
        r = tb;
        cls = 0.5;
      }
    } else if (dz > 0.01) {
      const tfr = (frontZ - oz) / dz;
      if (tfr > 0.6 && tfr < r) {
        r = tfr;
        cls = 0.5;
      }
    }
    return { r: clamp(r, 1.8, 22.0), cls };
  }

  private resetWorldMesh(floorY = -4.3, roomDepth = 9.0, initConf = 0) {
    this.scanOrigin = [0, floorY + 3.2, 6.2];
    for (let i = 0; i < SCAN_VERTS; i++) {
      const { r, cls } = this.roomPriorAt(
        this.worldDirX[i],
        this.worldDirY[i],
        this.worldDirZ[i],
        floorY,
        roomDepth,
      );
      this.worldRadius[i] = r;
      this.worldClass[i] = cls;
      this.worldConf[i] = initConf;
      this.worldEdge[i] = 0;
      this.worldFresh[i] = 0;
      this.worldLuma[i] = 0.18;
      this.worldParallaxWeight[i] = 0;
    }
    this.packWorldMeshBuffers();
  }

  private packWorldMeshBuffers() {
    const ox = this.scanOrigin[0];
    const oy = this.scanOrigin[1];
    const oz = this.scanOrigin[2];
    const pos = this.scanPosRGBA;
    const meta = this.scanMetaRGBA;

    for (let i = 0; i < SCAN_VERTS; i++) {
      const r = this.worldRadius[i];
      const o = i * 4;
      pos[o] = ox + this.worldDirX[i] * r;
      pos[o + 1] = oy + this.worldDirY[i] * r;
      pos[o + 2] = oz + this.worldDirZ[i] * r;
      pos[o + 3] = this.worldConf[i];

      meta[o] = Math.round(clamp(this.worldEdge[i], 0, 1) * 255);
      meta[o + 1] = Math.round(clamp(this.worldClass[i], 0, 1) * 255);
      meta[o + 2] = Math.round(clamp(this.worldFresh[i], 0, 1) * 255);
      meta[o + 3] = Math.round(clamp(this.worldLuma[i], 0, 1) * 255);
    }
    this.scanMeshDirty = true;
  }

  /** Receives live phone gyroscope orientation (radians) from PhoneCameraSender over LAN. */
  setExternalPose(yaw: number, pitch: number, roll: number) {
    this.imuRawYaw = yaw;
    this.imuRawPitch = pitch;
    this.imuLastMs = performance.now();
    if (this.state === "scanning") {
      if (this.imuBaseYaw === null) {
        this.imuBaseYaw = yaw;
        this.imuPitchZero = pitch * 0.25;
      }
      this.yawRad = wrapAngle(yaw - this.imuBaseYaw);
      this.pitchRad = clamp(pitch - this.imuPitchZero, -1.05, 1.05);
      this.rollRad = clamp(roll, -0.7, 0.7);
    }
  }

  /** Allows Demo mode to feed exact synthetic sweep angle so demo scan matches camera motion 1:1. */
  setDemoSweepPose(yawDeg: number, pitchDeg: number) {
    if (this.isImuActive()) return;
    this.yawRad = (yawDeg * Math.PI) / 180;
    this.pitchRad = (pitchDeg * Math.PI) / 180;
    this.rollRad = 0;
  }

  isImuActive(): boolean {
    return performance.now() - this.imuLastMs < 1500;
  }

  getLivePose(): ScanPose {
    return {
      origin: [...this.scanOrigin] as [number, number, number],
      yaw: this.yawRad,
      pitch: this.pitchRad,
      roll: this.rollRad,
      fov: this.fovDeg,
      hasImu: this.isImuActive(),
    };
  }

  /** Raycasts a world ray against the scanned 3D world mesh for pivot-on-click orbiting! */
  raycastWorldMesh(
    rayOrigin: [number, number, number],
    rayDir: [number, number, number],
  ): [number, number, number] | null {
    // Only raycast mesh if we actually have scanned vertices
    if (this.pointsCount < 40) return null;
    const pos = this.scanPosRGBA;
    let bestDist = Infinity;
    let bestHit: [number, number, number] | null = null;
    // Fast strided ray-to-vertex cone intersection (sub-0.3ms!)
    for (let r = 0; r < SCAN_ROWS; r += 2) {
      for (let c = 0; c < SCAN_COLS; c += 2) {
        const idx = (r * SCAN_COLS + c) * 4;
        if (pos[idx + 3] < 0.12) continue;
        const vx = pos[idx] - rayOrigin[0];
        const vy = pos[idx + 1] - rayOrigin[1];
        const vz = pos[idx + 2] - rayOrigin[2];
        const t = vx * rayDir[0] + vy * rayDir[1] + vz * rayDir[2];
        if (t < 1.2 || t > 38.0 || t >= bestDist) continue;
        const px = vx - rayDir[0] * t;
        const py = vy - rayDir[1] * t;
        const pz = vz - rayDir[2] * t;
        const perpSq = px * px + py * py + pz * pz;
        const tol = 0.055 * t;
        if (perpSq < tol * tol) {
          bestDist = t;
          bestHit = [pos[idx], pos[idx + 1], pos[idx + 2]];
        }
      }
    }
    return bestHit;
  }

  initDefaultSyntheticRoom() {
    this.detectedHorizon = 0.54;
    this.vanishX = 0.5;
    this.planesCount = 4;
    this.coverage = 0;
    this.floorPct = 0;
    this.backWallPct = 0;
    this.sideWallsPct = 0;
    this.ceilingPct = 0;
    this.sectors = [0, 0, 0, 0, 0];
    this.yawRad = 0;
    this.pitchRad = 0;
    this.rollRad = 0;
    this.baseline = 0;
    this.motionParallaxHits = 0;
    this.pointsCount = 0;
    this.trianglesCount = 0;
    this.refLuma = null;
    this.motionDepth.fill(0);
    this.motionConf.fill(0);
    this.fitted = {
      horizonY: 0.54,
      vanishX: 0.5,
      backWallZ: -5.2,
      leftWallX: -9.6,
      rightWallX: 9.6,
      ceilingH: 8.6,
      recommendedPitch: 0.02,
      recommendedYaw: 0.0,
      pillars: [],
    };
    this.state = "idle";
    this.resetWorldMesh(-4.3, 9.0, 0.0);
    this.bakeMapFromStructure(0.54, 0.5, false);
  }

  startScan(durationSec: number, orientation?: RoomOrientation) {
    this.state = "scanning";
    this.durationSec = Math.max(8, durationSec);
    this.elapsedSec = 0;
    this.processElapsed = 0;
    this.framesCaptured = 0;
    this.coverage = 0;
    this.floorPct = 0;
    this.backWallPct = 0;
    this.sideWallsPct = 0;
    this.ceilingPct = 0;
    this.sectors = [0, 0, 0, 0, 0];
    this.yawRad = 0;
    this.pitchRad = 0;
    this.rollRad = 0;
    this.imuBaseYaw = this.isImuActive() ? this.imuRawYaw : null;
    this.imuPitchZero = this.isImuActive() ? this.imuRawPitch * 0.2 : 0;
    this.fovDeg = orientation?.camFov ?? 56;
    this.baseline = 0;
    this.motionParallaxHits = 0;
    this.pointsCount = 0;
    this.trianglesCount = 0;
    this.sweepPhase = 0;
    this.refLuma = null;
    this.accumLuma.fill(0);
    this.frameEdge.fill(0);
    this.edgeBuf.fill(0);
    this.cellHits.fill(0);
    this.motionDepth.fill(0.6);
    this.motionConf.fill(0);
    this.fitted.pillars = [];
    this.mapRGBA.fill(0);
    this.dirty = true;
    this.resetWorldMesh(orientation?.floorY ?? -4.3, orientation?.roomDepth ?? 9.0, 0.0);
  }

  beginProcessing() {
    if (this.state !== "scanning") return;
    this.bilateralSmoothWorldMesh(2);
    this.computeStructuralMap(true);
    this.packWorldMeshBuffers();
    this.state = "processing";
    this.processElapsed = 0;
  }

  tickProcessing(dt: number): { enteredAlign: boolean; recommendedOrientation?: Partial<RoomOrientation> } {
    if (this.state !== "processing") return { enteredAlign: false };
    this.processElapsed += dt;
    this.sweepPhase = (this.processElapsed / this.processDuration) % 1;
    // Gently decay freshness during processing
    for (let i = 0; i < SCAN_VERTS; i++) {
      this.worldFresh[i] = Math.max(0, this.worldFresh[i] - dt * 1.1);
    }
    this.packWorldMeshBuffers();
    if (this.processElapsed >= this.processDuration) {
      this.bilateralSmoothWorldMesh(1);
      this.computeStructuralMap(true);
      this.packWorldMeshBuffers();
      this.state = "aligning";
      return {
        enteredAlign: true,
        recommendedOrientation: {
          horizonY: +this.fitted.horizonY.toFixed(3),
          camPitch: +this.fitted.recommendedPitch.toFixed(3),
          camYaw: +this.fitted.recommendedYaw.toFixed(3),
          showGuide: true,
        },
      };
    }
    return { enteredAlign: false };
  }

  /** Directly finalizes the 3D world mesh, auto-fits orientation, and activates live Matrix 3D projection! */
  finishAndActivateLive(orientation: RoomOrientation): Partial<RoomOrientation> {
    this.bilateralSmoothWorldMesh(2);
    this.computeStructuralMap(true);
    for (let i = 0; i < SCAN_VERTS; i++) this.worldFresh[i] = 0;
    this.packWorldMeshBuffers();
    this.state = "mapped";
    this.coverage = Math.max(this.coverage, 0.85);
    const recommended: Partial<RoomOrientation> = {
      horizonY: +this.fitted.horizonY.toFixed(3),
      camPitch: +this.fitted.recommendedPitch.toFixed(3),
      camYaw: +this.fitted.recommendedYaw.toFixed(3),
      showGuide: false,
    };
    this.saveToStorage({ ...orientation, ...recommended });
    return recommended;
  }

  confirmAlignmentAndGoLive(orientation: RoomOrientation) {
    this.state = "mapped";
    this.coverage = Math.max(this.coverage, 0.85);
    for (let i = 0; i < SCAN_VERTS; i++) this.worldFresh[i] = 0;
    this.packWorldMeshBuffers();
    this.saveToStorage(orientation);
  }

  enterAlignment() {
    if (this.state === "mapped" || this.state === "idle") {
      this.state = "aligning";
    }
  }

  cancelScan() {
    this.state = this.pointsCount > 300 ? "mapped" : "idle";
    for (let i = 0; i < SCAN_VERTS; i++) this.worldFresh[i] = 0;
    this.packWorldMeshBuffers();
  }

  /** Estimates global camera pan/tilt shift (in MAP_W x MAP_H pixels) via coarse-to-fine SSD matching. */
  private estimateGlobalMotion(): [number, number] {
    const ox = 24;
    const oy = 14;
    const cols = MAP_W - 48;
    const rows = MAP_H - 28;
    let best = 1e12;
    let bdx = 0;
    let bdy = 0;

    for (let dy = -10; dy <= 10; dy += 2) {
      for (let dx = -16; dx <= 16; dx += 2) {
        let ssd = 0;
        for (let j = 0; j < rows; j += 5) {
          const y = oy + j;
          const py = clamp(y + dy, 0, MAP_H - 1);
          for (let i = 0; i < cols; i += 6) {
            const x = ox + i;
            const px = clamp(x + dx, 0, MAP_W - 1);
            const d = this.currLuma[y * MAP_W + x] - this.prevLuma[py * MAP_W + px];
            ssd += d * d;
          }
        }
        if (ssd < best) {
          best = ssd;
          bdx = dx;
          bdy = dy;
        }
      }
    }

    const cdx = bdx;
    const cdy = bdy;
    for (let dy = cdy - 1; dy <= cdy + 1; dy++) {
      for (let dx = cdx - 1; dx <= cdx + 1; dx++) {
        let ssd = 0;
        for (let j = 0; j < rows; j += 4) {
          const y = oy + j;
          const py = clamp(y + dy, 0, MAP_H - 1);
          for (let i = 0; i < cols; i += 4) {
            const x = ox + i;
            const px = clamp(x + dx, 0, MAP_W - 1);
            const d = this.currLuma[y * MAP_W + x] - this.prevLuma[py * MAP_W + px];
            ssd += d * d;
          }
        }
        if (ssd < best) {
          best = ssd;
          bdx = dx;
          bdy = dy;
        }
      }
    }
    return [bdx, bdy];
  }

  /** Computes per-frame Sobel edge map on current camera frame for sharp architectural edge locking. */
  private computeFrameEdges() {
    const L = this.currLuma;
    const E = this.frameEdge;
    E.fill(0);
    for (let y = 1; y < MAP_H - 1; y++) {
      for (let x = 1; x < MAP_W - 1; x++) {
        const tl = L[(y - 1) * MAP_W + (x - 1)];
        const tc = L[(y - 1) * MAP_W + x];
        const tr = L[(y - 1) * MAP_W + (x + 1)];
        const ml = L[y * MAP_W + (x - 1)];
        const mr = L[y * MAP_W + (x + 1)];
        const bl = L[(y + 1) * MAP_W + (x - 1)];
        const bc = L[(y + 1) * MAP_W + x];
        const br = L[(y + 1) * MAP_W + (x + 1)];
        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        E[y * MAP_W + x] = clamp(Math.hypot(gx, gy) * 1.45, 0, 1);
      }
    }
  }

  /** Computes motion-parallax disparity depth against the rolling keyframe whenever the camera translates/pans. */
  private accumulateMotionParallax(mx: number, my: number) {
    const ref = this.refLuma;
    if (!ref || this.baseline < 3.2) return;

    const step = 3;
    for (let y = 4; y < MAP_H - 4; y += step) {
      for (let x = 4; x < MAP_W - 4; x += step) {
        let mean = 0;
        for (let b = 0; b < 3; b++) {
          for (let a = 0; a < 3; a++) mean += this.currLuma[(y + b) * MAP_W + (x + a)];
        }
        mean /= 9;
        let varr = 0;
        for (let b = 0; b < 3; b++) {
          for (let a = 0; a < 3; a++) {
            const d = this.currLuma[(y + b) * MAP_W + (x + a)] - mean;
            varr += d * d;
          }
        }
        const tex = Math.sqrt(varr / 9);
        if (tex < 0.015) continue;

        let best = 1e12;
        let bddx = 0;
        let bddy = 0;
        for (let ddy = -3; ddy <= 3; ddy += 2) {
          for (let ddx = -10; ddx <= 10; ddx += 2) {
            let ssd = 0;
            for (let b = 0; b < 3; b += 2) {
              const cy = clamp(y + b + Math.round(my) + ddy, 0, MAP_H - 1);
              for (let a = 0; a < 3; a += 2) {
                const cx = clamp(x + a + Math.round(mx) + ddx, 0, MAP_W - 1);
                const d = this.currLuma[(y + b) * MAP_W + (x + a)] - ref[cy * MAP_W + cx];
                ssd += d * d;
              }
            }
            if (ssd < best) {
              best = ssd;
              bddx = ddx;
              bddy = ddy;
            }
          }
        }

        const disp = Math.abs(bddx) + Math.abs(bddy) * 0.5;
        if (disp < 1.0) continue;

        const relNearness = clamp(disp / Math.max(4.0, this.baseline * 0.52), 0.04, 1.0);
        const depthNorm = clamp(1.0 - Math.pow(relNearness, 0.72), 0.08, 0.96);
        const trust = clamp(tex * 8.0, 0.16, 1.0);

        for (let b = 0; b < step && y + b < MAP_H; b++) {
          for (let a = 0; a < step && x + a < MAP_W; a++) {
            const idx = (y + b) * MAP_W + (x + a);
            const prevC = this.motionConf[idx];
            const nextC = Math.min(1.0, prevC + 0.26 * trust);
            this.motionDepth[idx] =
              prevC < 0.05 ? depthNorm : this.motionDepth[idx] + (depthNorm - this.motionDepth[idx]) * (0.34 * trust);
            this.motionConf[idx] = nextC;
            this.cellHits[idx] = Math.min(1.0, this.cellHits[idx] + 0.2 * trust);
          }
        }
        this.motionParallaxHits++;
      }
    }
  }

  /** Projects the current live camera frame into the persistent 360° world-space 3D mesh! */
  private integrateFrameIntoWorldMesh(dt: number, orientation: RoomOrientation, motionMag: number) {
    const floorY = orientation.floorY;
    const roomDepth = orientation.roomDepth;
    this.fovDeg = orientation.camFov;

    // Build live camera orthonormal basis (F forward, R right, U up) from (yawRad, pitchRad, rollRad)
    const cp = Math.cos(this.pitchRad);
    const sp = Math.sin(this.pitchRad);
    const cy = Math.cos(this.yawRad);
    const sy = Math.sin(this.yawRad);
    const Fx = sy * cp;
    const Fy = sp;
    const Fz = -cy * cp;

    // R0 = normalize(cross(F, [0,1,0])) = normalize([-Fz, 0, Fx])
    const rLen = Math.hypot(-Fz, Fx) || 1;
    const R0x = -Fz / rLen;
    const R0y = 0;
    const R0z = Fx / rLen;
    // U0 = cross(R0, F)
    const U0x = R0y * Fz - R0z * Fy;
    const U0y = R0z * Fx - R0x * Fz;
    const U0z = R0x * Fy - R0y * Fx;

    const cr = Math.cos(this.rollRad);
    const sr = Math.sin(this.rollRad);
    const Rx = R0x * cr + U0x * sr;
    const Ry = R0y * cr + U0y * sr;
    const Rz = R0z * cr + U0z * sr;
    const Ux = -R0x * sr + U0x * cr;
    const Uy = -R0y * sr + U0y * cr;
    const Uz = -R0z * sr + U0z * cr;

    const tanHalfY = Math.tan((this.fovDeg * Math.PI) / 360);
    const tanHalfX = tanHalfY * this.aspect;
    const freshDecay = Math.exp(-dt * 1.65);
    const speedBoost = 1.0 + Math.min(1.8, motionMag * 0.28);

    let activeVerts = 0;
    let floorScanned = 0, floorTotal = 0;
    let backScanned = 0, backTotal = 0;
    let sideScanned = 0, sideTotal = 0;
    let ceilScanned = 0, ceilTotal = 0;
    const secHit = [0, 0, 0, 0, 0];
    const secTot = [0, 0, 0, 0, 0];

    for (let r = 0; r < SCAN_ROWS; r++) {
      for (let c = 0; c < SCAN_COLS; c++) {
        const idx = r * SCAN_COLS + c;
        this.worldFresh[idx] *= freshDecay;

        const dx = this.worldDirX[idx];
        const dy = this.worldDirY[idx];
        const dz = this.worldDirZ[idx];

        const lz = dx * Fx + dy * Fy + dz * Fz;
        if (lz > 0.16) {
          const lx = dx * Rx + dy * Ry + dz * Rz;
          const ly = dx * Ux + dy * Uy + dz * Uz;
          const ndcX = lx / lz / tanHalfX;
          const ndcY = ly / lz / tanHalfY;

          if (Math.abs(ndcX) <= 0.96 && Math.abs(ndcY) <= 0.96) {
            const u = ndcX * 0.5 + 0.5;
            const v = 0.5 - ndcY * 0.5;
            const px = clamp(Math.round(u * (MAP_W - 1)), 1, MAP_W - 2);
            const py = clamp(Math.round(v * (MAP_H - 1)), 1, MAP_H - 2);
            const pi = py * MAP_W + px;

            const edge = this.frameEdge[pi];
            const luma = this.currLuma[pi];
            const mConf = this.motionConf[pi];
            const mDepth = this.motionDepth[pi];

            // Center-weighted camera painting envelope (natural Polycam frontier feel)
            const centerFalloff = clamp(1.0 - Math.hypot(ndcX * 0.72, ndcY * 0.78), 0.18, 1.0);
            const prevConf = this.worldConf[idx];

            // Architectural prior + real motion-parallax depth + edge relief
            const prior = this.roomPriorAt(dx, dy, dz, floorY, roomDepth);
            let targetR = prior.r;
            if (mConf > 0.08) {
              const rParallax = 2.4 + mDepth * (roomDepth * 1.12);
              const wP = clamp(mConf * 0.74, 0.1, 0.78);
              targetR = prior.r * (1 - wP) + rParallax * wP;
              this.worldParallaxWeight[idx] = Math.min(1, this.worldParallaxWeight[idx] + mConf * 0.25);
            }
            // Subtle crisp structural relief on detected edges/corners so furniture & columns pop in 3D
            if (prior.cls > 0.25 && prior.cls < 0.75) {
              targetR = clamp(targetR - edge * 0.75 - Math.max(0, luma - 0.35) * 0.55, 2.0, 21.0);
            }

            if (prevConf < 0.04) {
              this.worldRadius[idx] = targetR;
              this.worldLuma[idx] = luma;
              this.worldEdge[idx] = edge;
              this.worldClass[idx] = prior.cls;
            } else {
              const blend = clamp((0.18 + mConf * 0.24) * centerFalloff, 0.06, 0.42);
              this.worldRadius[idx] += (targetR - this.worldRadius[idx]) * blend;
              this.worldLuma[idx] += (luma - this.worldLuma[idx]) * 0.18;
              // Keep sharp architectural edges crisp rather than blurring them out
              this.worldEdge[idx] = Math.max(this.worldEdge[idx] * 0.94, edge);
              this.worldClass[idx] = prior.cls;
            }

            const gain = (0.28 + edge * 0.65 + mConf * 0.48) * centerFalloff * speedBoost * dt * 2.4;
            const nextConf = Math.min(1.0, prevConf + gain);
            this.worldConf[idx] = nextConf;

            // Trigger Polycam scanning frontier highlight when newly forming or newly refined
            if ((prevConf < 0.22 && nextConf >= 0.12) || (edge > 0.25 && prevConf < 0.75) || mConf > 0.35) {
              this.worldFresh[idx] = Math.max(this.worldFresh[idx], 0.65 + 0.35 * centerFalloff);
            }
          }
        }

        // Accumulate real 3D room coverage metrics from the persistent world mesh!
        const conf = this.worldConf[idx];
        const cls = this.worldClass[idx];
        const az = (c / SCAN_COLS - 0.5) * Math.PI * 2;
        const inFrontHemisphere = Math.abs(az) < Math.PI * 0.68;

        if (conf > 0.14) activeVerts++;
        if (inFrontHemisphere) {
          if (cls < 0.3) {
            floorTotal++;
            floorScanned += conf;
          } else if (cls > 0.72) {
            ceilTotal++;
            ceilScanned += conf;
          } else if (Math.abs(az) < 0.48) {
            backTotal++;
            backScanned += conf;
          } else {
            sideTotal++;
            sideScanned += conf;
          }

          // 5 sectors across front ±115° room sweep (L2, L1, C, R1, R2)
          const secIdx = clamp(Math.floor(((az / (Math.PI * 0.68)) * 0.5 + 0.5) * 5), 0, 4);
          secTot[secIdx]++;
          secHit[secIdx] += conf;
        }
      }
    }

    // Count real built triangles (each quad with 4 confident corners = 2 triangles)
    let builtTris = 0;
    for (let r = 0; r < SCAN_ROWS - 1; r++) {
      for (let c = 0; c < SCAN_COLS; c++) {
        const c1 = (c + 1) % SCAN_COLS;
        const a = this.worldConf[r * SCAN_COLS + c];
        const b = this.worldConf[r * SCAN_COLS + c1];
        const d = this.worldConf[(r + 1) * SCAN_COLS + c];
        const e = this.worldConf[(r + 1) * SCAN_COLS + c1];
        if (a > 0.12 && b > 0.12 && e > 0.12) builtTris++;
        if (a > 0.12 && d > 0.12 && e > 0.12) builtTris++;
      }
    }

    this.pointsCount = activeVerts;
    this.trianglesCount = builtTris;
    this.floorPct = floorTotal ? clamp(floorScanned / floorTotal, 0, 1) : 0;
    this.backWallPct = backTotal ? clamp(backScanned / backTotal, 0, 1) : 0;
    this.sideWallsPct = sideTotal ? clamp(sideScanned / sideTotal, 0, 1) : 0;
    this.ceilingPct = ceilTotal ? clamp(ceilScanned / ceilTotal, 0, 1) : 0;
    for (let s = 0; s < 5; s++) {
      this.sectors[s] = secTot[s] ? clamp(secHit[s] / secTot[s], 0, 1) : 0;
    }
    this.coverage = clamp(
      this.floorPct * 0.28 + this.backWallPct * 0.30 + this.sideWallsPct * 0.28 + this.ceilingPct * 0.14,
      0,
      1,
    );
  }

  /** Edge-preserving bilateral smooth on world-space radii so planar walls stay crisp & corners stay sharp. */
  private bilateralSmoothWorldMesh(iterations = 1) {
    for (let it = 0; it < iterations; it++) {
      this.smoothTmp.set(this.worldRadius);
      for (let r = 1; r < SCAN_ROWS - 1; r++) {
        for (let c = 0; c < SCAN_COLS; c++) {
          const idx = r * SCAN_COLS + c;
          if (this.worldConf[idx] < 0.10) continue;
          const r0 = this.worldRadius[idx];
          const cls0 = this.worldClass[idx];
          let sum = r0 * 2.2;
          let wSum = 2.2;
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              if (dr === 0 && dc === 0) continue;
              const nc = (c + dc + SCAN_COLS) % SCAN_COLS;
              const nIdx = (r + dr) * SCAN_COLS + nc;
              if (this.worldConf[nIdx] < 0.10) continue;
              if (Math.abs(this.worldClass[nIdx] - cls0) > 0.2) continue;
              const rn = this.worldRadius[nIdx];
              const w = Math.exp(-Math.pow((rn - r0) * 0.85, 2));
              sum += rn * w;
              wSum += w;
            }
          }
          this.smoothTmp[idx] = sum / wSum;
        }
      }
      this.worldRadius.set(this.smoothTmp);
    }
  }

  /** Feeds each live camera frame during Stage 1 ("scanning"). */
  ingestFrame(
    source: CanvasImageSource,
    mirror: boolean,
    dt: number,
    orientation: RoomOrientation,
    demoPose?: { yawDeg: number; pitchDeg: number } | null,
  ): { autoProcess: boolean } {
    if (this.state !== "scanning") return { autoProcess: false };

    this.elapsedSec += dt;
    this.sweepPhase = (this.elapsedSec * 0.38) % 1;

    const ctx = this.ctx;
    ctx.save();
    if (mirror) {
      ctx.translate(MAP_W, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(source, 0, 0, MAP_W, MAP_H);
    ctx.restore();
    const img = ctx.getImageData(0, 0, MAP_W, MAP_H).data;

    for (let i = 0; i < MAP_W * MAP_H; i++) {
      this.currLuma[i] = (img[i * 4] * 0.299 + img[i * 4 + 1] * 0.587 + img[i * 4 + 2] * 0.114) / 255;
    }
    this.computeFrameEdges();

    const n = this.framesCaptured++;
    const baseAlpha = n === 0 ? 1 : Math.max(0.025, 1 / Math.min(n + 1, 65));

    let mx = 0;
    let my = 0;
    const hasImu = this.isImuActive();
    if (n > 0) {
      [mx, my] = this.estimateGlobalMotion();
      mx = clamp(mx, -14, 14);
      my = clamp(my, -9, 9);

      if (demoPose) {
        this.setDemoSweepPose(demoPose.yawDeg, demoPose.pitchDeg);
      } else if (!hasImu) {
        // Convert pixel optical flow to true angular camera rotation (radians)
        const fovRad = (orientation.camFov * Math.PI) / 180;
        const radPerPxY = fovRad / MAP_H;
        const radPerPxX = (fovRad * this.aspect) / MAP_W;
        // Scene shifts left (mx < 0) when camera turns right (+yaw)
        this.yawRad = wrapAngle(this.yawRad - mx * radPerPxX * 0.92);
        this.pitchRad = clamp(this.pitchRad + my * radPerPxY * 0.92, -1.02, 1.02);
      }

      this.baseline += Math.abs(mx) + Math.abs(my) * 0.6;
      if (!this.refLuma) {
        this.refLuma = new Float32Array(this.currLuma);
      } else if (this.baseline >= 3.2) {
        this.accumulateMotionParallax(mx, my);
        if (this.baseline > 22.0) {
          this.refLuma.set(this.currLuma);
          this.baseline = 0;
        }
      }
    } else {
      this.refLuma = new Float32Array(this.currLuma);
    }

    // Update rolling 2D camera-space static accumulator (for horizon/pillar hints)
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const i = y * MAP_W + x;
        const l = this.currLuma[i];
        if (n === 0) {
          this.accumLuma[i] = l;
          this.prevLuma[i] = l;
          this.cellHits[i] = 0.08;
        } else {
          const px = clamp(x + Math.round(mx), 0, MAP_W - 1);
          const py = clamp(y + Math.round(my), 0, MAP_H - 1);
          const frameDiff = Math.abs(l - this.prevLuma[py * MAP_W + px]);
          const isStatic = frameDiff < 0.08;
          this.accumLuma[i] += (l - this.accumLuma[i]) * baseAlpha * (isStatic ? 1.0 : 0.14);
          this.cellHits[i] = Math.min(1, this.cellHits[i] + (isStatic ? 0.05 : 0.008) * dt * 24);
        }
      }
    }
    this.prevLuma.set(this.currLuma);

    // Integrate this frame directly into the persistent 360° 3D World Mesh!
    this.integrateFrameIntoWorldMesh(dt, orientation, Math.abs(mx) + Math.abs(my));

    if (n % 4 === 0) {
      this.bilateralSmoothWorldMesh(1);
    }
    this.packWorldMeshBuffers();

    const timeRatio = Math.min(1, this.elapsedSec / this.durationSec);
    if (n % 4 === 0 || timeRatio >= 1) {
      this.computeStructuralMap(false);
    }

    if (this.elapsedSec >= this.durationSec) {
      this.beginProcessing();
      return { autoProcess: true };
    }
    return { autoProcess: false };
  }

  private computeStructuralMap(finalize: boolean) {
    const L = this.accumLuma;
    const E = this.edgeBuf;
    const rowEnergy = new Float32Array(MAP_H);
    const colEnergy = new Float32Array(MAP_W);

    let maxEdge = 0.001;
    for (let y = 1; y < MAP_H - 1; y++) {
      for (let x = 1; x < MAP_W - 1; x++) {
        const tl = L[(y - 1) * MAP_W + (x - 1)];
        const tc = L[(y - 1) * MAP_W + x];
        const tr = L[(y - 1) * MAP_W + (x + 1)];
        const ml = L[y * MAP_W + (x - 1)];
        const mr = L[y * MAP_W + (x + 1)];
        const bl = L[(y + 1) * MAP_W + (x - 1)];
        const bc = L[(y + 1) * MAP_W + x];
        const br = L[(y + 1) * MAP_W + (x + 1)];

        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        const mag = Math.hypot(gx, gy);
        E[y * MAP_W + x] = mag;
        if (mag > maxEdge) maxEdge = mag;

        rowEnergy[y] += Math.abs(gy);
        colEnergy[x] += Math.abs(gx);
      }
    }

    const yStart = Math.floor(MAP_H * 0.36);
    const yEnd = Math.floor(MAP_H * 0.78);
    let bestY = Math.floor(MAP_H * 0.56);
    let bestScore = -1;
    for (let y = yStart; y <= yEnd; y++) {
      const prior = 1.0 - Math.abs(y / MAP_H - 0.57) * 1.15;
      const score = rowEnergy[y] * Math.max(0.25, prior);
      if (score > bestScore) {
        bestScore = score;
        bestY = y;
      }
    }
    const targetHorizon = clamp(bestY / MAP_H, 0.35, 0.75);
    this.detectedHorizon += (targetHorizon - this.detectedHorizon) * (finalize ? 0.65 : 0.28);

    let wxSum = 0;
    let wTot = 0.001;
    for (let x = 8; x < MAP_W - 8; x++) {
      wxSum += (x / MAP_W) * colEnergy[x];
      wTot += colEnergy[x];
    }
    const targetVx = clamp(wxSum / wTot, 0.32, 0.68);
    this.vanishX += (targetVx - this.vanishX) * (finalize ? 0.65 : 0.25);

    const avgCol = wTot / (MAP_W - 16);
    const pillars: DetectedStructure[] = [];
    for (let x = 6; x < MAP_W - 6; x += 14) {
      let peak = 0;
      let peakX = x;
      for (let k = 0; k < 14 && x + k < MAP_W - 6; k++) {
        if (colEnergy[x + k] > peak) {
          peak = colEnergy[x + k];
          peakX = x + k;
        }
      }
      if (peak > avgCol * 1.26) {
        const u = peakX / MAP_W;
        const worldX = (u - 0.5) * 16.0;
        const edgeDist = Math.abs(u - this.vanishX);
        const worldZ = -4.6 + Math.min(3.0, edgeDist * 5.2);
        pillars.push({
          x: worldX,
          z: worldZ,
          w: 1.2 + Math.min(1.6, (peak / Math.max(0.01, avgCol) - 1.0) * 1.4),
          h: 4.5 + Math.min(3.8, (peak / Math.max(0.01, avgCol)) * 1.6),
        });
      }
    }
    this.planesCount = Math.min(10, 4 + pillars.length);

    this.fitted = {
      horizonY: this.detectedHorizon,
      vanishX: this.vanishX,
      backWallZ: -5.2,
      leftWallX: -9.8 - (this.vanishX - 0.5) * 2.4,
      rightWallX: 9.8 - (this.vanishX - 0.5) * 2.4,
      ceilingH: 8.6,
      recommendedPitch: clamp((0.55 - this.detectedHorizon) * 0.65, -0.30, 0.30),
      recommendedYaw: clamp((this.vanishX - 0.5) * 0.42, -0.30, 0.30),
      pillars: pillars.slice(0, 6),
    };

    this.bakeMapFromStructure(this.detectedHorizon, this.vanishX, true, maxEdge, finalize);
  }

  private bakeMapFromStructure(horizon: number, vx: number, useCaptured: boolean, maxEdge = 1, finalize = false) {
    const out = this.mapRGBA;
    const invMax = 1 / Math.max(0.18, maxEdge);
    const rawDepth = new Float32Array(MAP_W * MAP_H);

    for (let y = 0; y < MAP_H; y++) {
      const vTop = (y + 0.5) / MAP_H;
      const ceilingLine = Math.max(0.08, horizon - 0.34);

      for (let x = 0; x < MAP_W; x++) {
        const u = (x + 0.5) / MAP_W;
        const idx = y * MAP_W + x;
        const luma = useCaptured ? this.accumLuma[idx] : 0.14;
        const edge = useCaptured ? Math.min(1, this.edgeBuf[idx] * invMax * 1.75) : 0;
        const sideDist = Math.abs(u - vx);

        let priorDepth: number;
        if (vTop > horizon) {
          const dy = Math.max(0.02, vTop - horizon) / Math.max(0.1, 1 - horizon);
          priorDepth = clamp(1.0 - Math.pow(dy, 0.65) * 0.88, 0.05, 0.95);
        } else if (vTop < ceilingLine) {
          const dy = Math.max(0.02, ceilingLine - vTop) / Math.max(0.08, ceilingLine);
          priorDepth = clamp(1.0 - Math.pow(dy, 0.7) * 0.65, 0.18, 0.96);
        } else {
          const sideWallPull = Math.pow(Math.max(0, sideDist - 0.18) / 0.5, 1.4) * 0.44;
          const structProtrude = useCaptured ? Math.min(0.32, luma * 0.25 + edge * 0.20) : sideWallPull * 0.2;
          priorDepth = clamp(0.94 - sideWallPull - structProtrude, 0.22, 0.98);
        }

        const mConf = useCaptured ? this.motionConf[idx] : 0;
        rawDepth[idx] = mConf > 0.05 ? priorDepth * (1 - mConf * 0.68) + this.motionDepth[idx] * (mConf * 0.68) : priorDepth;
      }
    }

    for (let y = 0; y < MAP_H; y++) {
      const vTop = (y + 0.5) / MAP_H;
      const glRow = MAP_H - 1 - y;
      const ceilingLine = Math.max(0.08, horizon - 0.34);

      for (let x = 0; x < MAP_W; x++) {
        const idx = y * MAP_W + x;
        const d0 = rawDepth[idx];
        let dSum = d0 * 2.0;
        let wSum = 2.0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = clamp(y + dy, 0, MAP_H - 1);
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const xx = clamp(x + dx, 0, MAP_W - 1);
            const dn = rawDepth[yy * MAP_W + xx];
            const w = Math.exp(-Math.pow((dn - d0) * 6.5, 2));
            dSum += dn * w;
            wSum += w;
          }
        }
        const depth = clamp(dSum / wSum, 0.04, 0.98);

        let planeClass: number;
        if (vTop > horizon) planeClass = 0.14;
        else if (vTop < ceilingLine) planeClass = 0.86;
        else planeClass = 0.5;

        const edge = useCaptured ? Math.min(1, this.edgeBuf[idx] * invMax * 1.85) : 0;
        const lumaTone = useCaptured ? clamp(this.accumLuma[idx] * 0.65, 0, 0.45) : 0.08;
        const horizonSeam = Math.exp(-Math.pow((vTop - horizon) * 42, 2)) * 0.55;
        const seam = clamp(edge * 0.85 + lumaTone * 0.42 + horizonSeam, 0, 1);

        const hits = useCaptured ? this.cellHits[idx] : 0.45;
        const confidence = useCaptured ? (finalize ? clamp(hits * 1.2, 0.48, 1.0) : hits) : 0.45;

        const o = (glRow * MAP_W + x) * 4;
        out[o] = Math.round(depth * 255);
        out[o + 1] = Math.round(planeClass * 255);
        out[o + 2] = Math.round(seam * 255);
        out[o + 3] = Math.round(confidence * 255);
      }
    }
    this.dirty = true;
  }

  getTelemetry(): ScanTelemetry {
    const progress =
      this.state === "scanning"
        ? Math.min(1, this.elapsedSec / Math.max(1, this.durationSec))
        : this.state === "processing"
          ? Math.min(1, this.processElapsed / Math.max(0.5, this.processDuration))
          : this.state === "aligning" || this.state === "mapped"
            ? 1
            : 0;
    const processStep = this.state === "processing" ? Math.min(3, Math.floor(progress * 4)) : 0;

    const centerDone = this.sectors[2] >= 0.42;
    const leftDone = (this.sectors[0] + this.sectors[1]) * 0.5 >= 0.28;
    const rightDone = (this.sectors[3] + this.sectors[4]) * 0.5 >= 0.28;
    const floorDone = this.floorPct >= 0.26;

    let guideStep: ScanGuideStep = "done";
    let guidePromptLv = "Telpa noskenēta! Spied zaļo pogu, lai ieslēgtu Matrix 3D";
    let guidePromptEn = "Room scanned! Tap the green button to launch Matrix 3D";
    if (!centerDone) {
      guideStep = "center";
      guidePromptLv = "1/4 · Notēmē telefonu uz telpas centru un lēni pakustini";
      guidePromptEn = "1/4 · Point phone at room center and gently pan";
    } else if (!leftDone) {
      guideStep = "left";
      guidePromptLv = "2/4 · Lēni pagriez telefonu PA KREISI gar kreiso sienu";
      guidePromptEn = "2/4 · Slowly pan phone LEFT along the left wall";
    } else if (!rightDone) {
      guideStep = "right";
      guidePromptLv = "3/4 · Lēni pagriez telefonu PA LABI gar labo sienu";
      guidePromptEn = "3/4 · Slowly pan phone RIGHT along the right wall";
    } else if (!floorDone) {
      guideStep = "floor";
      guidePromptLv = "4/4 · Noliec telefonu nedaudz UZ LEJU uz grīdu";
      guidePromptEn = "4/4 · Tilt phone slightly DOWN toward the floor";
    }

    return {
      state: this.state,
      progress,
      elapsedSec: this.elapsedSec,
      durationSec: this.durationSec,
      framesCaptured: this.framesCaptured,
      coverage: this.coverage,
      floorPct: this.floorPct,
      backWallPct: this.backWallPct,
      sideWallsPct: this.sideWallsPct,
      ceilingPct: this.ceilingPct,
      sectors: [...this.sectors] as [number, number, number, number, number],
      detectedHorizon: this.detectedHorizon,
      vanishX: this.vanishX,
      planesCount: this.planesCount,
      pillarsCount: this.fitted.pillars.length,
      pointsCount: this.pointsCount,
      trianglesCount: this.trianglesCount,
      yawDeg: (this.yawRad * 180) / Math.PI,
      pitchDeg: (this.pitchRad * 180) / Math.PI,
      rollDeg: (this.rollRad * 180) / Math.PI,
      motionParallaxActive: this.motionParallaxHits > 8,
      imuActive: this.isImuActive(),
      sweepPhase: this.sweepPhase,
      processStep,
      readyToFinish: this.pointsCount >= 180 || this.elapsedSec >= 3,
      guideStep,
      guideChecks: { center: centerDone, left: leftDone, right: rightDone, floor: floorDone },
      guidePromptLv,
      guidePromptEn,
    };
  }

  drawMonitorOverlay(g: CanvasRenderingContext2D, orientation: RoomOrientation) {
    const w = g.canvas.width;
    const h = g.canvas.height;
    const hy = (this.state === "scanning" || this.state === "processing" ? this.detectedHorizon : orientation.horizonY) * h;
    const vx = this.vanishX * w;

    g.save();
    if (this.state === "scanning" || this.state === "processing") {
      const sx = w / MAP_W;
      const sy = h / MAP_H;
      for (let y = 2; y < MAP_H - 2; y += 3) {
        for (let x = 2; x < MAP_W - 2; x += 3) {
          const i = y * MAP_W + x;
          if (this.frameEdge[i] > 0.24) {
            g.fillStyle = "rgba(245, 198, 112, 0.72)";
            g.fillRect(x * sx, y * sy, sx * 2.1, sy * 2.1);
          } else if (this.motionConf[i] > 0.14) {
            g.fillStyle = "rgba(56, 212, 186, 0.45)";
            g.fillRect(x * sx, y * sy, sx * 2.0, sy * 2.0);
          }
        }
      }
    }

    g.strokeStyle = this.state === "scanning" || this.state === "aligning" ? "rgba(245, 198, 112, 0.85)" : "rgba(52, 211, 153, 0.48)";
    g.setLineDash([4, 4]);
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(0, hy);
    g.lineTo(w, hy);
    g.stroke();
    g.setLineDash([]);

    g.strokeStyle = this.state === "aligning" ? "rgba(245, 198, 112, 0.4)" : "rgba(52, 211, 153, 0.24)";
    for (let k = -3; k <= 3; k++) {
      g.beginPath();
      g.moveTo(vx, hy);
      g.lineTo(vx + k * (w * 0.28), h);
      g.stroke();
    }

    if (this.state === "scanning" || this.state === "processing") {
      const sy = this.sweepPhase * h;
      const grad = g.createLinearGradient(0, sy - 10, 0, sy + 10);
      grad.addColorStop(0, "rgba(56, 212, 186, 0)");
      grad.addColorStop(0.5, "rgba(56, 212, 186, 0.55)");
      grad.addColorStop(1, "rgba(56, 212, 186, 0)");
      g.fillStyle = grad;
      g.fillRect(0, sy - 10, w, 20);
    }
    g.restore();
  }

  private encodeBytes(bytes: Uint8Array): string {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  private decodeBytes(b64: string): Uint8Array {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  exportJSON(orientation: RoomOrientation): string {
    const radQuant = new Uint8Array(SCAN_VERTS);
    const confQuant = new Uint8Array(SCAN_VERTS);
    for (let i = 0; i < SCAN_VERTS; i++) {
      radQuant[i] = Math.round(clamp((this.worldRadius[i] - 1.5) / 21.0, 0, 1) * 255);
      confQuant[i] = Math.round(clamp(this.worldConf[i], 0, 1) * 255);
    }
    const payload: SerializedRoomMap = {
      version: 3,
      w: MAP_W,
      h: MAP_H,
      fitted: this.fitted,
      planesCount: this.planesCount,
      orientation,
      dataB64: this.encodeBytes(this.mapRGBA),
      scanCols: SCAN_COLS,
      scanRows: SCAN_ROWS,
      scanRadiusB64: this.encodeBytes(radQuant),
      scanMetaB64: this.encodeBytes(this.scanMetaRGBA),
      scanConfB64: this.encodeBytes(confQuant),
      scanOrigin: this.scanOrigin,
    };
    return JSON.stringify(payload);
  }

  importJSON(raw: string): Partial<RoomOrientation> | null {
    try {
      const parsed = JSON.parse(raw) as SerializedRoomMap;
      if (parsed.w !== MAP_W || parsed.h !== MAP_H || !parsed.dataB64) return null;
      const mapBytes = this.decodeBytes(parsed.dataB64);
      if (mapBytes.length !== this.mapRGBA.length) return null;
      this.mapRGBA.set(mapBytes);

      if (parsed.fitted) {
        this.fitted = parsed.fitted;
        this.detectedHorizon = parsed.fitted.horizonY;
        this.vanishX = parsed.fitted.vanishX;
      }
      this.planesCount = parsed.planesCount || 4;

      if (
        parsed.version === 3 &&
        parsed.scanCols === SCAN_COLS &&
        parsed.scanRows === SCAN_ROWS &&
        parsed.scanRadiusB64 &&
        parsed.scanMetaB64 &&
        parsed.scanConfB64
      ) {
        const radQ = this.decodeBytes(parsed.scanRadiusB64);
        const metaB = this.decodeBytes(parsed.scanMetaB64);
        const confQ = this.decodeBytes(parsed.scanConfB64);
        if (parsed.scanOrigin) this.scanOrigin = parsed.scanOrigin;
        let pts = 0;
        for (let i = 0; i < SCAN_VERTS; i++) {
          this.worldRadius[i] = 1.5 + (radQ[i] / 255) * 21.0;
          this.worldConf[i] = confQ[i] / 255;
          this.worldEdge[i] = metaB[i * 4] / 255;
          this.worldClass[i] = metaB[i * 4 + 1] / 255;
          this.worldFresh[i] = 0;
          this.worldLuma[i] = metaB[i * 4 + 3] / 255;
          if (this.worldConf[i] > 0.14) pts++;
        }
        this.pointsCount = pts;
        this.trianglesCount = Math.round(pts * 1.9);
        this.packWorldMeshBuffers();
      } else {
        this.resetWorldMesh(parsed.orientation?.floorY ?? -4.3, parsed.orientation?.roomDepth ?? 9.0, 0.72);
        this.pointsCount = SCAN_VERTS;
        this.trianglesCount = SCAN_COLS * (SCAN_ROWS - 1) * 2;
      }

      this.state = "mapped";
      this.coverage = 1;
      this.floorPct = this.backWallPct = this.sideWallsPct = this.ceilingPct = 1;
      this.sectors = [1, 1, 1, 1, 1];
      this.dirty = true;
      return parsed.orientation || { horizonY: this.detectedHorizon };
    } catch {
      return null;
    }
  }

  private saveToStorage(orientation: RoomOrientation) {
    try {
      localStorage.setItem(ROOM_STORAGE_KEY, this.exportJSON(orientation));
    } catch {
      /* ignore quota errors */
    }
  }

  private tryRestoreFromStorage() {
    try {
      const raw = localStorage.getItem(ROOM_STORAGE_KEY);
      if (raw) this.importJSON(raw);
    } catch {
      /* ignore */
    }
  }
}
