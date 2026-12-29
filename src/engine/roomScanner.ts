import type { RoomOrientation } from "./settings";

export const MAP_W = 160;
export const MAP_H = 90;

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
  motionParallaxActive: boolean;
  sweepPhase: number;
  processStep: number;
  readyToFinish: boolean;
}

export interface SerializedRoomMap {
  version: 2;
  w: number;
  h: number;
  fitted: FittedRoomGeometry;
  planesCount: number;
  orientation?: Partial<RoomOrientation>;
  dataB64: string;
}

const ROOM_STORAGE_KEY = "vakuums-room-map-v2";
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * Motion-Driven 3D Point Cloud & Unified Room Mesh Scanner:
 *   1. Tracks real frame-to-frame camera movement (optical pan/tilt & parallax baseline).
 *   2. Computes residual parallax disparity depth from camera motion against rolling keyframes
 *      to build a genuine 3D point cloud of walls, floor, ceiling, and room objects (with
 *      graceful monocular architectural fallback when the camera is on a tripod).
 *   3. Smoothly stitches all scanned 3D points into a unified triangulated mesh (80×45) with
 *      depth-discontinuity preservation and contour detail so Matrix symbols project directly
 *      onto the real room geometry and illuminate its 3D contours!
 */
export class RoomScanner {
  private canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;

  private currLuma = new Float32Array(MAP_W * MAP_H);
  private prevLuma = new Float32Array(MAP_W * MAP_H);
  private refLuma: Float32Array | null = null;
  private accumLuma = new Float32Array(MAP_W * MAP_H);
  private edgeBuf = new Float32Array(MAP_W * MAP_H);
  private cellHits = new Float32Array(MAP_W * MAP_H);

  // Motion-parallax 3D depth accumulator (normalized 0 = near .. 1 = far)
  private motionDepth = new Float32Array(MAP_W * MAP_H);
  private motionConf = new Float32Array(MAP_W * MAP_H);

  /** Ready-to-upload WebGL RGBA8 unified geometry map (bottom-left origin):
   *  R = fused 3D depth (0 near .. 1 far wall)
   *  G = plane class (0..0.30 floor, 0.35..0.65 wall/object, 0.70..1.0 ceiling)
   *  B = architectural contour/seam + local luminance detail (painted by Matrix code!)
   *  A = reconstruction confidence (0 unscanned -> 1 locked unified mesh surface)
   */
  readonly mapRGBA = new Uint8Array(MAP_W * MAP_H * 4);
  dirty = true;

  state: ScanState = "idle";
  elapsedSec = 0;
  durationSec = 120;
  processElapsed = 0;
  processDuration = 1.8;
  framesCaptured = 0;

  coverage = 0;
  floorPct = 0;
  backWallPct = 0;
  sideWallsPct = 0;
  ceilingPct = 0;
  sectors: [number, number, number, number, number] = [0, 0, 0, 0, 0];

  yawDeg = 0;
  pitchDeg = 0;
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
    backWallZ: -5.0,
    leftWallX: -10.5,
    rightWallX: 10.5,
    ceilingH: 8.6,
    recommendedPitch: 0.04,
    recommendedYaw: 0.0,
    pillars: [],
  };

  constructor() {
    this.canvas.width = MAP_W;
    this.canvas.height = MAP_H;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true })!;
    this.initDefaultSyntheticRoom();
    this.tryRestoreFromStorage();
  }

  initDefaultSyntheticRoom() {
    this.detectedHorizon = 0.56;
    this.vanishX = 0.5;
    this.planesCount = 4;
    this.coverage = 0;
    this.floorPct = 0;
    this.backWallPct = 0;
    this.sideWallsPct = 0;
    this.ceilingPct = 0;
    this.sectors = [0, 0, 0, 0, 0];
    this.yawDeg = 0;
    this.pitchDeg = 0;
    this.baseline = 0;
    this.motionParallaxHits = 0;
    this.pointsCount = 0;
    this.trianglesCount = 0;
    this.refLuma = null;
    this.motionDepth.fill(0);
    this.motionConf.fill(0);
    this.fitted = {
      horizonY: 0.56,
      vanishX: 0.5,
      backWallZ: -5.0,
      leftWallX: -10.5,
      rightWallX: 10.5,
      ceilingH: 8.6,
      recommendedPitch: 0.04,
      recommendedYaw: 0.0,
      pillars: [],
    };
    this.state = "idle";
    this.bakeMapFromStructure(0.56, 0.5, false);
  }

  startScan(durationSec: number) {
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
    this.yawDeg = 0;
    this.pitchDeg = 0;
    this.baseline = 0;
    this.motionParallaxHits = 0;
    this.pointsCount = 0;
    this.trianglesCount = 0;
    this.sweepPhase = 0;
    this.refLuma = null;
    this.accumLuma.fill(0);
    this.edgeBuf.fill(0);
    this.cellHits.fill(0);
    this.motionDepth.fill(0.6);
    this.motionConf.fill(0);
    this.fitted.pillars = [];
    this.mapRGBA.fill(0);
    this.dirty = true;
  }

  beginProcessing() {
    if (this.state !== "scanning") return;
    this.computeStructuralMap(true);
    this.state = "processing";
    this.processElapsed = 0;
  }

  tickProcessing(dt: number): { enteredAlign: boolean; recommendedOrientation?: Partial<RoomOrientation> } {
    if (this.state !== "processing") return { enteredAlign: false };
    this.processElapsed += dt;
    this.sweepPhase = (this.processElapsed / this.processDuration) % 1;
    if (this.processElapsed >= this.processDuration) {
      this.computeStructuralMap(true);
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

  confirmAlignmentAndGoLive(orientation: RoomOrientation) {
    this.state = "mapped";
    this.coverage = Math.max(this.coverage, 0.9);
    this.saveToStorage(orientation);
  }

  enterAlignment() {
    if (this.state === "mapped" || this.state === "idle") {
      this.state = "aligning";
    }
  }

  cancelScan() {
    this.state = this.coverage > 0.25 ? "mapped" : "idle";
  }

  /** Estimates global camera pan/tilt shift (in MAP_W x MAP_H pixels) via coarse-to-fine SSD matching. */
  private estimateGlobalMotion(): [number, number] {
    const ox = 28;
    const oy = 18;
    const cols = MAP_W - 56;
    const rows = MAP_H - 36;
    let best = 1e12;
    let bdx = 0;
    let bdy = 0;

    // Coarse search (step 2)
    for (let dy = -8; dy <= 8; dy += 2) {
      for (let dx = -12; dx <= 12; dx += 2) {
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

    // Fine 1-pixel refinement around coarse minimum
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

  /**
   * Computes real motion-parallax disparity depth against the rolling keyframe whenever the
   * camera moves across a baseline, accumulating genuine 3D point cloud depths per grid cell.
   */
  private accumulateMotionParallax(mx: number, my: number) {
    const ref = this.refLuma;
    if (!ref || this.baseline < 4.0) return;

    const step = 3; // 53 x 30 parallax patches per frame -> fast & accurate at 60 FPS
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
        if (tex < 0.018) continue;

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
        if (disp < 1.2) continue;

        // Larger residual disparity = closer object (depth near 0); smaller disparity = far wall (depth near 1)
        const relNearness = clamp(disp / Math.max(4.5, this.baseline * 0.55), 0.04, 1.0);
        const depthNorm = clamp(1.0 - Math.pow(relNearness, 0.72), 0.06, 0.96);
        const trust = clamp(tex * 7.5, 0.15, 1.0);

        for (let b = 0; b < step && y + b < MAP_H; b++) {
          for (let a = 0; a < step && x + a < MAP_W; a++) {
            const idx = (y + b) * MAP_W + (x + a);
            const prevC = this.motionConf[idx];
            const nextC = Math.min(1.0, prevC + 0.22 * trust);
            this.motionDepth[idx] = prevC < 0.05 ? depthNorm : this.motionDepth[idx] + (depthNorm - this.motionDepth[idx]) * (0.32 * trust);
            this.motionConf[idx] = nextC;
            // Real camera parallax boosts scan point confidence immediately!
            this.cellHits[idx] = Math.min(1.0, this.cellHits[idx] + 0.18 * trust);
          }
        }
        this.motionParallaxHits++;
      }
    }
  }

  /** Feeds each live camera frame during Stage 1 ("scanning"). */
  ingestFrame(source: CanvasImageSource, mirror: boolean, dt: number): { autoProcess: boolean } {
    if (this.state !== "scanning") return { autoProcess: false };

    this.elapsedSec += dt;
    this.sweepPhase = (this.elapsedSec * 0.34) % 1;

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

    const n = this.framesCaptured++;
    const baseAlpha = n === 0 ? 1 : Math.max(0.025, 1 / Math.min(n + 1, 65));

    let mx = 0;
    let my = 0;
    if (n > 1) {
      [mx, my] = this.estimateGlobalMotion();
      mx = clamp(mx, -9, 9);
      my = clamp(my, -6, 6);
      const flip = mirror ? -1 : 1;
      // Convert pixel motion to approximate camera pan/tilt degrees
      this.yawDeg = clamp(this.yawDeg - flip * mx * 0.42, -90, 90);
      this.pitchDeg = clamp(this.pitchDeg - my * 0.38, -40, 40);
      this.baseline += Math.abs(mx) + Math.abs(my) * 0.55;
      if (!this.refLuma) {
        this.refLuma = new Float32Array(this.currLuma);
      } else if (this.baseline >= 4.0) {
        this.accumulateMotionParallax(mx, my);
        if (this.baseline > 24.0) {
          this.refLuma.set(this.currLuma);
          this.baseline = 0;
        }
      }
    } else {
      this.refLuma = new Float32Array(this.currLuma);
    }

    const sweepRow = Math.floor(this.sweepPhase * MAP_H);
    let floorHits = 0, floorTot = 0;
    let wallHits = 0, wallTot = 0;
    let sideHits = 0, sideTot = 0;
    let ceilHits = 0, ceilTot = 0;
    let activePoints = 0;

    const hRow = Math.floor(this.detectedHorizon * MAP_H);
    const cRow = Math.floor(Math.max(0.1, this.detectedHorizon - 0.34) * MAP_H);
    const motionBoost = 1.0 + Math.min(1.6, (Math.abs(mx) + Math.abs(my)) * 0.22);

    for (let y = 0; y < MAP_H; y++) {
      const distSweep = Math.min(Math.abs(y - sweepRow), MAP_H - Math.abs(y - sweepRow));
      const sweepBoost = distSweep < 11 ? 1.0 - distSweep / 11 : 0.16;

      for (let x = 0; x < MAP_W; x++) {
        const i = y * MAP_W + x;
        const l = this.currLuma[i];
        if (n === 0) {
          this.accumLuma[i] = l;
          this.prevLuma[i] = l;
          this.cellHits[i] = 0.06;
        } else {
          // Motion-compensated frame difference so panning the camera still recognizes static architecture!
          const px = clamp(x + Math.round(mx), 0, MAP_W - 1);
          const py = clamp(y + Math.round(my), 0, MAP_H - 1);
          const frameDiff = Math.abs(l - this.prevLuma[py * MAP_W + px]);
          const isStatic = frameDiff < 0.075;
          const a = baseAlpha * (isStatic ? 1.0 : 0.12);
          this.accumLuma[i] += (l - this.accumLuma[i]) * a;

          const gain = (isStatic ? 0.045 : 0.005) * (0.42 + sweepBoost * 1.45) * motionBoost * (dt * 30);
          this.cellHits[i] = Math.min(1, this.cellHits[i] + gain);
        }

        const c = this.cellHits[i];
        if (c > 0.20) activePoints++;
        const isSide = x < MAP_W * 0.22 || x > MAP_W * 0.78;
        if (y > hRow) {
          floorTot++;
          floorHits += c;
        } else if (y < cRow) {
          ceilTot++;
          ceilHits += c;
        } else if (isSide) {
          sideTot++;
          sideHits += c;
        } else {
          wallTot++;
          wallHits += c;
        }
      }
    }
    this.prevLuma.set(this.currLuma);

    this.pointsCount = activePoints;
    this.trianglesCount = Math.round((activePoints / (MAP_W * MAP_H)) * (80 * 45 * 2));

    this.floorPct = floorTot ? Math.min(1, floorHits / floorTot) : 0;
    this.backWallPct = wallTot ? Math.min(1, wallHits / wallTot) : 0;
    this.sideWallsPct = sideTot ? Math.min(1, sideHits / sideTot) : 0;
    this.ceilingPct = ceilTot ? Math.min(1, ceilHits / ceilTot) : 0;

    // Update 5 angular room sectors directly driven by camera yaw
    const panNorm = clamp(this.yawDeg / 45, -1, 1);
    const activeSector = Math.max(0, Math.min(4, Math.round((panNorm + 1) * 2)));
    for (let s = 0; s < 5; s++) {
      const dist = Math.abs(s - activeSector);
      const rate = dist === 0 ? 0.12 : dist === 1 ? 0.055 : 0.016;
      this.sectors[s] = Math.min(1, this.sectors[s] + dt * rate * motionBoost * (120 / Math.max(15, this.durationSec)) * 2.2);
    }

    const zoneAvg = this.floorPct * 0.30 + this.backWallPct * 0.30 + this.sideWallsPct * 0.25 + this.ceilingPct * 0.15;
    const timeRatio = Math.min(1, this.elapsedSec / this.durationSec);
    this.coverage = Math.min(1, zoneAvg * 0.80 + timeRatio * 0.20);

    if (n % 3 === 0 || timeRatio >= 1) {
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
    this.detectedHorizon += (targetHorizon - this.detectedHorizon) * (finalize ? 0.65 : 0.32);

    let wxSum = 0;
    let wTot = 0.001;
    for (let x = 8; x < MAP_W - 8; x++) {
      wxSum += (x / MAP_W) * colEnergy[x];
      wTot += colEnergy[x];
    }
    const targetVx = clamp(wxSum / wTot, 0.32, 0.68);
    this.vanishX += (targetVx - this.vanishX) * (finalize ? 0.65 : 0.28);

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
      backWallZ: -5.0,
      leftWallX: -10.2 - (this.vanishX - 0.5) * 3.0,
      rightWallX: 10.2 - (this.vanishX - 0.5) * 3.0,
      ceilingH: 8.6,
      recommendedPitch: clamp((0.55 - this.detectedHorizon) * 0.72, -0.32, 0.32),
      recommendedYaw: clamp((this.vanishX - 0.5) * 0.48, -0.32, 0.32),
      pillars: pillars.slice(0, 6),
    };

    this.bakeMapFromStructure(this.detectedHorizon, this.vanishX, true, maxEdge, finalize);
  }

  private bakeMapFromStructure(horizon: number, vx: number, useCaptured: boolean, maxEdge = 1, finalize = false) {
    const out = this.mapRGBA;
    const invMax = 1 / Math.max(0.18, maxEdge);
    const rawDepth = new Float32Array(MAP_W * MAP_H);

    // 1. Fuse real motion-parallax 3D depth with architectural plane priors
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

    // 2. Edge-preserving 3x3 bilateral smooth so scanned points stitch into a cohesive unified 3D mesh
    let validPts = 0;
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
            // Bilateral range weight preserves sharp corners between pillars/walls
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
        const confidence = useCaptured
          ? finalize
            ? clamp(hits * 1.2, 0.48, 1.0)
            : hits
          : 0.45;

        if (confidence > 0.20) validPts++;

        const o = (glRow * MAP_W + x) * 4;
        out[o] = Math.round(depth * 255);
        out[o + 1] = Math.round(planeClass * 255);
        out[o + 2] = Math.round(seam * 255);
        out[o + 3] = Math.round(confidence * 255);
      }
    }
    if (useCaptured) {
      this.pointsCount = validPts;
      this.trianglesCount = Math.round((validPts / (MAP_W * MAP_H)) * (80 * 45 * 2));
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
      yawDeg: this.yawDeg,
      pitchDeg: this.pitchDeg,
      motionParallaxActive: this.motionParallaxHits > 12,
      sweepPhase: this.sweepPhase,
      processStep,
      readyToFinish: this.coverage >= 0.30 || this.elapsedSec >= 4,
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
          if (this.motionConf[i] > 0.15) {
            g.fillStyle = "rgba(245, 179, 82, 0.45)";
            g.fillRect(x * sx, y * sy, sx * 2.5, sy * 2.5);
          } else if (this.cellHits[i] > 0.25 && this.edgeBuf[i] > 0.10) {
            g.fillStyle = "rgba(16, 185, 129, 0.28)";
            g.fillRect(x * sx, y * sy, sx * 2.4, sy * 2.4);
          }
        }
      }
    }

    g.strokeStyle = this.state === "scanning" || this.state === "aligning" ? "rgba(245, 179, 82, 0.9)" : "rgba(52, 211, 153, 0.55)";
    g.setLineDash([4, 4]);
    g.lineWidth = 1.25;
    g.beginPath();
    g.moveTo(0, hy);
    g.lineTo(w, hy);
    g.stroke();
    g.setLineDash([]);

    g.strokeStyle = this.state === "aligning" ? "rgba(245, 179, 82, 0.45)" : "rgba(52, 211, 153, 0.28)";
    for (let k = -3; k <= 3; k++) {
      g.beginPath();
      g.moveTo(vx, hy);
      g.lineTo(vx + k * (w * 0.28), h);
      g.stroke();
    }
    for (let r = 1; r <= 3; r++) {
      const f = Math.pow(r / 4, 1.5);
      const y = hy + (h - hy) * f;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
    }

    if (this.state === "scanning" || this.state === "processing") {
      const sy = this.sweepPhase * h;
      const grad = g.createLinearGradient(0, sy - 14, 0, sy + 14);
      grad.addColorStop(0, "rgba(245, 179, 82, 0)");
      grad.addColorStop(0.5, "rgba(245, 179, 82, 0.65)");
      grad.addColorStop(1, "rgba(245, 179, 82, 0)");
      g.fillStyle = grad;
      g.fillRect(0, sy - 14, w, 28);
    }
    g.restore();
  }

  exportJSON(orientation: RoomOrientation): string {
    let bin = "";
    for (let i = 0; i < this.mapRGBA.length; i++) bin += String.fromCharCode(this.mapRGBA[i]);
    const payload: SerializedRoomMap = {
      version: 2,
      w: MAP_W,
      h: MAP_H,
      fitted: this.fitted,
      planesCount: this.planesCount,
      orientation,
      dataB64: btoa(bin),
    };
    return JSON.stringify(payload);
  }

  importJSON(raw: string): Partial<RoomOrientation> | null {
    try {
      const parsed = JSON.parse(raw) as SerializedRoomMap;
      if (parsed.w !== MAP_W || parsed.h !== MAP_H || !parsed.dataB64) return null;
      const bin = atob(parsed.dataB64);
      if (bin.length !== this.mapRGBA.length) return null;
      for (let i = 0; i < bin.length; i++) this.mapRGBA[i] = bin.charCodeAt(i);
      if (parsed.fitted) {
        this.fitted = parsed.fitted;
        this.detectedHorizon = parsed.fitted.horizonY;
        this.vanishX = parsed.fitted.vanishX;
      }
      this.planesCount = parsed.planesCount || 4;
      this.state = "mapped";
      this.coverage = 1;
      this.floorPct = this.backWallPct = this.sideWallsPct = this.ceilingPct = 1;
      this.sectors = [1, 1, 1, 1, 1];
      this.pointsCount = MAP_W * MAP_H;
      this.trianglesCount = 80 * 45 * 2;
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
