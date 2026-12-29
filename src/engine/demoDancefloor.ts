/**
 * Built-in underground techno demo dancefloor (126 BPM).
 * Articulated dancers with expressive arm/hand gestures, grounded club illumination,
 * moving warm truss lamps, realistic camera sensor noise, and optional strobe burst
 * to test the Anti-Strobe Shield. Feeds the exact same pipeline as a live camera.
 */
type P = { x: number; y: number };

interface Dancer {
  x: number;
  depth: number;
  style: number;
  phase: number;
  tone: [number, number, number];
  drift: number;
  hair: boolean;
}

const BPM = 126;

export class DemoDancefloor {
  readonly canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  private noise = document.createElement("canvas");
  private dancers: Dancer[] = [
    { x: 0.21, depth: 0.52, style: 0, phase: 0.0, tone: [198, 178, 166], drift: 0.036, hair: false },
    { x: 0.39, depth: 0.18, style: 1, phase: 0.55, tone: [154, 172, 192], drift: 0.03, hair: true },
    { x: 0.55, depth: 0.94, style: 2, phase: 0.2, tone: [216, 198, 182], drift: 0.048, hair: true },
    { x: 0.72, depth: 0.34, style: 3, phase: 0.78, tone: [174, 192, 172], drift: 0.04, hair: false },
    { x: 0.85, depth: 0.68, style: 4, phase: 0.42, tone: [192, 172, 188], drift: 0.028, hair: false },
  ];

  constructor() {
    this.canvas.width = 640;
    this.canvas.height = 360;
    this.ctx = this.canvas.getContext("2d")!;
    this.noise.width = this.noise.height = 128;
    const n = this.noise.getContext("2d")!;
    const img = n.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    n.putImageData(img, 0, 0);
  }

  private limb(a: P, b: P, wa: number, wb: number) {
    const g = this.ctx;
    wa *= 1.18;
    wb *= 1.18;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const nx = Math.sin(ang);
    const ny = -Math.cos(ang);
    g.beginPath();
    g.moveTo(a.x + (nx * wa) / 2, a.y + (ny * wa) / 2);
    g.lineTo(b.x + (nx * wb) / 2, b.y + (ny * wb) / 2);
    g.arc(b.x, b.y, wb / 2, ang - Math.PI / 2, ang + Math.PI / 2);
    g.lineTo(a.x - (nx * wa) / 2, a.y - (ny * wa) / 2);
    g.arc(a.x, a.y, wa / 2, ang + Math.PI / 2, ang + Math.PI * 1.5);
    g.fill();
  }

  private drawDancer(d: Dancer, t: number) {
    const g = this.ctx;
    const beat = (t * BPM) / 60 + d.phase;
    const s = 0.74 + d.depth * 0.42;
    const cx =
      (d.x + Math.sin(t * 0.18 + d.phase * 9) * d.drift) * 640 +
      Math.sin(beat * Math.PI * 0.5) * 7 * s;
    const floor = 292 + d.depth * 52;
    const bounce = Math.pow(Math.abs(Math.sin(beat * Math.PI)), 0.72);
    const phraseTurn = Math.sin(t * 0.31 + d.phase * 7);

    const hip: P = { x: cx + Math.sin(beat * Math.PI) * 6 * s, y: floor - (94 - bounce * 9) * s };
    const lean = Math.sin(beat * Math.PI * 0.5) * 0.14 + phraseTurn * 0.05;
    const chest: P = { x: hip.x + Math.sin(lean) * 62 * s, y: hip.y - Math.cos(lean) * 62 * s };
    const head: P = {
      x: chest.x + Math.sin(lean * 1.4) * 29 * s,
      y: chest.y - 30 * s + Math.sin(beat * Math.PI * 2) * 2.4 * s,
    };

    const arms: [number, number][] = [];
    for (const side of [-1, 1]) {
      const b = beat * Math.PI;
      let upper = 0.4;
      let fore = 0.8;
      switch (d.style) {
        case 0: // meditative hands raised
          upper = 2.32 + Math.sin(b * 0.5) * 0.36 * side + phraseTurn * 0.22;
          fore = 2.88 + Math.sin(b) * 0.42;
          break;
        case 1: // sweeping slow trance sway
          upper = 1.05 + Math.sin(b * 0.5) * 0.88 * side;
          fore = upper + 0.65 + Math.sin(b) * 0.45;
          break;
        case 2: // expressive techno pulse
          if (side > 0) {
            upper = 2.18 + bounce * 0.48;
            fore = 3.35 - bounce * 0.78;
          } else {
            upper = 0.62 + Math.sin(b * 0.5) * 0.35;
            fore = 1.95 + Math.sin(b) * 0.35;
          }
          break;
        case 3: // grounded groove
          upper = 0.98 + Math.sin(b + side) * 0.35;
          fore = -0.3 + Math.sin(b * 2 + side) * 0.55;
          break;
        default: // flowing liquid wave
          upper = 1.55 + Math.sin(b * 0.5 + side * 1.2) * 0.62;
          fore = upper + Math.sin(b * 0.5 + side * 1.2 - 1.3) * 1.08;
      }
      arms.push([upper, fore]);
    }

    const [r, gr, bl] = d.tone;
    const dim = 0.66 + d.depth * 0.34;
    const grad = g.createLinearGradient(cx - 45 * s, chest.y - 40, cx + 45 * s, floor);
    grad.addColorStop(0, `rgb(${r * dim},${gr * dim},${bl * dim})`);
    grad.addColorStop(0.5, `rgb(${r * dim * 0.76},${gr * dim * 0.76},${bl * dim * 0.76})`);
    grad.addColorStop(1, `rgb(${r * dim * 0.5},${gr * dim * 0.5},${bl * dim * 0.52})`);
    g.fillStyle = grad;

    for (const side of [-1, 1]) {
      const lift = Math.max(0, Math.sin(beat * Math.PI + (side > 0 ? 0 : Math.PI)));
      const foot: P = {
        x: cx + side * (19 + (d.style === 3 ? lift * 12 : 4)) * s,
        y: floor - lift * (d.style === 3 ? 16 : 8) * s,
      };
      const h: P = { x: hip.x + side * 9 * s, y: hip.y };
      const knee: P = {
        x: (h.x + foot.x) / 2 + side * (6 + bounce * 4) * s,
        y: (h.y + foot.y) / 2 + 2 * s,
      };
      this.limb(h, knee, 18 * s, 13 * s);
      this.limb(knee, foot, 13 * s, 9 * s);
      this.limb(foot, { x: foot.x + side * 9 * s, y: foot.y + 1 }, 9 * s, 7 * s);
    }

    const ux = Math.cos(lean);
    const uy = Math.sin(lean);
    const sh = 23 * s;
    const hw = 14 * s;
    g.beginPath();
    g.moveTo(chest.x - ux * sh, chest.y - uy * sh);
    g.quadraticCurveTo(chest.x, chest.y - 11 * s, chest.x + ux * sh, chest.y + uy * sh);
    g.lineTo(hip.x + ux * hw, hip.y + uy * hw + 4 * s);
    g.lineTo(hip.x - ux * hw, hip.y - uy * hw + 4 * s);
    g.closePath();
    g.fill();

    this.limb({ x: chest.x, y: chest.y - 5 * s }, head, 10 * s, 9 * s);
    g.beginPath();
    g.ellipse(head.x, head.y - 2 * s, 12.5 * s, 15 * s, lean, 0, Math.PI * 2);
    g.fill();
    if (d.hair) {
      const swing = Math.sin(beat * Math.PI - 0.9) * 16 * s;
      this.limb(
        { x: head.x, y: head.y - 12 * s },
        { x: head.x - 15 * s + swing, y: head.y + 13 * s },
        17 * s,
        5 * s,
      );
    }

    arms.forEach(([upper, fore], i) => {
      const side = i === 0 ? -1 : 1;
      const sp: P = { x: chest.x + side * ux * 20 * s, y: chest.y + side * uy * 20 * s + 3 * s };
      const elbow: P = { x: sp.x + side * Math.sin(upper) * 34 * s, y: sp.y + Math.cos(upper) * 34 * s };
      const hand: P = { x: elbow.x + side * Math.sin(fore) * 33 * s, y: elbow.y + Math.cos(fore) * 33 * s };
      this.limb(sp, elbow, 13 * s, 9 * s);
      this.limb(elbow, hand, 9 * s, 6 * s);
      g.beginPath();
      g.arc(hand.x, hand.y, 5.5 * s, 0, Math.PI * 2);
      g.fill();
    });
  }

  draw(t: number, strobeEnabled: boolean, empty = false, sweep?: { yaw: number; pitch: number } | null) {
    const g = this.ctx;
    const sx = sweep ? sweep.yaw * 3.4 : 0;
    const sy = sweep ? sweep.pitch * 3.0 : 0;

    const bg = g.createLinearGradient(0, 0, 0, 360);
    bg.addColorStop(0, "#06070a");
    bg.addColorStop(0.68, "#0f1217");
    bg.addColorStop(1, "#070809");
    g.fillStyle = bg;
    g.fillRect(0, 0, 640, 360);

    // Back wall architectural panels (far depth parallax = 0.55x)
    const farX = sx * 0.55;
    const farY = sy * 0.55;
    g.strokeStyle = "rgba(44, 52, 58, 0.55)";
    g.lineWidth = 1.5;
    for (let k = -1; k <= 5; k++) {
      const x = 60 + k * 108 - farX;
      g.beginPath();
      g.moveTo(x, 38 - farY);
      g.lineTo(x, 265 - farY);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(0, 265 - farY);
    g.lineTo(640, 265 - farY);
    g.stroke();

    // Floor perspective lines (mid-near parallax)
    g.strokeStyle = "rgba(38, 48, 44, 0.45)";
    for (let k = -3; k <= 3; k++) {
      g.beginPath();
      g.moveTo(320 - farX + k * 54, 265 - farY);
      g.lineTo(320 - sx * 1.15 + k * 138, 360);
      g.stroke();
    }

    // Mid-depth DJ booth (parallax = 0.85x)
    const midX = sx * 0.85;
    const midY = sy * 0.85;
    g.fillStyle = "#171a1f";
    g.fillRect(246 - midX, 232 - midY, 148, 54);
    g.strokeStyle = "#292f36";
    g.strokeRect(246 - midX, 232 - midY, 148, 54);

    // Near side speaker stacks (near parallax = 1.35x -> strong real disparity during sweep!)
    const nearX = sx * 1.35;
    const nearY = sy * 1.25;
    g.fillStyle = "#1a1e24";
    g.fillRect(10 - nearX, 144 - nearY, 58, 158);
    g.fillRect(572 - nearX, 144 - nearY, 58, 158);
    g.fillStyle = "#262b33";
    for (const bx of [39, 601]) {
      for (const by of [182, 248]) {
        g.beginPath();
        g.arc(bx - nearX, by - nearY, 20, 0, Math.PI * 2);
        g.fill();
      }
    }

    // Warm analog truss fixtures picked up by hotspot tracker
    const lamps = [
      { x: 122 + Math.sin(t * 0.21) * 44 - farX, y: 36 - farY, c: "255,160,72" },
      { x: 326 + Math.sin(t * 0.16 + 2) * 76 - farX, y: 26 - farY, c: "140,225,165" },
      { x: 526 + Math.sin(t * 0.26 + 4) * 42 - farX, y: 42 - farY, c: "255,130,62" },
    ];
    lamps.forEach((l, i) => {
      const pulse = 0.84 + 0.16 * Math.sin(t * (BPM / 60) * Math.PI + i * 2);
      const halo = g.createRadialGradient(l.x, l.y, 0, l.x, l.y, 26);
      halo.addColorStop(0, `rgba(255,255,255,${pulse})`);
      halo.addColorStop(0.24, `rgba(${l.c},${0.88 * pulse})`);
      halo.addColorStop(1, `rgba(${l.c},0)`);
      g.fillStyle = halo;
      g.fillRect(l.x - 26, l.y - 26, 52, 52);
      g.fillStyle = "#fff";
      g.beginPath();
      g.arc(l.x, l.y, 5.5, 0, Math.PI * 2);
      g.fill();
    });

    if (!empty && !sweep) {
      [...this.dancers].sort((a, b) => a.depth - b.depth).forEach((d) => this.drawDancer(d, t));
    }

    // Realistic camera sensor grain
    g.globalAlpha = 0.032;
    const ox = (Math.random() * 128) | 0;
    const oy = (Math.random() * 128) | 0;
    for (let x = -ox; x < 640; x += 128) {
      for (let y = -oy; y < 360; y += 128) g.drawImage(this.noise, x, y);
    }
    g.globalAlpha = 1;

    if (strobeEnabled && t % 8.5 > 7.7 && (t * 9) % 1 < 0.45) {
      g.fillStyle = "rgba(255,255,255,0.62)";
      g.fillRect(0, 0, 640, 360);
    }
  }
}
