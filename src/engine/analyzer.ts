import { FRAME } from "./renderer";
import type { Settings } from "./settings";

const W = 96;
const H = 54;
const HW = 48;
const HH = 27;
const HOT = 6;

interface Hot {
  x: number; // 0..1, top-left origin
  y: number;
  tx: number;
  ty: number;
  level: number;
  target: number;
  color: [number, number, number];
}

export interface Cluster {
  x: number;
  y: number;
  w: number;
  h: number;
  mass: number;
}

/**
 * Pre-FX CPU Supervisor:
 * 1) QC Supervisor: slow percentile Auto-Gain, adaptive Noise Floor Gate, and Anti-Strobe Shield.
 * 2) Active Operator: connected-component motion clustering + critically damped virtual PTZ camera
 *    with deadzone hysteresis so framing glides organically toward lively dancefloor zones without jitter.
 * 3) Hotspot Tracker: locates club lights so they tint code glyphs instead of forming false silhouettes.
 */
export class Analyzer {
  private canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  private luma = new Float32Array(W * H);
  private prev = new Float32Array(W * H);
  private heat = new Float32Array(HW * HH);
  private hist = new Uint32Array(64);
  private diffs = new Uint32Array(64);
  private hots: Hot[] = [];
  private frames = 0;
  private meanEma = 0.2;
  private flashTime = 0;
  private flashHold = 0;

  gain = 1;
  black = 0;
  noise = 0.01;
  gate = 0.045;
  strobe = false;
  strobeCount = 0;
  energy = 0;
  mean = 0;
  clusters: Cluster[] = [];

  private target = { x: 0.5, y: 0.5, w: 1 };
  private pos = { x: 0.5, y: 0.5, w: 1 };
  private vel = { x: 0, y: 0, w: 0 };
  private aspect = 16 / 9;

  readonly hotData = new Float32Array(HOT * 4);
  readonly hotColor = new Float32Array(HOT * 3);

  constructor() {
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true })!;
  }

  reset() {
    this.frames = 0;
    this.heat.fill(0);
    this.hots = [];
    this.clusters = [];
    this.target = { x: 0.5, y: 0.5, w: 1 };
  }

  process(source: CanvasImageSource, srcW: number, srcH: number, s: Settings, dt: number) {
    this.aspect = srcW / Math.max(1, srcH);
    const ctx = this.ctx;
    ctx.save();
    if (s.mirror) {
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(source, 0, 0, W, H);
    ctx.restore();
    const data = ctx.getImageData(0, 0, W, H).data;

    this.hist.fill(0);
    let sum = 0;
    for (let i = 0; i < W * H; i++) {
      const l = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) / 255;
      this.luma[i] = l;
      sum += l;
      this.hist[Math.min(63, (l * 64) | 0)]++;
    }
    this.mean = sum / (W * H);

    const percentile = (q: number) => {
      let acc = 0;
      for (let i = 0; i < 64; i++) {
        acc += this.hist[i];
        if (acc >= q * W * H) return (i + 0.5) / 64;
      }
      return 1;
    };

    const first = this.frames === 0;
    this.frames++;
    if (first) {
      this.meanEma = this.mean;
      this.prev.set(this.luma);
    }

    // ── Anti-Strobe Shield: clamps sudden upward luminance bursts without blinding chill zone ──
    const jump = this.mean - this.meanEma;
    if (this.flashTime > 2.5) {
      this.meanEma = this.mean;
      this.flashTime = 0;
      this.flashHold = 0;
    } else if (s.antiStrobe && jump > 0.105) {
      if (this.flashHold <= 0) this.strobeCount++;
      this.flashHold = 0.18;
    }
    this.flashHold -= dt;
    this.strobe = s.antiStrobe && this.flashHold > 0;
    this.flashTime = this.strobe ? this.flashTime + dt : Math.max(0, this.flashTime - dt);
    if (!this.strobe) {
      this.meanEma += (this.mean - this.meanEma) * (1 - Math.exp(-dt / (jump < -0.105 ? 0.08 : 0.55)));
    }

    // ── Slow Percentile Auto-Gain (5th..97th percentile, calm 3.2s glide) ──
    const lo = percentile(0.05);
    const hi = percentile(0.97);
    const wantGain = s.autoGain ? Math.min(3.5, Math.max(0.7, 0.74 / Math.max(0.12, hi - lo))) : s.gain;
    const wantBlack = s.autoGain ? Math.min(0.2, lo * 0.8) : 0;
    const k = first ? 1 : 1 - Math.exp(-dt / (s.autoGain ? 3.2 : 0.15));
    if (!this.strobe) {
      this.gain += (wantGain - this.gain) * k;
      this.black += (wantBlack - this.black) * k;
    }

    // ── Adaptive Noise Floor Gate ──
    this.diffs.fill(0);
    for (let i = 0; i < W * H; i++) {
      this.diffs[Math.min(63, (Math.abs(this.luma[i] - this.prev[i]) * 512) | 0)]++;
    }
    let acc = 0;
    let med = 0;
    while (med < 63 && acc + this.diffs[med] < W * H * 0.5) acc += this.diffs[med++];
    if (!this.strobe) this.noise += (med / 512 - this.noise) * (1 - Math.exp(-dt / 1.5));
    this.gate = s.noiseGate + Math.min(0.08, this.noise * this.gain * 1.2);

    // ── Temporal Motion Heat Map & Active Clusters ──
    if (!this.strobe) {
      const raw = this.gate / Math.max(0.7, this.gain);
      const kh = 1 - Math.exp(-dt / 0.85);
      let moving = 0;
      for (let y = 0; y < HH; y++) {
        for (let x = 0; x < HW; x++) {
          let m = 0;
          for (let j = 0; j < 2; j++) {
            for (let i = 0; i < 2; i++) {
              const o = (y * 2 + j) * W + x * 2 + i;
              m += Math.max(0, Math.abs(this.luma[o] - this.prev[o]) - raw);
            }
          }
          const v = Math.min(1, m * 2.6);
          if (v > 0.08) moving++;
          this.heat[y * HW + x] += (v - this.heat[y * HW + x]) * kh;
        }
      }
      this.energy += (Math.min(1, (moving / (HW * HH)) * 6) - this.energy) * (1 - Math.exp(-dt / 1.5));
      this.prev.set(this.luma);
      this.findClusters();
      this.findHotspots(data, dt);
    }
    this.frameOperator(s);
  }

  private findClusters() {
    const seen = new Uint8Array(HW * HH);
    const out: Cluster[] = [];
    const stack: number[] = [];
    for (let start = 0; start < HW * HH; start++) {
      if (seen[start] || this.heat[start] < 0.07) continue;
      let minX = HW, minY = HH, maxX = 0, maxY = 0, mass = 0;
      stack.push(start);
      seen[start] = 1;
      while (stack.length) {
        const c = stack.pop()!;
        const x = c % HW;
        const y = (c / HW) | 0;
        mass += this.heat[c];
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= HW || ny >= HH) continue;
            const n = ny * HW + nx;
            if (!seen[n] && this.heat[n] >= 0.07) {
              seen[n] = 1;
              stack.push(n);
            }
          }
        }
      }
      if (mass > 1.2) {
        out.push({
          x: minX / HW,
          y: minY / HH,
          w: (maxX - minX + 1) / HW,
          h: (maxY - minY + 1) / HH,
          mass,
        });
      }
    }
    this.clusters = out.sort((a, b) => b.mass - a.mass).slice(0, 6);
  }

  private maxWidth() {
    return Math.min(1, 16 / 9 / this.aspect);
  }

  private frameOperator(s: Settings) {
    const full = this.maxWidth();
    let next = { x: 0.5, y: 0.5, w: full };
    const total = this.clusters.reduce((a, c) => a + c.mass, 0);
    if (s.operatorOn && total > 3) {
      const main = this.clusters.filter((c) => c.mass > this.clusters[0].mass * 0.18);
      const x0 = Math.min(...main.map((c) => c.x)) - 0.06;
      const x1 = Math.max(...main.map((c) => c.x + c.w)) + 0.06;
      const y0 = Math.min(...main.map((c) => c.y)) - 0.1;
      const y1 = Math.max(...main.map((c) => c.y + c.h)) + 0.06;
      const needW = Math.max(x1 - x0, ((y1 - y0) * (16 / 9)) / this.aspect);
      const w = Math.min(full, Math.max(full / s.maxZoom, needW));
      next = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w };
    } else if (s.operatorOn && total > 0.5) {
      return; // Calm moment: hold composition steadily
    }
    const t = this.target;
    if (!s.operatorOn || Math.hypot(next.x - t.x, next.y - t.y) > 0.085 || Math.abs(next.w - t.w) > 0.12) {
      this.target = next;
    }
  }

  /** Critically damped virtual PTZ spring -> returns texture crop (x, y, w, h) in bottom-left UV. */
  update(dt: number, s: Settings): [number, number, number, number] {
    const omega = 2 / Math.max(0.35, s.operatorOn ? s.operatorEase : 0.6);
    for (const k of ["x", "y", "w"] as const) {
      const a = omega * omega * (this.target[k] - this.pos[k]) - 2 * omega * this.vel[k];
      this.vel[k] += a * dt;
      this.pos[k] += this.vel[k] * dt;
    }
    const w = Math.min(this.maxWidth(), Math.max(0.2, this.pos.w));
    const h = Math.min(1, (w * this.aspect * 9) / 16);
    const x = Math.min(1 - w, Math.max(0, this.pos.x - w / 2));
    const y = Math.min(1 - h, Math.max(0, this.pos.y - h / 2));
    const crop: [number, number, number, number] = [x, 1 - y - h, w, h];
    this.updateHotUniforms(crop, dt);
    return crop;
  }

  get zoom() {
    return this.maxWidth() / Math.max(0.2, this.pos.w);
  }

  private findHotspots(data: Uint8ClampedArray, dt: number) {
    const L = this.luma;
    const found: { x: number; y: number; score: number; i: number }[] = [];
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        const l = L[i];
        if (l < 0.86) continue;
        let ring = 0;
        for (const [dx, dy] of [[-7, 0], [7, 0], [0, -7], [0, 7], [-5, -5], [5, 5], [-5, 5], [5, -5]]) {
          const nx = Math.min(W - 1, Math.max(0, x + dx));
          const ny = Math.min(H - 1, Math.max(0, y + dy));
          ring += L[ny * W + nx];
        }
        const contrast = l - ring / 8;
        if (contrast > 0.36) found.push({ x, y, score: contrast * l, i });
      }
    }
    found.sort((a, b) => b.score - a.score);
    const picks: typeof found = [];
    for (const f of found) {
      if (picks.length >= HOT) break;
      if (picks.every((p) => Math.hypot(p.x - f.x, p.y - f.y) > 10)) picks.push(f);
    }

    const free = new Set(picks);
    for (const h of this.hots) {
      let best: (typeof found)[number] | null = null;
      let bd = 16;
      for (const p of free) {
        const d = Math.hypot(p.x / W - h.tx, p.y / H - h.ty) * W;
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
      if (best) {
        free.delete(best);
        h.tx = best.x / W;
        h.ty = best.y / H;
        h.target = Math.min(1, best.score * 1.6);
        let o = best.i * 4;
        let sat = -1;
        for (const [dx, dy] of [[0, 0], [-3, 0], [3, 0], [0, -3], [0, 3], [-2, -2], [2, 2], [-2, 2], [2, -2]]) {
          const q = (Math.min(H - 1, Math.max(0, best.y + dy)) * W + Math.min(W - 1, Math.max(0, best.x + dx))) * 4;
          const hi = Math.max(data[q], data[q + 1], data[q + 2]);
          const spread = hi - Math.min(data[q], data[q + 1], data[q + 2]);
          if (hi > 90 && spread / hi > sat) {
            sat = spread / hi;
            o = q;
          }
        }
        const max = Math.max(data[o], data[o + 1], data[o + 2], 1);
        const c = [data[o] / max, data[o + 1] / max, data[o + 2] / max].map((v) => Math.pow(v, 1.5));
        const a = 1 - Math.exp(-dt / 0.3);
        for (let k = 0; k < 3; k++) h.color[k] += (c[k] - h.color[k]) * a;
      } else {
        h.target = 0;
      }
    }
    this.hots = this.hots.filter((h) => h.level > 0.004 || h.target > 0);
    for (const p of free) {
      if (this.hots.length >= HOT) break;
      this.hots.push({
        x: p.x / W,
        y: p.y / H,
        tx: p.x / W,
        ty: p.y / H,
        level: 0,
        target: Math.min(1, p.score * 1.6),
        color: [1, 0.82, 0.48],
      });
    }
  }

  private updateHotUniforms(crop: number[], dt: number) {
    const move = 1 - Math.exp(-dt / 0.42);
    this.hotData.fill(0);
    this.hotColor.fill(0);
    const smoothstep = (e0: number, e1: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };
    this.hots.forEach((h, i) => {
      h.x += (h.tx - h.x) * move;
      h.y += (h.ty - h.y) * move;
      // Soft incandescent rise (0.65s) + lush lingering filament fade-out (2.4s)
      const tau = h.target > h.level ? 0.65 : 2.4;
      h.level += (h.target - h.level) * (1 - Math.exp(-dt / tau));
      const u = (h.x - crop[0]) / crop[2];
      const v = (1 - h.y - crop[1]) / crop[3];
      // Smooth edge feathering so lamps glide softly in/out at frame borders (never snap!)
      const inside =
        smoothstep(-0.22, 0.04, u) *
        smoothstep(1.22, 0.96, u) *
        smoothstep(-0.22, 0.04, v) *
        smoothstep(1.28, 0.98, v);
      this.hotData.set([FRAME.x + u * FRAME.w, FRAME.y + v * FRAME.h, -0.4, h.level * inside], i * 4);
      this.hotColor.set(h.color, i * 3);
    });
  }

  /** Console-only pre-FX operator monitor (never visible on projector output). */
  drawMonitor(g: CanvasRenderingContext2D, source: CanvasImageSource, crop: number[], mirror: boolean) {
    const w = g.canvas.width;
    const h = g.canvas.height;
    g.save();
    if (mirror) {
      g.translate(w, 0);
      g.scale(-1, 1);
    }
    g.drawImage(source, 0, 0, w, h);
    g.restore();

    g.lineWidth = 1;
    g.strokeStyle = "rgba(52, 211, 153, 0.72)";
    for (const c of this.clusters) {
      g.strokeRect(c.x * w, c.y * h, c.w * w, c.h * h);
    }
    g.strokeStyle = "#f59e0b";
    g.lineWidth = 2;
    g.strokeRect(crop[0] * w, (1 - crop[1] - crop[3]) * h, crop[2] * w, crop[3] * h);

    g.strokeStyle = "rgba(255, 224, 160, 0.9)";
    g.lineWidth = 1;
    for (const hot of this.hots) {
      if (hot.level < 0.08) continue;
      g.beginPath();
      g.arc(hot.x * w, hot.y * h, 3 + hot.level * 3, 0, Math.PI * 2);
      g.stroke();
    }
  }
}
