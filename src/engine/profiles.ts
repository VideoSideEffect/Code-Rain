export type RGB = [number, number, number];

/**
 * Six dramatically distinct vintage vacuum-tube / analog phosphor visitation profiles
 * (zero cheap neon — every profile is rooted in authentic CRT, Nixie, P31, P7, tungsten
 * filament, and antique cinema-tube color chemistry).
 * Each profile transforms:
 *   - Phosphor & kinetic alchemy palette
 *   - 3D architectural curtain topology (Cathedral, Amphitheatre, Cylinder, Dome, Corridor, Helix)
 *   - Volumetric 3D Sacred Geometry solid & density field
 *   - Lighting angle, shadow drama, DoF bokeh depth, rain cadence, and deity-particle atmosphere
 */
export interface ProfileValues {
  // Primary static phosphor code palette
  base: RGB;
  head: RGB;
  tail: RGB;
  // Live kinetic movement / golden light-ray specular ignition palette
  kineticHot: RGB;
  kineticCool: RGB;
  // Deep-to-mid 3D volumetric sacred geometry color
  geo: RGB;
  // Atmospheric volumetric light-ray & specular tint
  rayColor: RGB;
  // Bloom phosphor halo & anamorphic horizontal flare tint
  halo: RGB;
  flare: RGB;
  // Subtle vacuum-tube ambient glass warmth tint
  tubeGlow: RGB;
  // Directional Matrix rain flow (flowDown stays dominant so text reads cleanly top-to-bottom!)
  flowDown: number;
  flowUp: number;
  flowSide: number;
  rainSpeed: number;
  tailLen: number;
  air: number; // hanging 3D air Matrix rain strings
  particles: number; // floating 3D deity-emblem / code-symbol vintage dust particles
  gold: number; // Blinn-Phong specular + bright-part highlight exposure
  streak: number; // anamorphic horizontal flare strength
  relief: number;
  shadow: number;
  reflect: number;
  rayGain: number;
  geoBright: number;
  geoScale: number;
  geoSpin: number;
  geoDepthZ: number;
  camY: number;
  camDist: number;
  camYaw: number;
  lightX: number;
  lightY: number;
  lightZ: number;
  wall: number;
  mid: number;
  fold: number;
  foldFreq: number;
  bloom: number;
  dofBlur: number;
}

export interface Profile {
  nameLv: string;
  nameEn: string;
  branchLv: string;
  branchEn: string;
  geometryLv: string;
  geometryEn: string;
  v: ProfileValues;
}

export const PROFILES: Profile[] = [
  {
    // 1. Classic P31 Oscilloscope Emerald + Warm Nixie Amber Kinetics
    nameLv: "P31 Smaragds",
    nameEn: "P31 Emerald",
    branchLv: "Katedrāles plaknes",
    branchEn: "Cathedral Planes",
    geometryLv: "3D Dzīvības Zieds",
    geometryEn: "3D Flower of Life",
    v: {
      base: [0.06, 0.78, 0.36],
      head: [0.68, 0.99, 0.76],
      tail: [0.015, 0.25, 0.13],
      kineticHot: [1.0, 0.72, 0.22],
      kineticCool: [0.88, 0.34, 0.05],
      geo: [0.22, 0.70, 0.40],
      rayColor: [1.0, 0.78, 0.32],
      halo: [0.34, 0.95, 0.56],
      flare: [1.0, 0.76, 0.30],
      tubeGlow: [0.04, 0.14, 0.07],
      flowDown: 1.0,
      flowUp: 0.0,
      flowSide: 0.0,
      rainSpeed: 0.84,
      tailLen: 1.48,
      air: 1.05,
      particles: 1.0,
      gold: 0.88,
      streak: 0.44,
      relief: 1.65,
      shadow: 1.08,
      reflect: 1.05,
      rayGain: 1.05,
      geoBright: 0.64,
      geoScale: 1.08,
      geoSpin: 0.024,
      geoDepthZ: -3.2,
      camY: 1.25,
      camDist: 16.4,
      camYaw: 0.0,
      lightX: -6.2,
      lightY: 7.4,
      lightZ: 9.4,
      wall: 0.96,
      mid: 0.86,
      fold: 0.35,
      foldFreq: 0.65,
      bloom: 0.98,
      dofBlur: 1.05,
    },
  },
  {
    // 2. Vintage Nixie Tube Burnt-Orange & Molten Tungsten Gold
    nameLv: "Niksija Dzintars",
    nameEn: "Nixie Amber",
    branchLv: "Amfiteātra arka",
    branchEn: "Amphitheatre Arc",
    geometryLv: "3D Meru Šrī Jantra",
    geometryEn: "3D Meru Sri Yantra",
    v: {
      base: [0.92, 0.46, 0.10],
      head: [1.0, 0.90, 0.58],
      tail: [0.34, 0.11, 0.02],
      kineticHot: [1.0, 0.88, 0.48],
      kineticCool: [0.94, 0.32, 0.04],
      geo: [0.96, 0.58, 0.16],
      rayColor: [1.0, 0.74, 0.24],
      halo: [1.0, 0.58, 0.16],
      flare: [1.0, 0.76, 0.28],
      tubeGlow: [0.16, 0.07, 0.02],
      flowDown: 0.92,
      flowUp: 0.08,
      flowSide: 0.0,
      rainSpeed: 0.68,
      tailLen: 1.64,
      air: 1.15,
      particles: 1.35,
      gold: 1.24,
      streak: 0.68,
      relief: 1.82,
      shadow: 1.04,
      reflect: 1.16,
      rayGain: 1.32,
      geoBright: 0.74,
      geoScale: 1.15,
      geoSpin: 0.016,
      geoDepthZ: -2.7,
      camY: 1.85,
      camDist: 16.8,
      camYaw: 0.09,
      lightX: 6.8,
      lightY: 6.8,
      lightZ: 9.0,
      wall: 0.94,
      mid: 0.84,
      fold: 0.62,
      foldFreq: 0.95,
      bloom: 1.12,
      dofBlur: 1.18,
    },
  },
  {
    // 3. Vintage P7 Baltic Moonlit Silver-Teal + Warm Champagne-Gold Kinetics
    nameLv: "Baltijas Mēness",
    nameEn: "Baltic Moon",
    branchLv: "Svētnīcas cilindrs",
    branchEn: "Sanctuary Cylinder",
    geometryLv: "3D Metatrona Režģis",
    geometryEn: "3D Metatron Lattice",
    v: {
      base: [0.20, 0.72, 0.78],
      head: [0.76, 0.97, 0.98],
      tail: [0.04, 0.21, 0.28],
      kineticHot: [1.0, 0.80, 0.42],
      kineticCool: [0.78, 0.46, 0.14],
      geo: [0.36, 0.78, 0.86],
      rayColor: [0.94, 0.86, 0.62],
      halo: [0.30, 0.82, 0.90],
      flare: [0.96, 0.86, 0.56],
      tubeGlow: [0.04, 0.10, 0.13],
      flowDown: 0.92,
      flowUp: 0.0,
      flowSide: 0.08,
      rainSpeed: 0.58,
      tailLen: 1.78,
      air: 1.28,
      particles: 1.25,
      gold: 0.82,
      streak: 0.46,
      relief: 1.98,
      shadow: 0.96,
      reflect: 1.24,
      rayGain: 0.98,
      geoBright: 0.72,
      geoScale: 1.18,
      geoSpin: -0.032,
      geoDepthZ: -2.4,
      camY: 0.92,
      camDist: 15.8,
      camYaw: -0.10,
      lightX: -3.6,
      lightY: 8.8,
      lightZ: 8.4,
      wall: 1.04,
      mid: 0.92,
      fold: 0.85,
      foldFreq: 0.52,
      bloom: 1.08,
      dofBlur: 1.32,
    },
  },
  {
    // 4. Vacuum-Tube Filament Ruby-Copper + Solar-Gold Kinetic Flares
    nameLv: "Karstā Lampa",
    nameEn: "Hot Filament",
    branchLv: "Dzīvais kupols",
    branchEn: "Vaulted Dome",
    geometryLv: "3D Tora Virpulis",
    geometryEn: "3D Torus Vortex",
    v: {
      base: [0.86, 0.26, 0.14],
      head: [1.0, 0.80, 0.48],
      tail: [0.30, 0.05, 0.03],
      kineticHot: [1.0, 0.84, 0.34],
      kineticCool: [0.96, 0.38, 0.06],
      geo: [0.92, 0.42, 0.18],
      rayColor: [1.0, 0.70, 0.26],
      halo: [0.95, 0.36, 0.18],
      flare: [1.0, 0.78, 0.30],
      tubeGlow: [0.16, 0.04, 0.02],
      flowDown: 0.90,
      flowUp: 0.10,
      flowSide: 0.0,
      rainSpeed: 0.78,
      tailLen: 1.54,
      air: 1.12,
      particles: 1.42,
      gold: 1.15,
      streak: 0.64,
      relief: 1.88,
      shadow: 1.12,
      reflect: 1.10,
      rayGain: 1.24,
      geoBright: 0.76,
      geoScale: 1.22,
      geoSpin: 0.048,
      geoDepthZ: -2.5,
      camY: 1.48,
      camDist: 16.2,
      camYaw: 0.08,
      lightX: 5.2,
      lightY: 7.6,
      lightZ: 9.8,
      wall: 0.94,
      mid: 0.90,
      fold: 0.68,
      foldFreq: 1.22,
      bloom: 1.10,
      dofBlur: 1.16,
    },
  },
  {
    // 5. Storm-Moss Chartreuse + Blazing Copper Thunder Shafts & High-Contrast Corridor Shadows
    nameLv: "Pērkona Sūna",
    nameEn: "Thunder Moss",
    branchLv: "Perspektīvas koridors",
    branchEn: "Perspective Hall",
    geometryLv: "3D Merkaba",
    geometryEn: "3D Merkaba",
    v: {
      base: [0.32, 0.80, 0.18],
      head: [0.84, 0.99, 0.56],
      tail: [0.06, 0.22, 0.04],
      kineticHot: [1.0, 0.64, 0.16],
      kineticCool: [0.92, 0.28, 0.03],
      geo: [0.78, 0.66, 0.18],
      rayColor: [1.0, 0.74, 0.22],
      halo: [0.54, 0.92, 0.30],
      flare: [1.0, 0.72, 0.22],
      tubeGlow: [0.06, 0.13, 0.03],
      flowDown: 1.0,
      flowUp: 0.0,
      flowSide: 0.0,
      rainSpeed: 1.02,
      tailLen: 1.32,
      air: 0.98,
      particles: 1.12,
      gold: 1.26,
      streak: 0.72,
      relief: 2.12,
      shadow: 1.36,
      reflect: 1.12,
      rayGain: 1.38,
      geoBright: 0.64,
      geoScale: 1.10,
      geoSpin: 0.056,
      geoDepthZ: -2.9,
      camY: 0.82,
      camDist: 15.9,
      camYaw: -0.06,
      lightX: -7.8,
      lightY: 5.4,
      lightZ: 8.6,
      wall: 0.92,
      mid: 0.82,
      fold: 0.30,
      foldFreq: 1.65,
      bloom: 1.02,
      dofBlur: 1.02,
    },
  },
  {
    // 6. Antique Sepia-Parchment Cinema Tube + Emerald-Verdigris Kinetic Shimmer
    nameLv: "Vecā Hronika",
    nameEn: "Sepia Chronicle",
    branchLv: "Kosmiskā spirāle",
    branchEn: "Cosmic Helix",
    geometryLv: "3D Fibonači Sfēra",
    geometryEn: "3D Fibonacci Sphere",
    v: {
      base: [0.80, 0.70, 0.46],
      head: [0.99, 0.95, 0.80],
      tail: [0.24, 0.18, 0.09],
      kineticHot: [0.26, 0.88, 0.62],
      kineticCool: [0.10, 0.46, 0.36],
      geo: [0.86, 0.74, 0.44],
      rayColor: [0.98, 0.88, 0.62],
      halo: [0.88, 0.76, 0.48],
      flare: [0.46, 0.92, 0.72],
      tubeGlow: [0.12, 0.09, 0.05],
      flowDown: 0.92,
      flowUp: 0.0,
      flowSide: 0.08,
      rainSpeed: 0.52,
      tailLen: 1.88,
      air: 1.32,
      particles: 1.38,
      gold: 0.96,
      streak: 0.52,
      relief: 1.56,
      shadow: 0.96,
      reflect: 1.24,
      rayGain: 1.12,
      geoBright: 0.74,
      geoScale: 1.18,
      geoSpin: 0.022,
      geoDepthZ: -2.2,
      camY: 2.05,
      camDist: 17.2,
      camYaw: 0.0,
      lightX: 0.5,
      lightY: 9.2,
      lightZ: 8.4,
      wall: 0.92,
      mid: 0.78,
      fold: 0.52,
      foldFreq: 0.8,
      bloom: 1.06,
      dofBlur: 1.38,
    },
  },
];

export function blendProfiles(w: number[]): ProfileValues {
  const out: Record<string, number | number[]> = {};
  const first = PROFILES[0].v as unknown as Record<string, number | number[]>;
  for (const key of Object.keys(first)) {
    const sample = first[key];
    if (Array.isArray(sample)) {
      const acc = [0, 0, 0];
      PROFILES.forEach((p, i) => {
        const c = (p.v as unknown as Record<string, number[]>)[key];
        for (let k = 0; k < 3; k++) acc[k] += c[k] * w[i];
      });
      out[key] = acc;
    } else {
      let acc = 0;
      PROFILES.forEach((p, i) => {
        acc += (p.v as unknown as Record<string, number>)[key] * w[i];
      });
      out[key] = acc;
    }
  }
  return out as unknown as ProfileValues;
}
