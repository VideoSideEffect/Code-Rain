/**
 * Six truly 3D volumetric Ancient Latvian Deity & Ethnographic Sacred Signs
 * ("Senlatviešu dievību un rakstu zīmes") with identical vertex counts (4,096 pts)
 * so they morph smoothly 1:1 across 3D room volume and physically interact with
 * moving dancers and passing Matrix code rain:
 *   1. 3D Austras Koks (Tree of Dawn · World Axis)
 *   2. 3D Auseklis (Morning Star · Victory of Light)
 *   3. 3D Mēness Krusts (Moon Cross & Starlight Crown)
 *   4. 3D Saules Zīme (Sun Mother · Stepped Solar Rhomb)
 *   5. 3D Pērkona Zīme (Thunder & Dievs Sky Shrine)
 *   6. 3D Māras Krusts & Jumis (Earth Mother Cross & Abundance Gable)
 */
export const GEO_POINTS = 4096;
export const GEO_SHAPES = 6;
/** Resolution of the 3D density volume texture sampled by falling code particles. */
export const VOL_RES = 28;

type V3 = [number, number, number];
type Segment = { len: number; at: (t: number) => V3 };

const TAU = Math.PI * 2;

const line = (a: V3, b: V3): Segment => ({
  len: Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
  at: (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
});

const quadBezier = (a: V3, ctrl: V3, b: V3): Segment => {
  const chord = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const poly =
    Math.hypot(ctrl[0] - a[0], ctrl[1] - a[1], ctrl[2] - a[2]) +
    Math.hypot(b[0] - ctrl[0], b[1] - ctrl[1], b[2] - ctrl[2]);
  return {
    len: 0.5 * (chord + poly),
    at: (t) => {
      const u = 1 - t;
      return [
        u * u * a[0] + 2 * u * t * ctrl[0] + t * t * b[0],
        u * u * a[1] + 2 * u * t * ctrl[1] + t * t * b[1],
        u * u * a[2] + 2 * u * t * ctrl[2] + t * t * b[2],
      ];
    },
  };
};

const arc3D = (
  cx: number,
  cy: number,
  cz: number,
  r: number,
  a0: number,
  a1: number,
  tiltX = 0,
  tiltY = 0,
): Segment => {
  const cX = Math.cos(tiltX), sX = Math.sin(tiltX);
  const cY = Math.cos(tiltY), sY = Math.sin(tiltY);
  return {
    len: Math.abs(a1 - a0) * r,
    at: (t) => {
      const a = a0 + (a1 - a0) * t;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      const y1 = y * cX;
      const z1 = y * sX;
      const x2 = x * cY + z1 * sY;
      const z2 = -x * sY + z1 * cY;
      return [cx + x2, cy + y1, cz + z2];
    },
  };
};

const circle3D = (cx: number, cy: number, cz: number, r: number, tiltX = 0, tiltY = 0): Segment =>
  arc3D(cx, cy, cz, r, 0, TAU, tiltX, tiltY);

/** Adds a crisp 3D Latvian ethnographic diamond (rombs) centered at (cx, cy, cz). */
function pushDiamond(segs: Segment[], cx: number, cy: number, cz: number, rx: number, ry = rx, zTip = cz) {
  const top: V3 = [cx, cy + ry, zTip];
  const right: V3 = [cx + rx, cy, cz];
  const bot: V3 = [cx, cy - ry, zTip];
  const left: V3 = [cx - rx, cy, cz];
  segs.push(line(top, right), line(right, bot), line(bot, left), line(left, top));
}

/** Adds an ethnographic 8-pointed Latvian star (Auseklītis) at (cx, cy, cz). */
function pushAuseklisMini(segs: Segment[], cx: number, cy: number, cz: number, r: number) {
  const inner = r * 0.42;
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * TAU;
    const aMid = ((k + 0.5) / 8) * TAU;
    const a1 = ((k + 1) / 8) * TAU;
    const tip: V3 = [cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, cz + (k % 2 === 0 ? 0.08 : -0.05)];
    const val: V3 = [cx + Math.cos(aMid) * inner, cy + Math.sin(aMid) * inner, cz];
    const nextTip: V3 = [cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, cz + ((k + 1) % 2 === 0 ? 0.08 : -0.05)];
    segs.push(line(tip, val), line(val, nextTip));
  }
}

/** Adds a symmetrical pair of segments mirrored across X=0 (and optional Z depth). */
function pushSym(segs: Segment[], a: V3, b: V3) {
  segs.push(line(a, b));
  if (a[0] !== 0 || b[0] !== 0) {
    segs.push(line([-a[0], a[1], a[2]], [-b[0], b[1], b[2]]));
  }
}

function distribute(segs: Segment[]): Float32Array {
  const total = segs.reduce((s, g) => s + g.len, 0);
  const out = new Float32Array(GEO_POINTS * 4);
  let si = 0;
  let acc = 0;
  for (let i = 0; i < GEO_POINTS; i++) {
    const d = ((i + 0.5) / GEO_POINTS) * total;
    while (si < segs.length - 1 && d > acc + segs[si].len) {
      acc += segs[si].len;
      si++;
    }
    const seg = segs[si];
    const p = seg.at((d - acc) / Math.max(1e-6, seg.len));
    // W channel stores harmonic phase for gentle breathing & Matrix rain coupling
    out.set([p[0], p[1], p[2], (i % 96) / 96], i * 4);
  }
  return out;
}

/** 1. 3D AUSTRAS KOKS — Ancient Latvian Tree of Dawn (World Tree with roots, 3 ethnographic tiers & Auseklis crown) */
function austrasKoks3D() {
  const segs: Segment[] = [];

  // Central World Axis trunk (double braided spine in 3D depth)
  segs.push(line([0, -1.04, 0.08], [0, 0.96, 0.08]));
  segs.push(line([0, -0.98, -0.22], [0, 0.88, -0.22]));
  // Central Saules Sirds (Sun Heart diamond at trunk center)
  pushDiamond(segs, 0, -0.06, 0.14, 0.24, 0.30, 0.24);
  pushDiamond(segs, 0, -0.06, -0.14, 0.15, 0.19, -0.08);
  segs.push(line([0, 0.24, 0.24], [0, 0.13, -0.08]), line([0, -0.36, 0.24], [0, -0.25, -0.08]));

  // Deep underground roots (Zemes Māte / Veļu saknes — symmetrical splayed diamond roots)
  pushSym(segs, [0, -0.58, 0.06], [0.58, -1.02, -0.12]);
  pushSym(segs, [0, -0.74, 0.06], [0.34, -1.06, 0.12]);
  pushSym(segs, [0.30, -0.82, -0.04], [0.46, -0.72, 0.14]);
  pushSym(segs, [0.58, -1.02, -0.12], [0.76, -0.92, -0.18]);
  // Ground horizon root-diamond
  pushDiamond(segs, 0, -0.84, 0.0, 0.28, 0.18, 0.14);

  // Three sweeping Latvian ethnographic bough tiers (front + subtle 3D back-echo branches)
  const tiers: [number, number, number, number][] = [
    [-0.30, 0.96, 0.18, 0.16], // lower grand boughs
    [0.08, 0.86, 0.56, 0.22],  // middle lush boughs
    [0.44, 0.62, 0.84, 0.14],  // upper sky boughs
  ];
  for (const [y0, xTip, yTip, zOut] of tiers) {
    // Sweeping upward curve (front & back 3D depth)
    for (const sgn of [-1, 1]) {
      segs.push(quadBezier([0, y0, 0.08], [sgn * xTip * 0.58, y0 - 0.05, zOut], [sgn * xTip, yTip, zOut * 0.5]));
      segs.push(quadBezier([0, y0, -0.20], [sgn * xTip * 0.52, y0 - 0.02, -zOut - 0.12], [sgn * xTip * 0.92, yTip - 0.04, -zOut * 0.8]));
      // Traditional Laimas slotiņa leaf sprigs along each branch
      for (const f of [0.36, 0.62, 0.84]) {
        const bx = sgn * xTip * f;
        const by = y0 + (yTip - y0) * f * f;
        segs.push(line([bx, by, zOut * 0.6], [bx + sgn * 0.10, by + 0.16, zOut * 0.85]));
        segs.push(line([bx, by, zOut * 0.6], [bx + sgn * 0.15, by - 0.08, zOut * 0.35]));
      }
      // Ethnographic diamond bud at branch tip
      pushDiamond(segs, sgn * xTip, yTip, zOut * 0.5, 0.11, 0.13, zOut * 0.72);
    }
  }

  // Crowning Auseklis star at top of Austras Koks
  pushAuseklisMini(segs, 0, 0.88, 0.16, 0.28);
  // Subtle sanctuary halo framing the World Tree
  segs.push(circle3D(0, 0.0, -0.34, 1.18, 0.06, 0.0));
  return distribute(segs);
}

/** 2. 3D AUSEKLIS — Monumental 8-Pointed Latvian Morning Star (Interlocking Woven Crosses in 3D Relief) */
function auseklis3D() {
  const segs: Segment[] = [];

  // Two interlocking 3D depth shells of the classic 8-pointed Latvian Auseklis
  const buildStar = (R: number, zFront: number, zBack: number) => {
    const inner = R * 0.4142; // exact geometric octagon/star proportion (sqrt(2)-1)
    const mid = R * 0.68;
    // Outer 8-pointed silhouette (interlocking stepped squares rotated 45°)
    for (let k = 0; k < 8; k++) {
      const a0 = (k / 8) * TAU;
      const aMid = ((k + 0.5) / 8) * TAU;
      const a1 = ((k + 1) / 8) * TAU;
      const tipZ = k % 2 === 0 ? zFront : zBack;
      const nextZ = (k + 1) % 2 === 0 ? zFront : zBack;
      const tip: V3 = [Math.cos(a0) * R, Math.sin(a0) * R, tipZ];
      const valley: V3 = [Math.cos(aMid) * inner, Math.sin(aMid) * inner, (zFront + zBack) * 0.5];
      const nextTip: V3 = [Math.cos(a1) * R, Math.sin(a1) * R, nextZ];
      segs.push(line(tip, valley), line(valley, nextTip));

      // Traditional woven Latvian inner rib from center to every star tip
      segs.push(line([0, 0, zFront + 0.14], tip));
      // Ethnographic corner cross-bars (Ausekļa spārni) on each of the 8 star points
      const px = -Math.sin(a0) * (R * 0.13);
      const py = Math.cos(a0) * (R * 0.13);
      const mx = Math.cos(a0) * mid;
      const my = Math.sin(a0) * mid;
      segs.push(line([mx - px, my - py, tipZ], [mx + px, my + py, tipZ]));
    }
    // Inner woven square & rotated diamond core
    const s = inner * 0.86;
    segs.push(
      line([-s, -s, zFront], [s, -s, zFront]),
      line([s, -s, zFront], [s, s, zFront]),
      line([s, s, zFront], [-s, s, zFront]),
      line([-s, s, zFront], [-s, -s, zFront]),
    );
    pushDiamond(segs, 0, 0, zBack, inner * 1.15, inner * 1.15, zFront + 0.08);
  };

  buildStar(1.06, 0.24, -0.14);
  buildStar(0.76, -0.26, -0.48);

  // Connect front & back star tips for rich 3D architectural volume
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU;
    segs.push(
      line(
        [Math.cos(a) * 1.06, Math.sin(a) * 1.06, k % 2 === 0 ? 0.24 : -0.14],
        [Math.cos(a) * 0.76, Math.sin(a) * 0.76, k % 2 === 0 ? -0.26 : -0.48],
      ),
    );
  }
  // Small corner stars between cardinal arms
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + Math.PI / 4;
    pushDiamond(segs, Math.cos(a) * 1.12, Math.sin(a) * 1.12, -0.18, 0.09, 0.09, 0.04);
  }
  return distribute(segs);
}

/** 3. 3D MĒNESS KRUSTS — Latvian Moon Cross (4 Outward Crescent Moons, Central Star & Sietiņš Orbit) */
function menessKrusts3D() {
  const segs: Segment[] = [];

  // Central Baltic Cross + Diamond (Mēness centrs)
  segs.push(line([0, -0.96, 0.14], [0, 0.96, 0.14]), line([-0.96, 0, 0.14], [0.96, 0, 0.14]));
  segs.push(line([-0.68, -0.68, -0.16], [0.68, 0.68, -0.16]), line([-0.68, 0.68, -0.16], [0.68, -0.68, -0.16]));
  pushDiamond(segs, 0, 0, 0.18, 0.36, 0.36, 0.32);
  pushDiamond(segs, 0, 0, -0.20, 0.56, 0.56, -0.06);

  // Four monumental outward-facing Latvian Crescent Moons (Mēness ragi) on N/S/E/W
  const crescents: [number, number, number, number][] = [
    [0, 0.78, Math.PI * 0.15, Math.PI * 0.85],   // Top crescent opening upward
    [0, -0.78, -Math.PI * 0.85, -Math.PI * 0.15], // Bottom crescent opening downward
    [0.78, 0, -Math.PI * 0.35, Math.PI * 0.35],  // Right crescent opening rightward
    [-0.78, 0, Math.PI * 0.65, Math.PI * 1.35],  // Left crescent opening leftward
  ];
  for (const [cx, cy, a0, a1] of crescents) {
    // Double-layered 3D crescent horns (outer arc + inner thicker arc + back depth echo)
    const dirX = Math.sign(cx);
    const dirY = Math.sign(cy);
    segs.push(arc3D(cx, cy, 0.18, 0.38, a0, a1));
    segs.push(arc3D(cx + dirX * 0.08, cy + dirY * 0.08, 0.24, 0.34, a0 + 0.14, a1 - 0.14));
    segs.push(arc3D(cx, cy, -0.22, 0.38, a0, a1));
    // Connect crescent horn tips between front and back 3D shells
    for (const ang of [a0, a1]) {
      segs.push(
        line([cx + Math.cos(ang) * 0.38, cy + Math.sin(ang) * 0.38, 0.18], [cx + Math.cos(ang) * 0.38, cy + Math.sin(ang) * 0.38, -0.22]),
      );
    }
    // Starlight diamond nestled inside each crescent's embrace
    pushDiamond(segs, cx + dirX * 0.22, cy + dirY * 0.22, 0.12, 0.09, 0.09, 0.22);
  }

  // Four diagonal secondary crescents & protective Laimas krusts notches
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + Math.PI / 4;
    const ox = Math.cos(a) * 0.72;
    const oy = Math.sin(a) * 0.72;
    pushDiamond(segs, ox, oy, -0.10, 0.14, 0.14, 0.10);
    segs.push(arc3D(ox, oy, -0.14, 0.22, a - 0.9, a + 0.9));
  }

  // Celestial Sietiņš / Moonlit halo rings in gentle 3D tilt
  segs.push(circle3D(0, 0, -0.30, 1.12, 0.18, -0.15));
  segs.push(circle3D(0, 0, -0.12, 1.22, -0.22, 0.22));
  return distribute(segs);
}

/** 4. 3D SAULES ZĪME — Ancient Latvian Sun Mother (Concentric Stepped Solar Diamonds & 16 Forked Rays) */
function saule3D() {
  const segs: Segment[] = [];

  // Stepped concentric 3D Latvian solar rhombs (Saules rombi — hallmark of Baltic solar ornament!)
  pushDiamond(segs, 0, 0, 0.32, 0.24, 0.24, 0.42);
  pushDiamond(segs, 0, 0, 0.18, 0.48, 0.48, 0.28);
  pushDiamond(segs, 0, 0, 0.02, 0.74, 0.74, 0.12);
  pushDiamond(segs, 0, 0, -0.22, 0.98, 0.98, -0.12);

  // Interlocking upright squares creating the woven Latvian 8-fold Solar Mandala
  for (const [s, z] of [
    [0.34, 0.22],
    [0.54, 0.04],
    [0.72, -0.18],
  ] as const) {
    segs.push(
      line([-s, -s, z], [s, -s, z]),
      line([s, -s, z], [s, s, z]),
      line([s, s, z], [-s, s, z]),
      line([-s, s, z], [-s, -s, z]),
    );
  }

  // 16 Radiant Sunbeams with traditional ethnographic forked & diamond tips
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * TAU;
    const isMajor = k % 2 === 0;
    const r0 = isMajor ? 0.38 : 0.56;
    const r1 = isMajor ? 1.16 : 0.94;
    const z0 = isMajor ? 0.22 : -0.06;
    const z1 = isMajor ? -0.08 : -0.26;
    const p0: V3 = [Math.cos(a) * r0, Math.sin(a) * r0, z0];
    const p1: V3 = [Math.cos(a) * r1, Math.sin(a) * r1, z1];
    segs.push(line(p0, p1));

    if (isMajor) {
      // Forked Saules stari (traditional Baltic sun-ray trident forks)
      const rm = r1 * 0.80;
      const pm: V3 = [Math.cos(a) * rm, Math.sin(a) * rm, (z0 + z1) * 0.5];
      segs.push(
        line(pm, [Math.cos(a - 0.14) * (r1 * 0.96), Math.sin(a - 0.14) * (r1 * 0.96), z1 + 0.08]),
        line(pm, [Math.cos(a + 0.14) * (r1 * 0.96), Math.sin(a + 0.14) * (r1 * 0.96), z1 + 0.08]),
      );
      pushDiamond(segs, p1[0], p1[1], z1, 0.075, 0.075, z1 + 0.10);
    }
  }

  // Inner & outer solar wheel rings
  segs.push(circle3D(0, 0, 0.24, 0.32));
  segs.push(circle3D(0, 0, -0.24, 1.06));
  return distribute(segs);
}

/** 5. 3D PĒRKONA & DIEVA ZĪME — Latvian Thunder Cross (Symmetrical Forked Lightning Cross + Dievs Sky Triangle) */
function perkonsDievs3D() {
  const segs: Segment[] = [];

  // Monumental Dieva Zīme (Sky Father radiant triangle & twin chevrons framing the crown)
  segs.push(
    line([0, 1.08, 0.22], [-0.94, -0.62, -0.14]),
    line([0, 1.08, 0.22], [0.94, -0.62, -0.14]),
    line([-0.94, -0.62, -0.14], [0.94, -0.62, -0.14]),
  );
  // Secondary deeper Sky Roof echo (Dieva Jumts)
  segs.push(
    line([0, 0.84, -0.28], [-0.74, -0.48, -0.42]),
    line([0, 0.84, -0.28], [0.74, -0.48, -0.42]),
    line([-0.74, -0.48, -0.42], [0.74, -0.48, -0.42]),
  );
  // Crown rays above Dievs apex
  segs.push(line([0, 1.08, 0.22], [0, 1.24, 0.26]));
  pushSym(segs, [0.14, 1.04, 0.20], [0.28, 1.18, 0.22]);

  // Central Baltic Pērkona Zaru Krusts (Symmetrical Double-Forked Thunder Cross in 3D!)
  const arms = 4;
  for (let k = 0; k < arms; k++) {
    const a = (k / arms) * TAU;
    const ca = Math.cos(a), sa = Math.sin(a);
    const px = -sa, py = ca;
    const rMain = 0.92;
    const pTip: V3 = [ca * rMain, sa * rMain, 0.14];
    segs.push(line([0, 0, 0.26], pTip));
    segs.push(line([0, 0, -0.22], [ca * rMain * 0.92, sa * rMain * 0.92, -0.22]));

    // Symmetrical Baltic lightning-fork chevrons (2 stepped V-forks per arm)
    for (const [f, span, fwd, zOff] of [
      [0.42, 0.26, 0.22, 0.18],
      [0.70, 0.24, 0.20, 0.08],
    ] as const) {
      const base: V3 = [ca * rMain * f, sa * rMain * f, zOff];
      const leftF: V3 = [base[0] + (ca * fwd + px * span), base[1] + (sa * fwd + py * span), zOff - 0.12];
      const rightF: V3 = [base[0] + (ca * fwd - px * span), base[1] + (sa * fwd - py * span), zOff - 0.12];
      segs.push(line(base, leftF), line(base, rightF));
    }
    // Terminal thunder diamond
    pushDiamond(segs, ca * (rMain + 0.08), sa * (rMain + 0.08), 0.10, 0.085, 0.085, 0.22);
  }

  // Central Thunder Diamond Core + Diagonal Lightning Bolts
  pushDiamond(segs, 0, 0, 0.24, 0.30, 0.30, 0.36);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + Math.PI / 4;
    const ca = Math.cos(a), sa = Math.sin(a);
    const px = -sa, py = ca;
    // Zig-zag lightning bolt ray
    const b0: V3 = [ca * 0.28, sa * 0.28, 0.16];
    const b1: V3 = [ca * 0.56 + px * 0.10, sa * 0.56 + py * 0.10, 0.04];
    const b2: V3 = [ca * 0.72 - px * 0.08, sa * 0.72 - py * 0.08, -0.06];
    const b3: V3 = [ca * 1.04, sa * 1.04, -0.18];
    segs.push(line(b0, b1), line(b1, b2), line(b2, b3));
  }
  return distribute(segs);
}

/** 6. 3D MĀRAS KRUSTS & JUMIS — Latvian Cross of Crosses, Twin Harvest Jumis Gables & Laimas Slotiņa */
function marasKrustsJumis3D() {
  const segs: Segment[] = [];

  // Grand Māras Krusts (Cross of Crosses — Front & Deep 3D Layer)
  for (const [sc, z] of [
    [1.0, 0.18],
    [0.86, -0.26],
  ] as const) {
    segs.push(line([0, -1.02 * sc, z], [0, 1.02 * sc, z]));
    segs.push(line([-1.02 * sc, 0, z], [1.02 * sc, 0, z]));
    // Four inner cross-bars (Māras krusta šķērsstieņi)
    segs.push(line([-0.38 * sc, 0.62 * sc, z], [0.38 * sc, 0.62 * sc, z]));
    segs.push(line([-0.38 * sc, -0.62 * sc, z], [0.38 * sc, -0.62 * sc, z]));
    segs.push(line([0.62 * sc, -0.38 * sc, z], [0.62 * sc, 0.38 * sc, z]));
    segs.push(line([-0.62 * sc, -0.38 * sc, z], [-0.62 * sc, 0.38 * sc, z]));
    // Outer secondary cross-bars (Krustu krusts)
    segs.push(line([-0.24 * sc, 0.86 * sc, z], [0.24 * sc, 0.86 * sc, z]));
    segs.push(line([-0.24 * sc, -0.86 * sc, z], [0.24 * sc, -0.86 * sc, z]));
    segs.push(line([0.86 * sc, -0.24 * sc, z], [0.86 * sc, 0.24 * sc, z]));
    segs.push(line([-0.86 * sc, -0.24 * sc, z], [-0.86 * sc, 0.24 * sc, z]));
  }

  // Twin JUMIS (Abundance & Fertility crossed gables with curling twin ears) crowning top & bottom!
  for (const sy of [1, -1]) {
    const yBase = sy * 0.42;
    const yCross = sy * 0.82;
    const yEar = sy * 1.12;
    pushSym(segs, [0.46, yBase, 0.14], [0, yCross, 0.26]);
    pushSym(segs, [0, yCross, 0.26], [0.30, yEar, 0.18]);
    pushSym(segs, [0.30, yEar, 0.18], [0.46, yCross + sy * 0.14, 0.08]);
  }

  // Flanking LAIMAS SLOTIŅA (Destiny Pine-Branch Chevrons) on left & right arms
  for (const sx of [-1, 1]) {
    for (const xOff of [0.34, 0.56, 0.78]) {
      segs.push(line([sx * xOff, 0, 0.18], [sx * (xOff + 0.18), 0.26, 0.04]));
      segs.push(line([sx * xOff, 0, 0.18], [sx * (xOff + 0.18), -0.26, 0.04]));
    }
  }

  // Central Māras Akas Zīme (Sacred Well of Memory woven center)
  pushDiamond(segs, 0, 0, 0.26, 0.34, 0.34, 0.34);
  pushDiamond(segs, 0, 0, -0.18, 0.52, 0.52, -0.06);

  // Subtle Zalktis protective corners
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      pushDiamond(segs, sx * 0.74, sy * 0.74, -0.08, 0.14, 0.14, 0.12);
    }
  }
  return distribute(segs);
}

let cachedGeometry: Float32Array | null = null;

/** Ordered 1:1 with PROFILES. */
export function buildSacredGeometry(): Float32Array {
  if (cachedGeometry) return cachedGeometry;
  const shapes = [
    austrasKoks3D(),
    auseklis3D(),
    menessKrusts3D(),
    saule3D(),
    perkonsDievs3D(),
    marasKrustsJumis3D(),
  ];
  const out = new Float32Array(GEO_POINTS * 4 * shapes.length);
  shapes.forEach((s, i) => out.set(s, i * GEO_POINTS * 4));
  cachedGeometry = out;
  return out;
}

/**
 * Builds a 3D volumetric density field (VOL_RES^3) for the active blended Latvian
 * deity signs so falling Matrix code particles in 3D space illuminate when passing
 * through the deity emblem volume.
 */
export function buildGeoVolume(weights: number[], gain = 1.0): Uint8Array {
  const geo = buildSacredGeometry();
  const R = VOL_RES;
  const vol = new Float32Array(R * R * R);
  const k = R / 2.6; // solids span roughly [-1.25 .. +1.25]
  for (let s = 0; s < GEO_SHAPES; s++) {
    const w = weights[s] ?? 0;
    if (w < 0.005) continue;
    const base = s * GEO_POINTS * 4;
    for (let i = 0; i < GEO_POINTS; i++) {
      const cx = Math.round(R / 2 + geo[base + i * 4] * k);
      const cy = Math.round(R / 2 + geo[base + i * 4 + 1] * k);
      const cz = Math.round(R / 2 + geo[base + i * 4 + 2] * k);
      for (let dz = -1; dz <= 1; dz++) {
        const zz = cz + dz;
        if (zz < 0 || zz >= R) continue;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = cy + dy;
          if (yy < 0 || yy >= R) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = cx + dx;
            if (xx < 0 || xx >= R) continue;
            const fall = dx === 0 && dy === 0 && dz === 0 ? 1.0 : 0.28;
            vol[zz * R * R + yy * R + xx] += w * fall;
          }
        }
      }
    }
  }
  const out = new Uint8Array(R * R * R);
  const scale = 34 * Math.max(0.2, gain);
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.min(255, Math.round(vol[i] * scale));
  }
  return out;
}
