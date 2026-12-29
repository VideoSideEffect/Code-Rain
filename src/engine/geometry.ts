/**
 * Six truly 3D volumetric sacred-geometry structures with identical vertex counts
 * so they morph smoothly 1:1 across 3D room volume and physically interact with
 * moving dancers and passing code particles.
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

const circle3D = (cx: number, cy: number, cz: number, r: number, tiltX = 0, tiltY = 0): Segment => {
  const cX = Math.cos(tiltX), sX = Math.sin(tiltX);
  const cY = Math.cos(tiltY), sY = Math.sin(tiltY);
  return {
    len: TAU * r,
    at: (t) => {
      const a = t * TAU;
      let x = Math.cos(a) * r;
      let y = Math.sin(a) * r;
      let z = 0;
      const y1 = y * cX - z * sX;
      const z1 = y * sX + z * cX;
      const x2 = x * cY + z1 * sY;
      const z2 = -x * sY + z1 * cY;
      return [cx + x2, cy + y1, cz + z2];
    },
  };
};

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
    // W channel stores harmonic phase for ripple & particle coupling
    out.set([p[0], p[1], p[2], (i % 96) / 96], i * 4);
  }
  return out;
}

function hexCenters(rings: number, r: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let q = -rings; q <= rings; q++) {
    for (let s = -rings; s <= rings; s++) {
      if (Math.abs(q + s) > rings) continue;
      pts.push([r * (q + s / 2), r * s * (Math.sqrt(3) / 2)]);
    }
  }
  return pts;
}

/** 1. Volumetric 3D Flower of Life Cathedral (3 nested depth tiers + axial Z-filaments) */
function flowerOfLife3D() {
  const r = 1 / 3;
  const segs: Segment[] = [];
  const centers = hexCenters(2, r);
  // Front, mid, and deep depth shells
  for (const [cx, cy] of centers) {
    const rad = Math.hypot(cx, cy);
    const zCurve = 0.42 - rad * 0.55; // domes forward at center
    segs.push(circle3D(cx, cy, zCurve, r));
  }
  // Inner secondary depth tier
  for (const [cx, cy] of hexCenters(1, r * 1.15)) {
    segs.push(circle3D(cx, cy, -0.58, r * 0.92));
    segs.push(line([cx, cy, 0.35], [cx, cy, -0.58]));
  }
  // Outer 3D armillary sanctuary rings (gracefully angled, never edge-on)
  segs.push(circle3D(0, 0, -0.15, 1.06, 0.14, 0.0));
  segs.push(circle3D(0, 0, -0.35, 1.16, -0.22, 0.28));
  segs.push(circle3D(0, 0, -0.52, 1.24, 0.24, -0.22));
  return distribute(segs);
}

/** 2. 3D Meru Pyramidal Sri Yantra (stepped Z elevation converging toward glowing Bindu apex) */
function sriYantra3D() {
  const segs: Segment[] = [];
  const tri3D = (apexY: number, baseY: number, half: number, zBase: number, zApex: number) => {
    const a: V3 = [0, apexY, zApex];
    const b: V3 = [-half, baseY, zBase];
    const c: V3 = [half, baseY, zBase];
    segs.push(line(a, b), line(b, c), line(c, a));
    // Connect each corner softly toward the Meru inner spine
    segs.push(line(a, [0, 0, 0.65]));
  };
  tri3D(0.76, -0.34, 0.68, -0.35, 0.15);
  tri3D(0.56, -0.56, 0.64, -0.22, 0.28);
  tri3D(0.36, -0.20, 0.44, -0.05, 0.42);
  tri3D(0.18, -0.74, 0.48, -0.12, 0.50);
  tri3D(-0.76, 0.34, 0.68, -0.32, 0.18);
  tri3D(-0.56, 0.56, 0.64, -0.18, 0.32);
  tri3D(-0.42, 0.20, 0.46, -0.02, 0.44);
  tri3D(-0.24, 0.74, 0.48, -0.10, 0.52);
  tri3D(-0.12, 0.12, 0.16, 0.36, 0.62);

  // 3D stepped lotus enclosures
  segs.push(circle3D(0, 0, -0.38, 0.78));
  segs.push(circle3D(0, 0, -0.52, 0.94));
  segs.push(circle3D(0, 0, -0.68, 1.14));
  for (const [count, r0, r1, z0, z1] of [
    [8, 0.78, 0.94, -0.38, -0.50],
    [16, 0.94, 1.14, -0.52, -0.68],
  ] as const) {
    for (let k = 0; k < count; k++) {
      const a = (k / count) * TAU;
      const w = TAU / count / 2;
      const p = (ang: number, r: number, z: number): V3 => [Math.cos(ang) * r, Math.sin(ang) * r, z];
      segs.push(line(p(a - w, r0, z0), p(a, r1, z1)), line(p(a, r1, z1), p(a + w, r0, z0)));
    }
  }
  return distribute(segs);
}

/** 3. 3D Platonic Metatron Hyper-Lattice (13 3D spherical nodes + full 3D icosa-cubic struts) */
function metatron3D() {
  const u = 0.44;
  const nodes: V3[] = [[0, 0, 0.42]];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + Math.PI / 6;
    const zInner = k % 2 === 0 ? 0.32 : -0.22;
    const zOuter = k % 2 === 0 ? -0.45 : 0.18;
    nodes.push([Math.cos(a) * u, Math.sin(a) * u, zInner]);
    nodes.push([Math.cos(a) * u * 2.05, Math.sin(a) * u * 2.05, zOuter]);
  }
  const segs: Segment[] = [];
  for (const [x, y, z] of nodes) {
    segs.push(circle3D(x, y, z, u * 0.42, 0, 0));
    segs.push(circle3D(x, y, z, u * 0.42, Math.PI * 0.5, 0.4));
  }
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      segs.push(line(nodes[i], nodes[j]));
    }
  }
  return distribute(segs);
}

/** 4. 3D Braided Toroidal Energy Field (deep volumetric vortex occupying the room) */
function torusField3D() {
  const segs: Segment[] = [];
  const R = 0.78;
  const r = 0.46;
  const at = (u: number, v: number): V3 => {
    const x = (R + r * Math.cos(v)) * Math.cos(u);
    const y = (R + r * Math.cos(v)) * Math.sin(u);
    const z = r * Math.sin(v) * 1.35;
    const c = Math.cos(0.95);
    const s = Math.sin(0.95);
    return [x, y * c - z * s, y * s + z * c];
  };
  for (let k = 0; k < 40; k++) {
    const u0 = (k / 40) * TAU;
    segs.push({ len: TAU * r, at: (t) => at(u0 + t * 1.1, t * TAU) });
  }
  // Inner counter-wound energy ribs
  for (let k = 0; k < 14; k++) {
    const v0 = (k / 14) * TAU;
    segs.push({ len: TAU * R, at: (t) => at(t * TAU, v0 + t * 2.0) });
  }
  return distribute(segs);
}

/** 5. 3D Interlocking Merkaba Star Tetrahedron + Armillary Containment Rings */
function merkaba3D() {
  const s = 0.72;
  const a: V3[] = [[s, s, s], [-s, -s, s], [-s, s, -s], [s, -s, -s]];
  const b = a.map(([x, y, z]) => [-x, -y, -z] as V3);
  const segs: Segment[] = [];
  for (const t of [a, b]) {
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) segs.push(line(t[i], t[j]));
    }
  }
  // Inner nested octahedron core
  const o = 0.42;
  const oct: V3[] = [[o, 0, 0], [-o, 0, 0], [0, o, 0], [0, -o, 0], [0, 0, o], [0, 0, -o]];
  for (let i = 0; i < 6; i++) {
    for (let j = i + 1; j < 6; j++) {
      if (Math.hypot(oct[i][0] - oct[j][0], oct[i][1] - oct[j][1], oct[i][2] - oct[j][2]) < o * 1.8) {
        segs.push(line(oct[i], oct[j]));
      }
    }
  }
  // Three orthogonal 3D armillary rings
  segs.push(circle3D(0, 0, 0, 1.15, 0, 0));
  segs.push(circle3D(0, 0, 0, 1.15, Math.PI * 0.5, 0));
  segs.push(circle3D(0, 0, 0, 1.15, 0, Math.PI * 0.5));
  return distribute(segs);
}

/** 6. 3D Fibonacci Phyllotaxis Geodesic Sphere + Sweeping Double-Helix Ribbons */
function cosmicHelixSphere3D() {
  const out = new Float32Array(GEO_POINTS * 4);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const sphereCount = Math.floor(GEO_POINTS * 0.7);
  for (let i = 0; i < sphereCount; i++) {
    const u = i / (sphereCount - 1);
    const y = 1 - u * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y)) * 1.05;
    const a = i * golden;
    out.set([Math.cos(a) * r, y * 1.05, Math.sin(a) * r, u], i * 4);
  }
  // Double-helix energy spirals weaving around the sphere
  const helixCount = GEO_POINTS - sphereCount;
  for (let i = 0; i < helixCount; i++) {
    const strand = i % 2;
    const t = i / helixCount;
    const ang = t * TAU * 4.5 + strand * Math.PI;
    const rad = 1.18 + Math.sin(t * Math.PI) * 0.25;
    const y = (t - 0.5) * 2.25;
    out.set([Math.cos(ang) * rad, y, Math.sin(ang) * rad, t], (sphereCount + i) * 4);
  }
  return out;
}

let cachedGeometry: Float32Array | null = null;

/** Ordered 1:1 with PROFILES. */
export function buildSacredGeometry(): Float32Array {
  if (cachedGeometry) return cachedGeometry;
  const shapes = [
    flowerOfLife3D(),
    sriYantra3D(),
    metatron3D(),
    torusField3D(),
    merkaba3D(),
    cosmicHelixSphere3D(),
  ];
  const out = new Float32Array(GEO_POINTS * 4 * shapes.length);
  shapes.forEach((s, i) => out.set(s, i * GEO_POINTS * 4));
  cachedGeometry = out;
  return out;
}

/**
 * Builds a 3D volumetric density field (VOL_RES^3) for the active blended sacred
 * geometry solids so falling Matrix code particles in 3D space illuminate when
 * passing through the geometry volume.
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
