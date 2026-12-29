/**
 * Touch & pointer interactive live input canvas.
 * Lets anyone on a phone, tablet, touchscreen, or browser paint living,
 * breathing 3D figures and luminous gesture trails straight into the exact
 * same WebGL2 keying, relief, shadow, and golden kinetic pipeline.
 */
interface TouchNode {
  x: number; // 0..1
  y: number; // 0..1
  vx: number;
  vy: number;
  life: number;
  radius: number;
}

export class TouchInputCanvas {
  readonly canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  private nodes: TouchNode[] = [];
  private active = new Map<number, { x: number; y: number }>();

  constructor() {
    this.canvas.width = 640;
    this.canvas.height = 360;
    this.ctx = this.canvas.getContext("2d")!;
  }

  inject(id: number, nx: number, ny: number, down: boolean) {
    const x = Math.max(0.02, Math.min(0.98, nx));
    const y = Math.max(0.02, Math.min(0.98, ny));
    const prev = this.active.get(id);
    if (down) {
      const vx = prev ? (x - prev.x) * 14 : 0;
      const vy = prev ? (y - prev.y) * 14 : 0;
      this.active.set(id, { x, y });
      this.nodes.push({ x, y, vx, vy, life: 1.0, radius: 42 + Math.min(24, Math.hypot(vx, vy) * 8) });
      if (this.nodes.length > 90) this.nodes.shift();
    } else {
      this.active.delete(id);
    }
  }

  draw(t: number, dt: number, empty = false) {
    const g = this.ctx;
    g.fillStyle = "#06070a";
    g.fillRect(0, 0, 640, 360);
    if (empty) return;

    // Gentle idle breathing silhouette if nobody is touching yet so the canvas stays alive
    if (this.active.size === 0 && this.nodes.length === 0) {
      const cx = 320 + Math.sin(t * 0.65) * 90;
      const cy = 195 + Math.cos(t * 0.8) * 28;
      const grad = g.createRadialGradient(cx, cy, 4, cx, cy, 68);
      grad.addColorStop(0, "rgba(215, 200, 185, 0.95)");
      grad.addColorStop(0.55, "rgba(170, 165, 160, 0.55)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(cx, cy, 44, 88, Math.sin(t * 0.5) * 0.12, 0, Math.PI * 2);
      g.fill();
    }

    // Active touch points spawn continuous living forms
    for (const pt of this.active.values()) {
      const px = pt.x * 640;
      const py = pt.y * 360;
      const grad = g.createRadialGradient(px, py, 6, px, py, 74);
      grad.addColorStop(0, "rgba(240, 226, 208, 1)");
      grad.addColorStop(0.5, "rgba(195, 185, 175, 0.7)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(px, py, 42, 72, 0, 0, Math.PI * 2);
      g.fill();
    }

    // Decaying gesture wakes
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const n = this.nodes[i];
      n.life -= dt * 0.85;
      n.x += n.vx * dt * 0.12;
      n.y += n.vy * dt * 0.12;
      n.vx *= 0.92;
      n.vy *= 0.92;
      if (n.life <= 0.02) {
        this.nodes.splice(i, 1);
        continue;
      }
      const px = n.x * 640;
      const py = n.y * 360;
      const r = n.radius * (0.65 + n.life * 0.45);
      const grad = g.createRadialGradient(px, py, 2, px, py, r);
      grad.addColorStop(0, `rgba(235, 220, 200, ${n.life * 0.92})`);
      grad.addColorStop(0.6, `rgba(180, 175, 170, ${n.life * 0.45})`);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.beginPath();
      g.arc(px, py, r, 0, Math.PI * 2);
      g.fill();
    }
  }
}
