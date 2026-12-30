export type Lang = "lv" | "en";
export type InputMode = "demo" | "camera" | "screen" | "phone" | "touch" | "file";
export type FacingMode = "environment" | "user";
export type RoomRenderMode = "code" | "pointcloud" | "polygon" | "hybrid";

export interface RoomOrientation {
  camPitch: number; // radians (-0.45 .. +0.45)
  camRoll: number; // radians (-0.35 .. +0.35)
  camYaw: number; // radians (-0.55 .. +0.55)
  camHeight: number; // meters above floor (0.8 .. 4.5)
  camFov: number; // degrees (38 .. 85)
  horizonY: number; // normalized screen height 0.2 .. 0.8 (0 = top, 1 = bottom)
  roomDepth: number; // physical room depth in meters (4 .. 16)
  floorY: number; // virtual floor Y offset (-5.5 .. -2.5)
  useGyro: boolean;
  showGuide: boolean; // console-only spatial alignment wireframe overlay
  alignUnderlay: number; // live camera ghost opacity during Scan/Align (0..0.75, always 0 in Projector Mode)
}

export interface Settings {
  lang: Lang;
  // source / pre-FX
  mirror: boolean;
  dewarp: number;
  demoStrobe: boolean;
  facingMode: FacingMode;
  // 3D room scan & spatial mapping
  roomMapEnabled: boolean;
  roomRenderMode: RoomRenderMode; // "code" | "pointcloud" | "polygon" | "hybrid"
  roomPlaneStrength: number; // how strongly code rain runs along scanned architectural planes
  spatialPlacement: number; // 0 = classic flat slab, 1 = full 3D foot-to-floor spatial placement
  scanDurationSec: number; // 15s quick scan or 120s (2 min) full precision scan
  orientation: RoomOrientation;
  // active operator
  operatorOn: boolean;
  maxZoom: number;
  operatorEase: number;
  // QC supervisor
  autoGain: boolean;
  gain: number;
  noiseGate: number;
  antiStrobe: boolean;
  // silhouette & kinetic alchemy
  lumaKey: number;
  bgMemory: number; // seconds
  density: number; // figure lattice columns
  trail: number; // seconds of kinetic amber decay ("pagaisinājums")
  kineticWarmth: number; // multiplier for warm golden-orange kinetic ignition
  relief: number;
  rainSpeed: number; // wide speed range: 0.08 (ultra-slow readable) .. 3.5 (fast)
  lineDensity: number; // how many falling vertical code lines are active in 3D space (0.25 .. 1.8)
  airRain: number; // hanging 3D Matrix rain strings suspended throughout the room
  deityParticles: number; // floating 3D vintage-lamp deity-symbol & rune particles
  // lighting, shadows, DoF & atmosphere
  lightRays: number; // golden light-ray illumination & specular highlight exposure
  anamorphicFlare: number; // horizontal cinema lens streaks on bright gold & heads
  shadowSoftness: number; // smooth realistic penumbra softness influenced by light objects
  dofStrength: number;
  dofFocusOffset: number;
  dofAutoFocus: boolean; // lock focus plane automatically onto active dancers or pull manual focus
  vintageWarmth: number; // analog vacuum-tube filament halation & CRT glass warmth
  saturation: number; // analog phosphor color saturation (0.2 .. 2.0)
  crtMicroMask: number; // vintage CRT phosphor triad & sub-pixel monitor texture (0 .. 1.8)
  shadows: number;
  reflections: number;
  geometry: number;
  geoInteraction: number; // how strongly sacred geometry reacts to moving people & code particles
  glow: number;
  scanlines: number;
  exposure: number;
  drift: number;
  renderScale: number;
  autoFpsGuard: boolean;
  // mantras
  mantras: string;
  mantraShare: number;
  useOldLatvian1111: boolean;
  // profiles
  profile: number;
  autopilot: boolean;
  autopilotSec: number;
  morphSec: number;
}

export const DEFAULT_ORIENTATION: RoomOrientation = {
  camPitch: 0.04,
  camRoll: 0.0,
  camYaw: 0.0,
  camHeight: 1.75,
  camFov: 56,
  horizonY: 0.54,
  roomDepth: 9.0,
  floorY: -4.3,
  useGyro: false,
  showGuide: false,
  alignUnderlay: 0.42,
};

export const DEFAULT_MANTRAS = [
  "Kas nemainās, tas kļūst par akmeni bez atbalss",
  "Sidraba klusumā dvēsele sadzird pati savu vārdu",
  "Uz slapja bruģa laternas sēj siltu zeltu",
  "Aproksimācija ir precīzāka par pārāk stingru patiesību",
  "Nomet bruņas — tās sargā tikai no dzīvības",
  "Kur Austras koks zaļo, tur diena nekad neizdziest",
].join("\n");

export const DEFAULT_SETTINGS: Settings = {
  lang: "lv",
  mirror: false,
  dewarp: 0.08,
  demoStrobe: false,
  facingMode: "environment",
  roomMapEnabled: true,
  roomRenderMode: "hybrid",
  roomPlaneStrength: 0.9,
  spatialPlacement: 0.85,
  scanDurationSec: 120,
  orientation: { ...DEFAULT_ORIENTATION },
  operatorOn: true,
  maxZoom: 1.32,
  operatorEase: 5.0,
  autoGain: true,
  gain: 1.0,
  noiseGate: 0.042,
  antiStrobe: true,
  lumaKey: 0.34,
  bgMemory: 45,
  density: 192,
  trail: 1.45,
  kineticWarmth: 1.15,
  relief: 1.2,
  rainSpeed: 0.55,
  lineDensity: 1.0,
  airRain: 1.08,
  deityParticles: 1.18,
  lightRays: 1.15,
  anamorphicFlare: 0.88,
  shadowSoftness: 1.05,
  dofStrength: 1.25,
  dofFocusOffset: 0.0,
  dofAutoFocus: true,
  vintageWarmth: 1.12,
  saturation: 1.15,
  crtMicroMask: 0.88,
  shadows: 1.12,
  reflections: 1.14,
  geometry: 1.1,
  geoInteraction: 1.0,
  glow: 1.08,
  scanlines: 0.24,
  exposure: 1.0,
  drift: 0.32,
  renderScale: 1.0,
  autoFpsGuard: true,
  mantras: DEFAULT_MANTRAS,
  mantraShare: 0.72,
  useOldLatvian1111: true,
  profile: 0,
  autopilot: false,
  autopilotSec: 45,
  morphSec: 6.5,
};

const STORAGE_KEY = "vakuums-projection-console-v2";

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, orientation: { ...DEFAULT_ORIENTATION } };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      orientation: {
        ...DEFAULT_ORIENTATION,
        ...(parsed.orientation || {}),
      },
    };
  } catch {
    return { ...DEFAULT_SETTINGS, orientation: { ...DEFAULT_ORIENTATION } };
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* private mode or storage restricted */
  }
}
