import { GEO_POINTS } from "./geometry";

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
float spow(float x, float e) { return x > 1e-6 ? pow(x, e) : 0.0; }
vec3 snorm(vec3 v) { float l = length(v); return l > 1e-5 ? v / l : vec3(0.0, 0.0, 1.0); }
`;

export const FULLSCREEN_VS = `${HEAD}
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

/* ───────────────────────── pre-FX video keying & de-warp ───────────────────────── */

export const KEY_FS = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uVideo, uPrev;
uniform float uGain, uBlack, uGate, uBgUp, uBgDown, uLumaKey, uDewarp, uReset;
uniform int uMirror;

vec2 sourceUv(vec2 uv) {
  vec2 c = uv - 0.5;
  c *= (1.0 - uDewarp * dot(c, c)) / max(0.2, 1.0 - uDewarp * 0.25);
  uv = c + 0.5;
  if (uMirror == 1) uv.x = 1.0 - uv.x;
  return clamp(uv, 0.0, 1.0);
}

float lumaAt(vec2 uv) {
  return dot(texture(uVideo, sourceUv(uv)).rgb, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec2 px = 0.5 / vec2(textureSize(uPrev, 0));
  float raw = 0.25 * (
    lumaAt(vUv + px * vec2(-1.0, -1.0)) +
    lumaAt(vUv + px * vec2( 1.0, -1.0)) +
    lumaAt(vUv + px * vec2(-1.0,  1.0)) +
    lumaAt(vUv + px * vec2( 1.0,  1.0))
  );
  float l = clamp((raw - uBlack) * uGain, 0.0, 1.0);
  vec4 p = texture(uPrev, vUv);
  float bg = l;
  float motion = 0.0;
  if (uReset < 0.5) {
    bg = mix(p.g, l, l < p.g ? uBgDown : uBgUp);
    motion = smoothstep(uGate, uGate * 2.6, abs(l - p.r));
  }
  float diff = smoothstep(uGate * 1.45, uGate * 4.5, abs(l - bg));
  float key = smoothstep(0.32, 0.72, l) * uLumaKey * 1.65;
  float fg = clamp(max(diff, key), 0.0, 1.0);
  o = vec4(l, bg, motion, fg);
}`;

export const BLUR_FS = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uStep;
void main() {
  vec4 s = texture(uTex, vUv) * 0.227027;
  s += (texture(uTex, vUv + uStep * 1.384615) + texture(uTex, vUv - uStep * 1.384615)) * 0.316216;
  s += (texture(uTex, vUv + uStep * 3.230769) + texture(uTex, vUv - uStep * 3.230769)) * 0.070270;
  o = s;
}`;

/**
 * Stateful 3D lattice simulation per column/row cell:
 * R = smoothed silhouette presence (static emerald form)
 * G = latched kinetic energy ("pagaisinājums" — warm golden-orange gesture imprint)
 * B = latched 3D birth relief depth
 * A = sculpted body luminance detail
 */
export const SIM_FS = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uPrev, uSoft, uWide;
uniform vec4 uCrop, uFrame;
uniform vec4 uHot[6];
uniform float uDt, uTrailTau;

void main() {
  vec2 src = uCrop.xy + vUv * uCrop.zw;
  vec4 a = texture(uSoft, src);
  vec4 w = texture(uWide, src);
  vec4 p = texelFetch(uPrev, ivec2(gl_FragCoord.xy), 0);

  float mask = smoothstep(0.30, 0.68, a.a);
  float motion = smoothstep(0.15, 0.52, a.b);
  float inflate = smoothstep(0.02, 0.78, w.a);
  float d = 0.68 * inflate + 0.32 * a.r + 0.08 * (1.0 - vUv.y);

  // Suppress club lamp fixtures so light sources illuminate code rather than becoming blobs
  vec2 world = uFrame.xy + vUv * uFrame.zw;
  float lampSuppress = 1.0;
  for (int k = 0; k < 6; k++) {
    if (uHot[k].w > 0.08) {
      lampSuppress *= smoothstep(0.72, 1.42, distance(world, uHot[k].xy));
    }
  }
  mask *= lampSuppress;
  motion *= lampSuppress;

  float presence = mix(p.r, mask, 1.0 - exp(-uDt * (mask > p.r ? 9.2 : 3.6)));

  // Silky exponential kinetic trail ("pagaisinājums") with soft peak & lingering fade-out
  float trail = p.g * exp(-uDt / max(0.24, uTrailTau));
  bool latch = motion > 0.18 && motion > trail + 0.08;
  if (latch) {
    trail = mix(trail, min(1.0, motion * 1.12), 1.0 - exp(-uDt * 10.5));
  } else if (motion > 0.34) {
    trail = max(trail, motion * 0.84);
  }
  trail *= lampSuppress;

  float depth = p.b;
  float lum = p.a;
  bool born = p.r < 0.09 && p.g < 0.09;
  if (born && (mask > 0.09 || latch)) {
    depth = mix(depth, d, 0.55);
    lum = a.r;
  } else if (mask > 0.28) {
    depth = mix(depth, d, 1.0 - exp(-uDt * 1.15));
    lum = mix(lum, a.r, 1.0 - exp(-uDt * 5.2));
  }
  depth *= lampSuppress;

  o = vec4(presence, trail < 0.004 ? 0.0 : trail, depth, lum);
}`;

/* ───────────────────────── shared 3D spatial scene, lighting, shadows & tone chemistry ───────────────────────── */

const SCENE = `
uniform sampler2D uState;
uniform sampler2D uRoomMap;
uniform sampler3D uGeoVol;
uniform vec4 uFrame;
uniform vec4 uCrop;
uniform vec3 uCam, uLight;
uniform vec3 uGeoCenter;
uniform float uGeoHalf, uGeoInteract;
uniform vec3 uGeoColor;
uniform vec3 uFlow;
uniform float uRelief, uRainT, uTailK, uLineDensity, uFloor, uShadow, uShadowSoft;
uniform float uFocalDist, uDofStrength, uKineticWarmth;
uniform float uRayGain, uGoldAmt, uEchoPhase, uEnergy;
uniform float uRoomDepth, uHorizonY, uSpatialPlacement;
uniform float uRoomMapOn, uRoomPlaneStr, uScanActive, uScanSweep, uTime;
uniform sampler2D uMantra;
uniform int uMantraCount;
uniform float uMantraShare;
uniform vec3 uBase, uHead, uTail, uKineticHot, uKineticCool, uRayColor;
uniform vec4 uHot[6];
uniform vec3 uHotColor[6];

float hash(int a, int b, int c) {
  uint n = uint(a) * 1597334673u ^ uint(b) * 3812015801u ^ uint(c) * 2798796415u;
  n = (n ^ (n >> 15u)) * 2246822519u;
  n = n ^ (n >> 13u);
  return float(n >> 8u) / 16777216.0;
}

/* Readable Top-to-Bottom Matrix Rain with Soft In-Out Incandescent Fade:
   Smooth ease-in ramp before the leading glyph blooms bright, followed by a long, silky,
   clearly perceptible fade-out tail so every Latvian poetic phrase is effortless to read! */
vec3 rain(int col, int row, int seed, float t) {
  float speed = mix(1.05, 2.85, hash(col, seed, 1));
  float period = floor(mix(36.0, 82.0, hash(col, seed, 2)));
  float p = t * speed + hash(col, seed, 3) * period * 7.0 - float(row);
  float d = mod(p, period);
  float cycle = floor((p + 1.0) / period);

  // Soft fade-in anticipation before the bright leading flare
  float fadeIn = smoothstep(period - 3.8, period, d);
  // Warm incandescent flare peak that blooms smoothly rather than snapping
  float dh = d - 0.35;
  float head = exp(-(dh * dh) * 0.42);
  // Long, silky, clearly perceptible exponential + plateau fade-out tail (16..28 readable chars)
  float tailLen = uTailK * mix(9.2, 20.5, hash(col, seed, 4));
  float expFade = exp(-d / max(2.4, tailLen));
  float smoothFade = spow(smoothstep(tailLen * 2.15, 0.0, d), 1.35);
  float tail = clamp(expFade * 0.72 + smoothFade * 0.42, 0.0, 1.0);
  // Gentle fade-out at the very end of the cycle so drops never clip abruptly
  tail *= smoothstep(period - 0.6, period - 5.0, d);
  return vec3(max(tail, fadeIn * 0.65), max(head, fadeIn * 0.45), cycle);
}

/* Smooth column line-density gate so adjusting line count fades streams in/out cleanly */
float lineGate(int col, int seed, float baseShare) {
  float h = hash(col, seed, 9);
  float cutoff = clamp(baseShare * uLineDensity, 0.05, 1.0);
  return smoothstep(cutoff + 0.06, cutoff - 0.06, h);
}

/* Multi-directional spatial Matrix flow (keeps downward reading direction crisp & primary) */
vec3 flowRain(int col, int row, int seed, float t) {
  vec3 rDown = rain(col, row, seed, t);
  vec2 acc = rDown.xy * max(0.78, uFlow.x);
  if (uFlow.y > 0.01) {
    vec3 rUp = rain(col, -row, seed + 31, t * 0.78);
    acc += rUp.xy * uFlow.y * 0.55;
  }
  if (uFlow.z > 0.01) {
    vec3 rSide = rain(row, col, seed + 61, t * 0.65);
    acc += rSide.xy * uFlow.z * 0.45;
  }
  return vec3(min(acc.x, 1.25), min(acc.y, 1.20), rDown.z);
}

/* 8-Band Expressive Old Print ("Vecā druka") + 64 Ancient Latvian Deity Emblems + 24 Elder Futhark Runes:
   Bands 0..5 (0..575):   UnifrakturMaguntia, UnifrakturCook, Pirata One, Grenze Gotisch, Texturina, MedievalSharp
   Band 6     (576..671): 64 Bold Ancient Latvian Deities (0..63) + 24 Elder Futhark Runes (64..87) + 8 Glow Deities
   Band 7     (672..767): 64 Filigree Ancient Latvian Deities (0..63) + 24 Double-Glow Runes (64..87) + 8 Mothers */
ivec3 glyphFor(int col, int row, int cycle, int seed, int randomCount) {
  float fb = hash(col, seed, 29);
  int band = fb < 0.24 ? 0 : (fb < 0.44 ? 1 : (fb < 0.60 ? 2 : (fb < 0.76 ? 3 : (fb < 0.90 ? 4 : 5))));
  int bandOff = band * 96;
  int sacredBase = 576; // Band 6..7 start (6 * 96, spans 192 slots)

  if (uMantraCount > 0 && hash(col, seed, 11) < uMantraShare) {
    int line = int(hash(col, cycle, seed + 5) * float(uMantraCount)) % uMantraCount;
    int len = int(texelFetch(uMantra, ivec2(0, line), 0).r * 255.0 + 0.5);
    int span = max(1, len + 5);
    int k = (row + int(hash(col, seed, 12) * 97.0)) % span;
    if (k < len) {
      int g = int(texelFetch(uMantra, ivec2(k + 1, line), 0).r * 255.0 + 0.5);
      return ivec3(g > 0 ? (bandOff + g) : 0, 0, 1);
    }
    if (k == len + 2) {
      int sIdx = int(hash(col, cycle, 71) * 192.0) % 192;
      return ivec3(sacredBase + sIdx, 0, 2);
    }
    return ivec3(0, 0, 0);
  }

  // Ambient columns weave 54% Ancient Latvian Deities (all 64!) + 22% Elder Futhark Runes + 24% Gothic Fraktur
  float pick = hash(col * 37 + row, cycle, seed + 17);
  if (pick < 0.54) {
    int d = int(hash(col * 131 + row, cycle, seed) * 64.0) % 64;
    int filigreeBand = hash(col, row, 53) < 0.45 ? 96 : 0;
    return ivec3(sacredBase + filigreeBand + d, 0, 2);
  } else if (pick < 0.76) {
    int r = int(hash(col * 131 + row, cycle, seed) * 24.0) % 24;
    int glowBand = hash(col, row, 59) < 0.45 ? 96 : 0;
    return ivec3(sacredBase + glowBand + 64 + r, 0, 2);
  }
  int g = 1 + int(hash(col * 131 + row, cycle, seed) * float(max(1, randomCount))) % max(1, randomCount);
  return ivec3(bandOff + g, 0, 0);
}

vec4 frameState(vec2 xy, float lod) {
  vec2 uv = (xy - uFrame.xy) / uFrame.zw;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
  return textureLod(uState, uv, lod);
}

/* Real 3D Sacred Geometry volumetric density sampling: falling Matrix particles glow
   whenever they pass through the 3D sacred geometry occupying the room! */
float geoField(vec3 p) {
  if (uGeoInteract <= 0.01) return 0.0;
  vec3 u = (p - uGeoCenter) / max(0.5, uGeoHalf) * 0.5 + 0.5;
  if (any(lessThan(u, vec3(0.0))) || any(greaterThan(u, vec3(1.0)))) return 0.0;
  vec3 edge = smoothstep(vec3(0.0), vec3(0.08), u) * smoothstep(vec3(1.0), vec3(0.92), u);
  return texture(uGeoVol, u).r * edge.x * edge.y * edge.z * uGeoInteract;
}

/* Subtle atmospheric room breath (no artificial sonar shockwave rings) */
float fxField(vec3 p) {
  float slow = 0.5 + 0.5 * sin(uTime * 0.34 + p.x * 0.16 - p.y * 0.12 + p.z * 0.14);
  return slow * (0.04 + 0.14 * uEnergy);
}

/* Physical 3D interaction between moving patterns (dancers, kinetic gestures, sacred geometry)
   and the falling readable text columns — grounded depth, zero abrupt Z-bulging:
   returns vec4(dispX, dispY, dispZ, kineticIgnite) */
vec4 patternInteract(vec3 p, float gField, float pulse) {
  vec4 stC = frameState(p.xy, 2.4);
  vec4 stL = frameState(p.xy + vec2(-0.95, 0.0), 2.6);
  vec4 stR = frameState(p.xy + vec2( 0.95, 0.0), 2.6);
  vec4 stD = frameState(p.xy + vec2(0.0, -0.95), 2.6);
  vec4 stU = frameState(p.xy + vec2(0.0,  0.95), 2.6);

  float gx = (stL.g + stL.r * 0.25) - (stR.g + stR.r * 0.25);
  float gy = (stD.g + stD.r * 0.25) - (stU.g + stU.r * 0.25);
  float kNear = clamp(stC.g * 1.05 + stC.r * 0.22, 0.0, 1.0);

  // Subtle lateral parting + calm depth breathing so room architecture stays grounded & solid
  float dx = gx * 0.36 + sin(uTime * 0.52 + p.y * 0.35 + p.z * 0.25) * gField * 0.08;
  float dy = gy * 0.12;
  float dz = kNear * 0.14 + gField * 0.10 + pulse * 0.05;
  return vec4(dx, dy, dz, kNear);
}

/* Smoothly blends key light with strongest active tracked club light fixtures */
vec3 activeLightPos() {
  vec3 acc = uLight * 0.64;
  float wSum = 0.64;
  for (int k = 0; k < 4; k++) {
    float w = uHot[k].w * 0.72;
    if (w > 0.04) {
      vec3 hp = vec3(uHot[k].x, max(uHot[k].y + 2.2, uFloor + 4.0), 4.8);
      acc += hp * w;
      wSum += w;
    }
  }
  return acc / max(wSum, 1e-4);
}

/* Physically-motivated soft-penumbra 3D shadow march with realistic chiaroscuro falloff */
float lightShadow(vec3 p) {
  vec3 Lpos = activeLightPos();
  float occ = 0.0;
  float denom = Lpos.z - p.z;
  if (abs(denom) < 0.05) return 0.0;

  for (int k = 0; k < 6; k++) {
    float fk = float(k) / 5.0;
    float zs = mix(-0.9, 1.1, fk) * max(0.35, uSpatialPlacement * 0.65 + 0.35) + uRelief * 0.20;
    float t = (zs - p.z) / denom;
    if (t <= 0.01 || t >= 0.98) continue;
    vec3 q = p + (Lpos - p) * t;
    float travelDist = length(q - p);
    float penumbraLod = clamp(0.75 + travelDist * 0.38 * uShadowSoft, 0.6, 4.2);
    vec4 s = frameState(q.xy, penumbraLod);
    float bodyPresence = smoothstep(0.12, 0.60, s.r) * smoothstep(0.03, 0.20, s.b);
    float fade = exp(-travelDist * 0.068);
    occ = max(occ, bodyPresence * fade);
  }
  return clamp(occ * uShadow * 0.90, 0.0, 0.92);
}

/* Physically-attenuated inverse-square practical lamp spill (restrained, cinematic, never neon) */
vec3 hotLight(vec3 p) {
  vec3 acc = vec3(0.0);
  for (int k = 0; k < 6; k++) {
    float lvl = uHot[k].w;
    if (lvl <= 0.02) continue;
    vec3 lp = vec3(uHot[k].x, uHot[k].y, 1.4);
    float d2 = dot(p - lp, p - lp);
    float atten = 1.0 / (1.0 + d2 * 0.14);
    vec3 warmPractical = mix(vec3(1.0, 0.89, 0.72), mix(uKineticHot, uHotColor[k], 0.38), 0.58);
    acc += warmPractical * lvl * atten * 0.28;
  }
  return acc;
}

/* Cinematic volumetric beam scattering on 3D code — wide soft penumbra & natural atmospheric falloff */
vec3 goldenLightRays(vec3 p) {
  vec3 acc = vec3(0.0);
  if (uRayGain <= 0.005) return acc;

  // Primary motivated high-side cinema key shaft (Deakins-style soft angled pool)
  vec3 keyStart = vec3(uLight.x * 0.62, uFloor + 12.2, 2.8);
  vec3 keyDir = normalize(vec3(-uLight.x * 0.15, -1.0, -0.34));
  vec3 rel = p - keyStart;
  float proj = dot(rel, keyDir);
  if (proj > 0.0 && proj < 22.0) {
    vec3 closest = keyStart + keyDir * proj;
    float rad = length(p - closest);
    float coneW = 2.4 + proj * 0.34;
    float beam = exp(-(rad * rad) / (coneW * coneW)) * smoothstep(0.0, 3.0, proj) * (1.0 / (1.0 + proj * proj * 0.0085));
    float haze = 0.86 + 0.14 * sin(p.y * 0.55 - uTime * 0.24 + p.x * 0.32);
    vec3 naturalShaft = mix(uRayColor, vec3(1.0, 0.93, 0.80), 0.32);
    acc += naturalShaft * beam * haze * 0.30;
  }

  // Motivated practical club fixtures casting soft localized atmospheric pools
  for (int k = 0; k < 6; k++) {
    float lvl = uHot[k].w;
    if (lvl <= 0.03) continue;
    vec3 src = vec3(uHot[k].x, uHot[k].y, 1.0);
    vec3 dir = normalize(vec3(-uHot[k].x * 0.08, -1.0, -0.22));
    vec3 rp = p - src;
    float d = dot(rp, dir);
    if (d > 0.0 && d < 16.0) {
      vec3 cl = src + dir * d;
      float r = length(p - cl);
      float w = 1.15 + d * 0.30;
      float cone = exp(-(r * r) / (w * w)) * smoothstep(0.0, 1.6, d) * (1.0 / (1.0 + d * d * 0.022));
      vec3 tint = mix(vec3(1.0, 0.92, 0.78), mix(uKineticHot, uHotColor[k], 0.35), 0.52);
      acc += tint * cone * lvl * 0.38;
    }
  }

  return acc * uRayGain;
}

/* Cinematic GGX-like tight specular + soft grazing Fresnel rim (warm tungsten/ivory, zero plastic burn) */
vec3 goldLight(vec3 p, vec3 n, float baseBright) {
  if (uGoldAmt <= 0.01) return vec3(0.0);
  vec3 V = snorm(uCam - p);
  vec3 L = snorm(activeLightPos() - p);
  vec3 H = snorm(L + V);
  float ndh = clamp(dot(n, H), 0.0, 1.0);
  float spec = spow(ndh, 24.0) * 0.55 + spow(ndh, 6.0) * 0.14;
  float ndv = clamp(dot(n, V), 0.0, 1.0);
  float fresnel = spow(1.0 - ndv, 3.2) * max(dot(n, L) * 0.5 + 0.5, 0.0);

  for (int k = 0; k < 4; k++) {
    if (uHot[k].w <= 0.04) continue;
    vec3 lp = vec3(uHot[k].x, uHot[k].y, 1.4);
    vec3 lh = snorm(lp - p);
    float distAtt = 1.0 / (1.0 + dot(lp - p, lp - p) * 0.06);
    spec += spow(clamp(dot(n, snorm(lh + V)), 0.0, 1.0), 18.0) * uHot[k].w * distAtt * 0.45;
  }
  float highlightRoll = smoothstep(0.58, 1.25, baseBright) * 0.22;
  vec3 filmicWarm = mix(uKineticHot, vec3(1.0, 0.94, 0.80), 0.58);
  return filmicWarm * (spec * 0.52 + fresnel * 0.24 + highlightRoll) * uGoldAmt;
}

float viewOcclusion(vec3 p) {
  float zs = uRelief * 0.35;
  if (p.z >= zs) return 0.0;
  float t = (zs - uCam.z) / (p.z - uCam.z);
  vec3 q = uCam + (p - uCam) * t;
  vec4 s = frameState(q.xy, 0.65);
  return smoothstep(0.14, 0.62, s.r) * smoothstep(0.03, 0.18, s.b);
}

vec3 emeraldCodeColor(vec3 body, float tail, float head) {
  vec3 c = mix(uTail, body, smoothstep(0.04, 0.80, tail));
  return mix(c, uHead, head * 0.82);
}

vec3 kineticNixieColor(float energy, float head) {
  vec3 amber = mix(uKineticCool, uKineticHot, smoothstep(0.10, 0.86, energy));
  return mix(amber, vec3(1.0, 0.91, 0.56), head * 0.52 * energy);
}

float computeCoc(vec3 worldPos) {
  float d = length(uCam - worldPos);
  float delta = abs(d - uFocalDist);
  float coc = smoothstep(1.35, 9.5, delta) * uDofStrength;
  if (d < uFocalDist - 1.5) coc *= 1.35;
  return clamp(coc, 0.0, 1.0);
}
`;

const GLYPH_VS = `
uniform mat4 uVP;
uniform vec2 uAtlas;
uniform int uRandomCount;
out vec2 vUv;
out vec2 vQ;
flat out vec3 vColor;
flat out float vCoc;

void cull() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vUv = vec2(0.0);
  vQ = vec2(0.0);
  vColor = vec3(0.0);
  vCoc = 0.0;
}

vec2 atlasUv(int g, vec2 c, int mirrored) {
  float u = mirrored == 1 ? 1.0 - c.x : c.x;
  int cols = int(uAtlas.x);
  return (vec2(float(g % cols), float(g / cols)) + vec2(u, 1.0 - c.y)) / uAtlas;
}

vec2 corner() { return vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)); }
`;

export const GLYPH_FS = `${HEAD}
in vec2 vUv;
in vec2 vQ;
flat in vec3 vColor;
flat in float vCoc;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oCoc;
uniform sampler2D uAtlasTex;
uniform float uCrtMicro;

void main() {
  // Subtle mipmap clarity bias + soft radial bokeh cushion when out of focus
  float lodBias = -0.58 + vCoc * 1.25;
  float a = texture(uAtlasTex, vUv, lodBias).r;
  float soft = mix(1.0, smoothstep(1.38, 0.22, length(vQ)), vCoc * 0.48);
  a *= soft;
  if (a < 0.015) discard;

  // Authentic vintage CRT phosphor micro-cell texture inside every crisp letter & deity emblem
  // (melts organically into smooth optical bokeh as the glyph goes out of focus!)
  float focusSharp = clamp(1.0 - vCoc * 1.35, 0.0, 1.0);
  float cellY = 0.5 + 0.5 * sin(vQ.y * 25.1327); // 8 fine phosphor scanlines per glyph
  float cellX = 0.5 + 0.5 * sin(vQ.x * 18.8495); // subtle vertical phosphor dot pitch
  float microDot = mix(1.0, (0.76 + 0.24 * cellY) * (0.86 + 0.14 * cellX), clamp(uCrtMicro * 0.65, 0.0, 1.0) * focusSharp);

  vec3 rgb = vColor * a * microDot;
  if (any(isnan(rgb)) || any(isinf(rgb))) discard;
  float w = max(rgb.r, max(rgb.g, rgb.b));
  oColor = vec4(rgb, 1.0);
  oCoc = vec2(vCoc * w, w);
}`;

/* ── 3D sculpted dancer volume with foot-to-floor room-map spatial depth, golden specular & kinetic trails ── */
export const FIGURE_VS = `${HEAD}
${SCENE}
${GLYPH_VS}
uniform ivec2 uDim;
uniform int uLayer; // 0 front shell, 1 inner core, 2 back rim shell
uniform float uMirrorPass, uReflect;

vec4 cell(int i, int j) {
  return texelFetch(uState, ivec2(clamp(i, 0, uDim.x - 1), clamp(j, 0, uDim.y - 1)), 0);
}

/* Finds a stable 5-column neighborhood foot-contact coordinate of the dancer
   so raised arms/hands never snap backward in Z and room depth remains calm & grounded! */
float estimateFootWorldZ(int i, int j, float presence) {
  if (uSpatialPlacement <= 0.01) return 0.0;
  int footJ = j;
  int strideY = max(1, uDim.y / 14);
  for (int k = 1; k <= 14; k++) {
    int probeJ = j - k * strideY;
    if (probeJ < 0) break;
    // Sample wide 5-column horizontal span so outstretched arms still anchor to the body's feet
    float p = max(
      cell(i, probeJ).r,
      max(
        max(cell(i - 4, probeJ).r, cell(i + 4, probeJ).r),
        max(cell(i - 8, probeJ).r, cell(i + 8, probeJ).r)
      )
    );
    if (p > 0.14) footJ = probeJ;
    else if (probeJ < j - uDim.y / 2) break;
  }
  for (int k = 1; k <= 4; k++) {
    int probeJ = max(0, footJ - k);
    float p = max(cell(i, probeJ).r, max(cell(i - 4, probeJ).r, cell(i + 4, probeJ).r));
    if (p > 0.12) footJ = probeJ;
  }

  vec2 uvCell = vec2((float(i) + 0.5) / float(uDim.x), (float(footJ) + 0.5) / float(uDim.y));
  vec2 srcUv = uCrop.xy + uvCell * uCrop.zw;
  float roomDepthNorm;
  if (uRoomMapOn > 0.5) {
    roomDepthNorm = texture(uRoomMap, clamp(srcUv, 0.0, 1.0)).r;
  } else {
    float vTop = 1.0 - srcUv.y;
    float t = clamp((vTop - uHorizonY) / max(0.14, 1.0 - uHorizonY), 0.0, 1.0);
    roomDepthNorm = 1.0 - spow(t, 0.72);
  }
  float nearZ = 1.35;
  float farZ = -uRoomDepth * 0.24;
  float worldZ = mix(nearZ, farZ, clamp(roomDepthNorm, 0.0, 1.0));
  return worldZ * clamp(uSpatialPlacement, 0.0, 1.2) * (0.75 + 0.25 * clamp(presence, 0.0, 1.0));
}

void main() {
  int step_ = uLayer == 1 ? 2 : 1;
  int cols = uDim.x / step_;
  int i = (gl_InstanceID % cols) * step_;
  int j = (gl_InstanceID / cols) * step_;
  vec4 s = cell(i, j);
  float presence = s.r;
  float trail = s.g;
  if (max(presence, uLayer == 0 ? trail : 0.0) < 0.032) { cull(); return; }

  vec4 l = cell(i - 2, j), r = cell(i + 2, j), dn = cell(i, j - 2), up = cell(i, j + 2);
  float edge = clamp((presence - min(min(l.r, r.r), min(dn.r, up.r))) * 1.28, 0.0, 1.0);
  float fine = clamp(
    presence - min(min(cell(i - 1, j).r, cell(i + 1, j).r), min(cell(i, j - 1).r, cell(i, j + 1).r)),
    0.0,
    1.0
  );

  vec2 cellSize = uFrame.zw / vec2(uDim);
  float zl = l.r > 0.28 ? l.b : s.b * 0.35;
  float zr = r.r > 0.28 ? r.b : s.b * 0.35;
  float zd = dn.r > 0.28 ? dn.b : s.b * 0.35;
  float zu = up.r > 0.28 ? up.b : s.b * 0.35;
  vec3 n = normalize(vec3(
    (zl - zr) * uRelief / max(0.001, cellSize.x * 4.0),
    (zd - zu) * uRelief / max(0.001, cellSize.y * 4.0),
    0.85
  ));

  float jitterX = (hash(i, j, 91) - 0.5) * cellSize.x * 0.16;
  float jitterZ = (hash(i, j, 92) - 0.5) * 0.14;

  float spatialZ = estimateFootWorldZ(i, j, max(presence, trail));
  // Perspective matrix already scales size by Z — keep any extra correction minimal & stable
  float depthScale = clamp(1.0 + spatialZ * 0.012, 0.92, 1.06);

  vec2 xy = uFrame.xy + (vec2(i, j) + 0.5) * cellSize + vec2(jitterX, 0.0);
  float z = spatialZ + s.b * uRelief + jitterZ;
  vec2 size = cellSize * vec2(1.12, 1.18) * depthScale;
  if (uLayer == 1) {
    xy += cellSize * 0.5;
    z = spatialZ + s.b * uRelief * 0.42 + jitterZ;
    size *= 1.55;
  } else if (uLayer == 2) {
    xy += cellSize * vec2(0.45, 0.0);
    z = spatialZ - s.b * uRelief * 0.55 + jitterZ;
  }
  vec3 pos = vec3(xy, z);

  int row = uDim.y - 1 - j;
  int seed = 20 + uLayer;
  vec3 rn = flowRain(i, row, seed, uRainT * (uLayer == 1 ? 0.6 : 1.0));

  vec3 Lpos = activeLightPos();
  vec3 L = snorm(Lpos - pos);
  float lambert = max(dot(n, L), 0.0);
  vec3 rayLight = goldenLightRays(pos);
  vec3 lampSpill = hotLight(pos);
  float gField = geoField(pos);
  float pulse = fxField(pos);

  float sculpt = 0.16 + 0.84 * lambert * lambert + 0.36 * s.a;
  float lxyLen = length(L.xy);
  vec2 lxyDir = lxyLen > 1e-4 ? L.xy / lxyLen : vec2(0.0, 1.0);
  float rim = edge * (0.48 + 0.68 * max(dot(n.xy, lxyDir), 0.0)) + fine * 0.88;
  float solid = smoothstep(0.24, 0.78, presence);
  float body = solid * (0.25 + 0.52 * sculpt + rim);
  float wave = 0.60 + 0.60 * rn.x + 0.78 * rn.y;

  float kHeat = clamp(trail * uKineticWarmth, 0.0, 1.4);
  float ghost = spow(trail, 1.18) * (1.0 - solid) * (0.16 + 0.86 * rn.x + 0.62 * rn.y) * uKineticWarmth;

  float b;
  vec3 col;
  if (uLayer == 0) {
    float bodyLum = body * wave * 1.08;
    float ghostLum = ghost * 0.52;
    b = bodyLum + ghostLum;
    float bodyShare = bodyLum / (b + 1e-4);

    vec3 emeraldCol = emeraldCodeColor(
      mix(uBase, uHead, 0.12 + 0.24 * lambert * s.a),
      0.56 + rn.x * 0.44 + s.a * 0.28,
      rn.y * 0.92
    );
    emeraldCol = mix(emeraldCol, uHead, clamp(edge * presence * lambert * 0.48 + fine * 0.52, 0.0, 0.66));

    // Cinematic color-tone interaction: Blinn-Phong gold specular + ray shafts + lamp spill + 3D sacred geo field
    vec3 goldGlow = goldLight(pos, n, (s.a + lambert * 0.6 + rn.y * 0.4) * solid);
    vec3 litEmerald = emeraldCol + goldGlow * 0.75 + rayLight * (0.55 + 0.55 * lambert) + lampSpill * 0.55;
    litEmerald = mix(litEmerald, uGeoColor * 1.45, clamp(gField * 0.55, 0.0, 0.55));

    vec3 nixieCol = kineticNixieColor(clamp(kHeat, 0.0, 1.0), rn.y);
    float gestureFocus = clamp(edge * 0.68 + fine * 0.52 + 0.40, 0.0, 1.0);
    float bodyIgnite = smoothstep(0.28, 0.88, kHeat * gestureFocus);
    vec3 activeBodyCol = mix(litEmerald, nixieCol, bodyIgnite * 0.88);

    col = mix(nixieCol, activeBodyCol, bodyShare);
    b *= (1.0 + bodyIgnite * 0.24 + pulse * 0.25 + gField * 0.28);
  } else if (uLayer == 1) {
    b = smoothstep(0.84, 1.0, presence) * step(edge, 0.08) * (0.04 + 0.22 * rn.x + 0.24 * rn.y);
    vec3 coreCol = emeraldCodeColor(uTail * 2.2, rn.x, rn.y * 0.45);
    col = mix(coreCol, uKineticCool, smoothstep(0.42, 0.95, kHeat) * 0.42);
  } else {
    b = solid * (0.03 + 0.36 * edge) * (0.35 + 0.80 * rn.x);
    vec3 backCol = mix(uTail * 1.9, uBase, edge * 0.55);
    col = mix(backCol, uKineticCool * 1.08, smoothstep(0.40, 0.92, kHeat) * 0.52);
  }

  float coc = computeCoc(pos);
  if (uMirrorPass > 0.5) {
    pos.y = 2.0 * uFloor - pos.y;
    pos.x += (hash(j, 7, 3) - 0.5) * cellSize.x * 2.1;
    b *= uReflect * 0.58 * exp(-(uFloor - pos.y) * 0.48);
    coc = clamp(coc + smoothstep(0.0, 3.6, uFloor - pos.y) * 0.55 * uDofStrength, 0.0, 1.0);
  }
  if (b < 0.006) { cull(); return; }

  vec2 c = corner();
  vQ = c * 2.0 - 1.0;
  pos.xy += (c - 0.5) * size;
  ivec3 g = glyphFor(i, row, int(rn.z), seed, uRandomCount);
  if (g.z == 1) col = mix(col, vec3(0.92, 0.96, 0.80), 0.24);
  else if (g.z == 2) col = mix(col, uKineticHot, 0.28);
  vUv = atlasUv(g.x, c, g.y);
  vColor = col * b * 1.42;
  vCoc = coc;
  gl_Position = uVP * vec4(pos, 1.0);
}`;

/* ── Hanging 3D Air Matrix Rain Strings suspended freely inside the 3D room volume ── */
export const AIR_VS = `${HEAD}
${SCENE}
${GLYPH_VS}
uniform vec3 uCamR, uCamU;
uniform int uStrands, uPerStrand;
uniform float uAirAmt;

void main() {
  if (uAirAmt <= 0.01) { cull(); return; }
  int s = gl_InstanceID / uPerStrand;
  int r = gl_InstanceID % uPerStrand;

  float hx = mix(-13.5, 13.5, hash(s, 1, 77));
  float hz = mix(-uRoomDepth * 0.62, 5.2, hash(s, 2, 77));
  // Keep a clear corridor right in front of the center dancer lens
  if (hz > 1.8 && abs(hx) < 2.8) hx += (hx < 0.0 ? -3.0 : 3.0);

  float topY = uFloor + 10.6;
  float y = mix(topY, uFloor + 0.15, (float(r) + 0.5) / float(uPerStrand));
  float driftX = sin(uTime * 0.20 + float(s) * 1.7 + y * 0.16) * 0.14;
  vec3 pos = vec3(hx + driftX, y, hz);

  vec3 rn = flowRain(s, r, 140, uRainT * 0.90);
  float occ = viewOcclusion(pos);
  float sh = lightShadow(pos);
  float gField = geoField(pos);
  float pulse = fxField(pos);
  vec4 pi = patternInteract(pos, gField, pulse);
  pos += pi.xyz;

  vec3 ray = goldenLightRays(pos);
  vec3 spill = hotLight(pos);

  float airGate = lineGate(s, 140, 0.78);
  if (airGate <= 0.01) { cull(); return; }

  float depthDist = max(1.0, length(uCam - pos));
  // Richer 3D cinema aerial depth separation
  float depthFade = exp(-max(0.0, depthDist - 11.5) * 0.052) * smoothstep(2.2, 5.0, depthDist);
  float shadowLift = mix(1.0, 0.36, sh);

  float b = (rn.x * 0.44 + rn.y * 0.86) * uAirAmt * airGate * depthFade * shadowLift * (1.0 - 0.94 * occ);
  b *= (1.0 + gField * 0.95 + pulse * 0.45 + pi.w * 0.55);
  if (b < 0.008) { cull(); return; }

  vec3 col = emeraldCodeColor(uBase * 0.98, rn.x, rn.y * 0.92);
  col = mix(col, uGeoColor * 1.4, clamp(gField * 0.65, 0.0, 0.62));
  col = mix(col, kineticNixieColor(pi.w, rn.y), clamp(pi.w * 0.62 * uKineticWarmth, 0.0, 0.68));
  float litMask = 1.0 - sh * 0.82;
  col += (ray * (0.55 + 0.65 * rn.y) + spill * 0.48 + goldLight(pos, snorm(uCam - pos), rn.y * 0.85) * 0.55) * litMask;

  // Uniform physical glyph proportions (0.236m x 0.295m -> exact 64:80 = 0.80 aspect!)
  vec2 size = vec2(0.236, 0.295);
  vec2 c = corner();
  vQ = c * 2.0 - 1.0;
  pos += uCamR * (c.x - 0.5) * size.x + uCamU * (c.y - 0.5) * size.y;

  ivec3 g = glyphFor(s, r, int(rn.z), 140, uRandomCount);
  if (g.z == 1) {
    col = mix(col, mix(uHead, uKineticHot, 0.26), 0.34);
    b *= 1.18;
  } else if (g.z == 2) {
    col = mix(col, uKineticHot, 0.38);
    b *= 1.20;
  }

  vUv = atlasUv(g.x, c, g.y);
  vColor = col * b * 1.28;
  vCoc = computeCoc(pos);
  gl_Position = uVP * vec4(pos, 1.0);
}`;

/* ── Organized 3D Matrix Code Rain Micro-Streams (strictly upright, downward-falling, zero rotation!) ── */
export const PARTICLES_VS = `${HEAD}
${SCENE}
${GLYPH_VS}
uniform sampler2D uScanPos;
uniform sampler2D uScanMeta;
uniform float uHasWorldScan;
uniform vec3 uCamR, uCamU;
uniform int uCount;
uniform float uParticleAmt;

void main() {
  if (uParticleAmt <= 0.01) { cull(); return; }
  int id = gl_InstanceID;
  // Organize particles into 45 upright Matrix rain streams × 8 discrete glyphs per stream (360 total)
  int trailLen = 8;
  int streamId = id / trailLen;
  int slot = id % trailLen; // 0 = bright falling head, 1..7 = fading Matrix tail directly above it

  float h1 = hash(streamId, 11, 307);
  float h2 = hash(streamId, 23, 307);
  float h3 = hash(streamId, 37, 307);
  float h4 = hash(streamId, 53, 307);
  float h5 = hash(streamId, 71, 307);

  // Discrete downward Matrix rain cadence (strictly vertical gravity, synced to uRainT!)
  float fallSpeed = mix(0.85, 1.95, h4);
  float stepY = 0.31;
  float totalSteps = 38.0;
  float headStep = mod(uRainT * fallSpeed + h2 * totalSteps * 5.0, totalSteps);
  float cycle = floor((uRainT * fallSpeed + h2 * totalSteps * 5.0) / totalSteps);
  float discreteRow = floor(headStep) - float(slot);
  if (discreteRow < 0.0 || discreteRow > totalSteps - 2.0) { cull(); return; }

  float topY = uFloor + 10.8;
  float y = topY - discreteRow * stepY;
  if (y < uFloor + 0.15) { cull(); return; }

  // Anchor stream (x, z) cleanly to architectural room columns — or to real scanned 3D wall edges!
  float x = mix(-12.5, 12.5, h1);
  float z = mix(-uRoomDepth * 0.56, 5.4, h3);
  if (z > 1.8 && abs(x) < 2.6) x += (x < 0.0 ? -2.8 : 2.8);

  if (uHasWorldScan > 0.5 && (streamId & 1) == 0) {
    // Half of the micro-streams lock onto real scanned 3D room columns & edges!
    ivec2 scanSz = textureSize(uScanPos, 0);
    int sc = int(h1 * float(scanSz.x)) % scanSz.x;
    int sr = clamp(int(((y - uFloor) / 9.2) * float(scanSz.y)), 0, scanSz.y - 1);
    vec4 sp = texelFetch(uScanPos, ivec2(sc, sr), 0);
    if (sp.w > 0.18) {
      x = sp.x;
      z = sp.z;
    }
  }

  vec3 pos = vec3(x, y, z);

  float gField = geoField(pos);
  float pulse = fxField(pos);
  vec4 pi = patternInteract(pos, gField, pulse);
  pos.x += pi.x * 0.45; // subtle lateral parting only — preserves strict Matrix vertical architecture

  float occ = viewOcclusion(pos);
  float sh = lightShadow(pos);
  vec3 ray = goldenLightRays(pos);
  vec3 spill = hotLight(pos);

  // Authentic Matrix stream envelope: bright leading head (slot 0) + silky fading tail (slot 1..7)
  float isHead = slot == 0 ? 1.0 : 0.0;
  float tailFade = exp(-float(slot) * 0.42) * smoothstep(0.0, 2.5, discreteRow) * smoothstep(totalSteps - 1.0, totalSteps - 6.0, discreteRow);
  float depthFade = exp(-max(0.0, length(uCam - pos) - 10.5) * 0.048);

  float b = (tailFade * 0.62 + isHead * 0.58 + pi.w * 0.45 + gField * 0.55) * uParticleAmt * depthFade;
  b *= (1.0 - 0.88 * occ) * mix(1.0, 0.28, sh);
  if (b < 0.008) { cull(); return; }

  float litMask = 1.0 - sh * 0.84;
  vec3 col = emeraldCodeColor(uBase * 0.96, tailFade, isHead * 0.90);
  col = mix(col, uGeoColor * 1.4, clamp(gField * 0.60, 0.0, 0.60));
  col = mix(col, kineticNixieColor(clamp(pi.w * 1.15, 0.0, 1.0), isHead), clamp(pi.w * 0.72 * uKineticWarmth, 0.0, 0.78));
  col += (ray * (0.65 + 0.55 * isHead) + spill * 0.48) * litMask;

  // Strictly upright Matrix proportions (ZERO rotation, exact 0.80 glyph aspect matching all code rain!)
  vec2 size = vec2(0.236, 0.295);
  vec2 c = corner();
  vQ = c * 2.0 - 1.0;
  // Horizontal billboarding toward camera around vertical Y axis so glyphs always stay strictly upright!
  vec3 horizR = snorm(vec3(uCamR.x, 0.0, uCamR.z));
  pos += horizR * (c.x - 0.5) * size.x + vec3(0.0, 1.0, 0.0) * (c.y - 0.5) * size.y;

  // Cycle glyphs per discrete Matrix row (Ancient Latvian Deity emblems + Elder Futhark Runes + Old Print)
  int rowSeed = int(discreteRow);
  int glyphIdx;
  if (h5 < 0.55) {
    int dId = int(hash(streamId * 31 + rowSeed, int(cycle), 57) * 64.0) % 64;
    int bandOff = (streamId & 1) == 0 ? 576 : 672;
    glyphIdx = bandOff + dId;
  } else if (h5 < 0.80) {
    int rId = int(hash(streamId * 31 + rowSeed, int(cycle), 63) * 24.0) % 24;
    int bandOff = (streamId & 1) == 0 ? 576 : 672;
    glyphIdx = bandOff + 64 + rId;
  } else {
    ivec3 mg = glyphFor(streamId, rowSeed, int(cycle), 190, uRandomCount);
    glyphIdx = mg.x;
  }

  vUv = atlasUv(glyphIdx, c, 0);
  vColor = col * b * 1.24;
  vCoc = computeCoc(pos);
  gl_Position = uVP * vec4(pos, 1.0);
}`;

/* ── 100% code 3D environment: 6 architectural branches + real 3D scanned room Matrix code shell ── */
export const LATTICE_VS = `${HEAD}
${SCENE}
${GLYPH_VS}
uniform sampler2D uScanPos;
uniform sampler2D uScanMeta;
uniform float uHasWorldScan;
uniform ivec2 uDim;
uniform int uKind; // 0 cathedral/branch wall, 1 mid veil, 2 floor, 3 near macro bokeh, 4 scanned 3D room Matrix shell
uniform float uAmount, uFold, uFoldFreq, uReflect;
uniform float uW[6]; // 6-way profile architectural branch morph weights

vec3 scannedRoomPos(vec2 uv) {
  vec4 rm = texture(uRoomMap, clamp(uv, 0.0, 1.0));
  float rDepth = rm.r;
  float planeClass = rm.g;
  float seam = rm.b;
  float worldZ = mix(2.6, -uRoomDepth * 0.58, rDepth);
  float spread = mix(1.04, 1.66, rDepth);
  float x = (uv.x - 0.5) * uFrame.z * spread;
  float y = uFloor + uv.y * uFrame.w * mix(1.0, 1.30, rDepth);
  if (planeClass < 0.30) y = uFloor + 0.05;
  else if (planeClass > 0.72) y = max(y, uFloor + uFrame.w * 0.96);
  return vec3(x, y, worldZ + seam * 0.22);
}

/* Computes 3D curtain position smoothly morphed across 6 distinct architectural topologies */
vec3 branchWallPos(vec2 f, float zJitter, float depthLayer) {
  float y = mix(depthLayer > 0.5 ? 11.4 : 9.8, uFloor, f.y);
  float xFlat = mix(depthLayer > 0.5 ? -16.5 : -13.5, depthLayer > 0.5 ? 16.5 : 13.5, f.x);
  float zBase = depthLayer > 0.5 ? -4.8 : -2.5;

  vec3 p0 = vec3(xFlat, y, zBase + uFold * sin(xFlat * uFoldFreq) * 0.75);

  float angArc = (f.x - 0.5) * 2.35;
  float rArc = depthLayer > 0.5 ? 12.2 : 9.4;
  vec3 p1 = vec3(sin(angArc) * rArc, y, 6.2 - cos(angArc) * rArc);

  float angCyl = (f.x - 0.5) * 3.8;
  float rCyl = depthLayer > 0.5 ? 10.6 : 8.2;
  vec3 p2 = vec3(sin(angCyl) * rCyl, y, 2.2 - cos(angCyl) * rCyl);

  float angDome = (f.x - 0.5) * 2.7;
  float archT = 1.0 - f.y;
  float domeR = (depthLayer > 0.5 ? 13.5 : 10.4) * (1.0 - archT * archT * 0.34);
  vec3 p3 = vec3(sin(angDome) * domeR, y - archT * archT * 1.2, 5.4 - cos(angDome) * domeR + archT * 2.6);

  float side = f.x < 0.5 ? -1.0 : 1.0;
  float corrT = abs(f.x - 0.5) * 2.0;
  vec3 p4 = vec3(side * mix(2.2, 13.8, corrT), y, mix(zBase - 2.6, 2.4, corrT));

  float hAng = f.x * 6.2831853 * 1.5 + f.y * 2.4 + (depthLayer > 0.5 ? 0.0 : 3.14159);
  float hRad = depthLayer > 0.5 ? 9.8 : 7.4;
  vec3 p5 = vec3(sin(hAng) * hRad, y, -1.8 - cos(hAng) * hRad * 0.65);

  vec3 pos = p0 * uW[0] + p1 * uW[1] + p2 * uW[2] + p3 * uW[3] + p4 * uW[4] + p5 * uW[5];
  pos.z += zJitter;
  return pos;
}

void main() {
  int i = gl_InstanceID % uDim.x;
  int j = gl_InstanceID / uDim.x;
  vec2 f = (vec2(i, j) + 0.5) / vec2(uDim);
  int seed = 40 + uKind;
  vec3 pos;
  vec2 size;
  vec3 ax = vec3(1, 0, 0), ay = vec3(0, 1, 0);
  float colHash = hash(i, seed, 9);
  float zJitter = (hash(i, seed, 19) - 0.5) * 1.1;

  /* ── Kind 4: Real 3D Scanned Room Geometry Painted by Living Falling Matrix Code! ── */
  if (uKind == 4) {
    if (uRoomMapOn < 0.5 && uScanActive < 0.5) { cull(); return; }

    float planeClass;
    float seam;
    float conf;
    vec3 surfN;
    int rainRow = j;
    float borderFade = 1.0;

    if (uHasWorldScan > 0.5) {
      // Use the REAL 360° world-space scanned 3D vertices & detected edges directly!
      ivec2 sz = textureSize(uScanPos, 0);
      int ci = clamp(i, 0, sz.x - 1);
      int rj = clamp(j, 0, sz.y - 1);
      vec4 sp = texelFetch(uScanPos, ivec2(ci, rj), 0);
      conf = sp.w;
      if (conf < 0.14) { cull(); return; }

      vec4 sm = texelFetch(uScanMeta, ivec2(ci, rj), 0);
      seam = sm.r;        // detected architectural edges, corners, doorframes, furniture contours!
      planeClass = sm.g;  // 0..0.30 floor, 0.35..0.65 walls/objects, 0.72..1.0 ceiling
      pos = sp.xyz;

      vec4 spR = texelFetch(uScanPos, ivec2((ci + 1) % sz.x, rj), 0);
      vec4 spU = texelFetch(uScanPos, ivec2(ci, min(sz.y - 1, rj + 1)), 0);
      vec3 px = spR.xyz - pos;
      vec3 py = spU.xyz - pos;
      surfN = snorm(cross(px, py));

      // Align Matrix glyph cleanly along the scanned surface while staying upright on walls!
      size = vec2(0.245, 0.306);
      if (planeClass < 0.30) {
        ax = length(px) > 0.01 && length(px) < 1.8 ? snorm(vec3(px.x, 0.0, px.z)) : vec3(1.0, 0.0, 0.0);
        ay = vec3(0.0, 0.0, -1.0);
      } else if (planeClass > 0.72) {
        ax = length(px) > 0.01 && length(px) < 1.8 ? snorm(vec3(px.x, 0.0, px.z)) : vec3(1.0, 0.0, 0.0);
        ay = vec3(0.0, 0.0, 1.0);
      } else {
        ax = length(px) > 0.01 && length(px) < 1.8 ? snorm(vec3(px.x, 0.0, px.z)) : vec3(1.0, 0.0, 0.0);
        ay = vec3(0.0, 1.0, 0.0);
      }
      // j=0 is floor, j=sz.y-1 is ceiling -> invert row so Matrix rain falls TOP-TO-BOTTOM on real scanned walls!
      rainRow = sz.y - 1 - rj;
    } else {
      vec2 uv = vec2(f.x, 1.0 - f.y);
      vec4 rm = texture(uRoomMap, uv);
      planeClass = rm.g;
      seam = rm.b;
      conf = rm.a;
      if (conf < 0.10 && uScanActive < 0.5) { cull(); return; }

      pos = scannedRoomPos(uv);
      vec2 duv = 1.0 / vec2(uDim);
      vec3 px = scannedRoomPos(uv + vec2(duv.x, 0.0)) - pos;
      vec3 py = scannedRoomPos(uv + vec2(0.0, duv.y)) - pos;
      surfN = snorm(cross(px, py));

      size = vec2(0.236, 0.295);
      if (planeClass < 0.30) {
        ay = vec3(0.0, 0.0, -1.0);
      } else if (planeClass > 0.72) {
        ay = snorm(vec3(0.0, 0.52, 0.85));
      } else {
        if (length(px) < 1.2 && length(px) > 0.01) ax = snorm(px);
      }
      borderFade = uScanActive > 0.5
        ? 1.0
        : smoothstep(0.0, 0.08, uv.x) * smoothstep(0.0, 0.08, 1.0 - uv.x) * smoothstep(0.0, 0.08, 1.0 - uv.y);
    }

    vec3 rn = flowRain(i, rainRow, seed, uRainT * 0.86);
    float sh = lightShadow(pos);
    float occ = viewOcclusion(pos);
    float gField = geoField(pos);
    float pulse = fxField(pos);
    vec4 pi = patternInteract(pos, gField, pulse);
    pos += pi.xyz * 0.40;
    vec3 ray = goldenLightRays(pos);
    vec3 spill = hotLight(pos);

    float litMask = 1.0 - sh * 0.85;
    float edgeHighlight = smoothstep(0.16, 0.65, seam);
    float contour = 0.08 + edgeHighlight * 0.88;
    float shadowLift = mix(1.0, 0.24, sh);
    float b = (contour * 0.42 + rn.x * (0.28 + edgeHighlight * 0.52) + rn.y * (0.46 + edgeHighlight * 0.58)) * conf * borderFade;
    b *= shadowLift * (1.0 - 0.90 * occ) * uRoomPlaneStr * uAmount * (1.0 + gField * 0.82 + pulse * 0.28 + pi.w * 0.42);

    vec3 col = emeraldCodeColor(uBase * (0.86 + edgeHighlight * 0.46), rn.x + edgeHighlight * 0.36, rn.y * 0.86);
    col = mix(col, uKineticHot, edgeHighlight * 0.32); // Architectural edges glint subtly warm gold in Matrix code!
    col = mix(col, uGeoColor * 1.4, clamp(gField * 0.60, 0.0, 0.60));
    col = mix(col, kineticNixieColor(pi.w, rn.y), clamp(pi.w * 0.55 * uKineticWarmth, 0.0, 0.62));
    col += (goldLight(pos, surfN, edgeHighlight + rn.y * 0.65) * 0.68 + ray * (0.55 + 0.65 * rn.x + edgeHighlight * 0.55) + spill * 0.52) * litMask;

    if (b < 0.008) { cull(); return; }
    vec2 c = corner();
    vQ = c * 2.0 - 1.0;
    pos += ax * (c.x - 0.5) * size.x + ay * (c.y - 0.5) * size.y;
    ivec3 g = glyphFor(i, rainRow, int(rn.z), seed, uRandomCount);
    if (g.z == 1) {
      col = mix(col, mix(uHead, uKineticHot, 0.32), 0.34);
      b *= 1.16;
    } else if (g.z == 2) {
      col = mix(col, uKineticHot, 0.34);
      b *= 1.18;
    }
    vUv = atlasUv(g.x, c, g.y);
    vColor = col * b * 1.32;
    vCoc = computeCoc(pos);
    gl_Position = uVP * vec4(pos, 1.0);
    return;
  }

  // Uniform physical glyph dimensions (0.236m x 0.295m -> exact 64:80 aspect) across ALL spatial layers!
  size = vec2(0.236, 0.295);
  float colPresence = 1.0;
  if (uKind == 0) {
    colPresence = lineGate(i, seed, 0.86);
    if (colPresence <= 0.01) { cull(); return; }
    pos = branchWallPos(f, zJitter * 0.85, 1.0);
  } else if (uKind == 1) {
    colPresence = lineGate(i, seed, 0.54);
    if (colPresence <= 0.01) { cull(); return; }
    pos = branchWallPos(f, zJitter * 1.25, 0.0);
  } else if (uKind == 2) {
    colPresence = lineGate(i, seed, 0.88);
    if (colPresence <= 0.01) { cull(); return; }
    pos = vec3(mix(-15.5, 15.5, f.x), uFloor, mix(-5.4, 6.6, f.y));
    ay = vec3(0, 0, -1);
  } else {
    colPresence = lineGate(i, seed, 0.36);
    if (colPresence <= 0.01) { cull(); return; }
    pos = vec3(mix(-11.5, 11.5, f.x), mix(8.2, uFloor, f.y), 3.4 + colHash * 6.8);
  }

  vec3 rn = flowRain(i, j, seed, uRainT * (uKind == 2 ? 0.54 : (uKind == 0 ? 0.76 : (uKind == 3 ? 0.88 : 0.96))));
  float b;
  vec3 col;
  float gField = geoField(pos);
  float pulse = fxField(pos);
  vec4 pi = uKind == 2 ? vec4(0.0) : patternInteract(pos, gField, pulse);
  pos += pi.xyz * (uKind == 0 ? 0.55 : 0.95);
  vec3 ray = goldenLightRays(pos);
  vec3 spill = hotLight(pos);

  // Subtle 3D aerial perspective depth separation so walls, mid-veils, dancers & foreground feel truly deep
  float camDist = length(uCam - pos);
  float cinemaDepth = exp(-max(0.0, camDist - 12.5) * 0.036);

  if (uKind == 0) {
    vec2 k = (pos.xy - vec2(-uLight.x * 0.25, 1.2)) / vec2(12.0, 8.0);
    float lamp = exp(-dot(k, k));
    b = (0.018 + lamp * 0.065 + rn.x * 0.32 + rn.y * 0.50) * colPresence * cinemaDepth;
    float sh = lightShadow(pos);
    float shadowLift = mix(1.0, 0.22, sh);
    float litMask = 1.0 - sh * 0.86;
    b *= shadowLift * (1.0 - 0.90 * viewOcclusion(pos)) * (1.0 + gField * 0.85 + pulse * 0.30 + pi.w * 0.42);
    col = emeraldCodeColor(uBase * 0.88, rn.x, rn.y * 0.72);
    col = mix(col, uGeoColor * 1.4, clamp(gField * 0.62, 0.0, 0.60));
    col = mix(col, kineticNixieColor(pi.w, rn.y), clamp(pi.w * 0.55 * uKineticWarmth, 0.0, 0.62));
    col += (goldLight(pos, vec3(0.0, 0.0, 1.0), rn.y * 0.85) * 0.52 + ray * (0.45 + 0.60 * rn.x + 0.45 * rn.y) + spill * 0.48) * litMask;
  } else if (uKind == 1) {
    float isMantra = step(hash(i, seed, 11), uMantraShare);
    b = (rn.x * (0.32 + 0.12 * isMantra) + rn.y * 0.58) * colPresence * cinemaDepth;
    float sh = lightShadow(pos);
    float litMask = 1.0 - sh * 0.86;
    b *= mix(1.0, 0.24, sh) * (1.0 - 0.94 * viewOcclusion(pos)) * (1.0 + gField * 0.95 + pulse * 0.32 + pi.w * 0.50);
    col = emeraldCodeColor(uBase * 0.96, rn.x, rn.y * 0.88);
    col = mix(col, uGeoColor * 1.4, clamp(gField * 0.65, 0.0, 0.62));
    col = mix(col, kineticNixieColor(pi.w, rn.y), clamp(pi.w * 0.62 * uKineticWarmth, 0.0, 0.68));
    col += (goldLight(pos, vec3(0.0, 0.0, 1.0), rn.y) * 0.55 + ray * (0.52 + 0.72 * rn.x + 0.50 * rn.y) + spill * 0.50) * litMask;
  } else if (uKind == 2) {
    vec3 v = snorm(pos - uCam);
    vec3 rd = vec3(v.x, -v.y, v.z);
    float refl = 0.0, reflTrail = 0.0;
    if (rd.z < -0.01) {
      float t = (uRelief * 0.45 - pos.z) / rd.z;
      if (t > 0.0) {
        vec3 q = pos + rd * t;
        for (int k = 0; k < 3; k++) {
          vec4 s = frameState(q.xy + vec2(0.0, float(k) * 0.32), float(k));
          refl += s.r * (0.4 + s.a);
          reflTrail += s.g;
        }
        float fade = exp(-t * 0.15);
        refl *= fade / 3.0;
        reflTrail *= fade / 3.0;
      }
    }
    float depthFade = smoothstep(-5.4, -1.8, pos.z) * 0.6 + 0.4;
    b = (0.018 + rn.x * 0.14 + rn.y * 0.26) * depthFade;
    float sh = lightShadow(pos);
    b *= mix(1.0, 0.24, sh);
    float wet = (0.46 + 0.86 * rn.x + 0.78 * rn.y) * uReflect;

    vec3 baseFloorCol = emeraldCodeColor(uBase * 0.82, max(rn.x, refl), rn.y * 0.58);
    vec3 light = baseFloorCol * (b + refl * 0.80 * wet);
    vec3 kReflCol = kineticNixieColor(clamp(reflTrail * uKineticWarmth * 1.45, 0.0, 1.0), rn.y);
    light += kReflCol * reflTrail * uKineticWarmth * 0.72 * wet;
    light += ray * (0.38 + 0.78 * rn.x + 0.52 * rn.y) * mix(1.0, 0.28, sh);
    light += goldLight(pos, vec3(0.0, 1.0, 0.0), refl + rn.y * 0.5) * 0.42 * mix(1.0, 0.3, sh);

    for (int k = 0; k < 6; k++) {
      if (uHot[k].w <= 0.001) continue;
      vec3 m = vec3(uHot[k].x, 2.0 * uFloor - uHot[k].y, uHot[k].z);
      vec3 md = snorm(m - uCam);
      float tm = abs(md.y) > 1e-4 ? (uFloor - uCam.y) / md.y : 0.0;
      vec3 hp = uCam + md * tm;
      vec2 dd = (pos.xz - hp.xz) / vec2(0.45, 2.2);
      vec2 pool = (pos.xz - vec2(uHot[k].x * 1.08, 0.2)) / vec2(1.6, 1.8);
      float glint = exp(-dot(dd, dd)) * 0.82 + exp(-dot(pool, pool)) * 0.30;
      vec3 warmLamp = mix(uKineticHot, uHotColor[k], 0.34);
      light += warmLamp * glint * uHot[k].w * (0.25 + rn.x + rn.y) * uReflect * 0.80 * mix(1.0, 0.32, sh);
    }

    vec2 c = corner();
    vQ = c * 2.0 - 1.0;
    pos += ax * (c.x - 0.5) * size.x + ay * (c.y - 0.5) * size.y;
    ivec3 g = glyphFor(i, j, int(rn.z), seed, uRandomCount);
    vUv = atlasUv(g.x, c, g.y);
    vColor = light * uAmount * 1.26;
    vCoc = computeCoc(pos) * 0.72;
    gl_Position = uVP * vec4(pos, 1.0);
    return;
  } else {
    float side = smoothstep(2.8, 7.6, abs(pos.x));
    b = (rn.x * 0.28 + rn.y * 0.48) * side;
    col = emeraldCodeColor(uBase * 0.98, rn.x, rn.y * 0.70);
    col += ray * (0.50 + 0.65 * rn.y) + spill * 0.4;
  }

  b *= uAmount;
  if (b < 0.006) { cull(); return; }

  vec2 c = corner();
  vQ = c * 2.0 - 1.0;
  pos += ax * (c.x - 0.5) * size.x + ay * (c.y - 0.5) * size.y;
  ivec3 g = glyphFor(i, j, int(rn.z), seed, uRandomCount);
  if (g.z == 1) {
    col = mix(col, mix(uHead, uKineticHot, 0.30), 0.32);
    b *= 1.15;
  } else if (g.z == 2) {
    col = mix(col, uKineticHot, 0.35);
    b *= 1.18;
  }
  vUv = atlasUv(g.x, c, g.y);
  vColor = col * b * 1.26;
  vCoc = computeCoc(pos);
  gl_Position = uVP * vec4(pos, 1.0);
}`;

/* ── Cinematic Volumetric Atmospheric Light Shafts with Real Crepuscular Silhouette Shadows ── */
export const SHAFT_VS = `${HEAD}
uniform mat4 uVP;
uniform vec3 uCam, uCamR, uCamU, uLight;
uniform float uFloor;
uniform vec4 uHot[6];
uniform int uHalo;
out vec2 vQ;
out vec3 vWorld;
out vec3 vSrc;
flat out int vId;

void main() {
  vId = gl_InstanceID;
  vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec3 a;
  float strength;
  if (gl_InstanceID < 6) {
    vec4 h = uHot[gl_InstanceID];
    strength = h.w;
    a = vec3(h.x, max(h.y, uFloor + 2.8), 1.0);
  } else {
    // Primary motivated high-angle cinema key beam
    strength = 0.54;
    a = vec3(uLight.x * 0.62, uFloor + 11.8, 2.6);
  }

  vSrc = a;
  if (strength <= 0.01) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vQ = vec2(0.0);
    vWorld = vec3(0.0);
    return;
  }

  vec3 pos;
  if (uHalo == 1) {
    if (gl_InstanceID >= 6) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vQ = vec2(0.0);
      vWorld = vec3(0.0);
      return;
    }
    vQ = c * 2.0 - 1.0;
    pos = a + (uCamR * vQ.x + uCamU * vQ.y) * 1.45;
  } else {
    // Wide, soft natural architectural throw (never a sharp cartoon triangle!)
    vec3 end = vec3(a.x * 0.36, uFloor - 0.35, a.z - 4.2);
    vec3 axis = end - a;
    vec3 side = snorm(cross(axis, uCam - a));
    float cyS = spow(c.y, 0.85);
    float w = gl_InstanceID >= 6
      ? mix(1.4, 6.2, cyS)
      : mix(0.42, 3.6, cyS);
    pos = a + axis * c.y + side * (c.x * 2.0 - 1.0) * w;
    vQ = vec2(c.x * 2.0 - 1.0, c.y);
  }
  vWorld = pos;
  gl_Position = uVP * vec4(pos, 1.0);
}`;

export const SHAFT_FS = `${HEAD}
uniform sampler2D uState;
uniform vec4 uFrame;
uniform vec4 uHot[6];
uniform vec3 uHotColor[6];
uniform vec3 uRayColor, uKineticHot;
uniform float uTime, uAmount, uShadow;
uniform int uHalo;
in vec2 vQ;
in vec3 vWorld;
in vec3 vSrc;
flat in int vId;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oCoc;

float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.55;
  for (int i = 0; i < 3; i++) {
    v += amp * noise(p);
    p = p * 2.04 + vec2(13.7, 7.3);
    amp *= 0.48;
  }
  return v;
}

float beamOcclusion(vec3 wp, vec3 src) {
  // Check 3 samples along ray from light source to this volumetric mist fragment for crepuscular dancer shadows!
  float occ = 0.0;
  for (int k = 1; k <= 3; k++) {
    float t = float(k) * 0.28;
    vec3 q = mix(wp, src, t);
    vec2 uv = (q.xy - uFrame.xy) / uFrame.zw;
    if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
      float s = textureLod(uState, uv, 2.2).r;
      occ = max(occ, smoothstep(0.18, 0.65, s));
    }
  }
  return clamp(occ * uShadow * 0.78, 0.0, 0.82);
}

void main() {
  float a;
  vec3 tint;
  float lvl;
  if (vId < 6) {
    lvl = uHot[vId].w;
    tint = mix(vec3(1.0, 0.93, 0.80), mix(uKineticHot, uHotColor[vId], 0.34), 0.54);
  } else {
    lvl = 0.54;
    tint = mix(uRayColor, vec3(1.0, 0.94, 0.84), 0.38);
  }

  float breath = 0.92 + 0.08 * sin(uTime * 0.28 + float(vId) * 2.15);
  if (uHalo == 1) {
    // Physical inverse-square optical halation (delicate tungsten core + wide soft atmospheric veil)
    float r = dot(vQ, vQ);
    if (r >= 0.999) discard;
    float edgeSoft = spow(1.0 - r, 2.4);
    float core = 0.045 / (0.04 + r * 2.8);
    float veil = exp(-r * 3.8) * 0.075;
    a = (core * 0.14 + veil) * edgeSoft * breath;
    tint = mix(tint, vec3(1.0, 0.97, 0.92), exp(-r * 16.0) * 0.65);
  } else {
    // Wide velvety Gaussian-cubic beam with slow drifting multi-octave atmospheric haze & dancer shadow cuts
    float x2 = vQ.x * vQ.x;
    if (x2 >= 0.999) discard;
    float across = exp(-x2 * 3.8) * spow(1.0 - x2, 1.85);
    float along = smoothstep(0.0, 0.24, vQ.y) * spow(1.0 - smoothstep(0.32, 1.0, vQ.y), 1.65);
    vec2 drift = vec2(vQ.x * 2.2 + float(vId) * 7.1 + uTime * 0.015, vQ.y * 1.9 - uTime * 0.032);
    float haze = 0.42 + 0.72 * fbm(drift) + 0.18 * fbm(drift * 2.3 + vec2(0.0, -uTime * 0.04));
    float crepuscular = 1.0 - beamOcclusion(vWorld, vSrc);
    a = across * along * haze * crepuscular * 0.082 * breath;
  }
  vec3 rgb = tint * a * lvl * uAmount;
  if (any(isnan(rgb)) || any(isinf(rgb)) || max(rgb.r, max(rgb.g, rgb.b)) < 0.0012) discard;
  oColor = vec4(rgb, 1.0);
  oCoc = vec2(0.0, 0.0);
}`;

/* ── Dimensional 3D Sacred Geometry occupying room volume & reacting physically to people & code ── */
export const GEO_VS = `${HEAD}
${SCENE}
uniform sampler2D uGeo;
uniform mat4 uVP;
uniform float uW[6];
uniform float uSpin, uScale, uBright, uPx, uGeoDepthZ;
flat out vec3 vColor;
flat out float vCoc;

void main() {
  int i = gl_VertexID % ${GEO_POINTS};
  int ring = gl_VertexID / ${GEO_POINTS};
  vec4 raw = vec4(0.0);
  for (int k = 0; k < 6; k++) {
    raw += texelFetch(uGeo, ivec2(i, k), 0) * uW[k];
  }
  vec3 p = raw.xyz;
  float phase = raw.w;

  float breath = sin(uTime * 0.36 + phase * 3.14159);
  // Keep 3D Latvian deity signs majestically upright (Austras Koks, Dievs, Jumis never flip upside down!)
  // Gentle 3D parallax yaw & subtle atmospheric sway reveal full volumetric relief;
  // ring == 1 acts as an aligned deep sanctuary depth-echo instead of a counter-tilted clutter copy.
  float yaw = sin(uTime * 0.12) * 0.28;
  float pitch = sin(uTime * 0.08 + 1.1) * 0.085;
  float roll = sin(uTime * 0.14 + uSpin * 6.0) * 0.032;
  if (ring == 1) {
    yaw *= 0.85;
    pitch *= 0.85;
    roll *= 0.75;
  }

  float cy = cos(yaw), sy = sin(yaw);
  p = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
  float cp = cos(pitch), sp = sin(pitch);
  p = vec3(p.x, p.y * cp - p.z * sp, p.y * sp + p.z * cp);
  float cz = cos(roll), sz = sin(roll);
  p.xy = mat2(cz, sz, -sz, cz) * p.xy;

  float scale = uScale * 4.85 * (1.0 + 0.035 * breath) * (ring == 1 ? 1.24 : 1.0);
  vec3 center = vec3(0.0, 2.05, ring == 1 ? (uGeoDepthZ - 2.4) : (uGeoDepthZ + 0.35));
  vec3 pos = p * scale + center;

  vec4 st = frameState(pos.xy, 1.8);
  float kineticPulse = clamp((st.g * 1.15 + st.r * 0.25) * uGeoInteract, 0.0, 1.0);
  if (kineticPulse > 0.02) {
    vec3 dir = normalize(p + vec3(0.0001, 0.0001, 0.0001));
    float ripple = sin(uTime * 1.15 - length(p) * 3.2) * 0.22 + 0.78;
    pos += dir * kineticPulse * 0.24 * ripple;
  }

  vec3 ray = goldenLightRays(pos);
  float twinkle = 0.78 + 0.22 * sin(uTime * 0.75 + float(i) * 0.053);
  float b = uBright * twinkle * (0.86 + 0.14 * breath) * (ring == 1 ? 0.17 : 1.06);
  b *= (1.0 + kineticPulse * 0.55 + fxField(pos) * 0.45);
  b *= (1.0 - 0.80 * viewOcclusion(pos)) * step(uFloor, pos.y);

  vec3 col = mix(uGeoColor, uKineticHot, clamp(kineticPulse * 0.72, 0.0, 0.82)) + ray * 0.42;
  vColor = col * b;
  vCoc = computeCoc(pos);
  gl_Position = uVP * vec4(pos, 1.0);
  float ptMul = ring == 1 ? 0.052 : 0.072;
  gl_PointSize = clamp((uPx * (ptMul + kineticPulse * 0.016)) / max(1.0, gl_Position.w), 1.6, 8.8);
}`;

export const GEO_FS = `${HEAD}
flat in vec3 vColor;
flat in float vCoc;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oCoc;
void main() {
  vec2 q = abs(gl_PointCoord * 2.0 - 1.0);
  float r = max(q.x, q.y) * 0.45 + length(q) * 0.55;
  float a = smoothstep(1.0, 0.28, r);
  if (a < 0.01) discard;
  vec3 rgb = vColor * a;
  float w = max(rgb.r, max(rgb.g, rgb.b));
  oColor = vec4(rgb, 1.0);
  oCoc = vec2(vCoc * w, w);
}`;

/* ── Real 3D Motion-Reconstructed Room Point Cloud (160 x 90 = 14,400 spatial points) ── */
export const CLOUD_VS = `${HEAD}
${SCENE}
uniform mat4 uVP;
uniform ivec2 uMapDim;
uniform float uPx, uCloudAlpha;
flat out vec3 vColor;
flat out float vCoc;

vec3 roomPoint3D(vec2 uv, vec4 rm) {
  float rDepth = rm.r;
  float planeClass = rm.g;
  float seam = rm.b;
  float worldZ = mix(2.6, -uRoomDepth * 0.58, rDepth);
  float spread = mix(1.04, 1.66, rDepth);
  float x = (uv.x - 0.5) * uFrame.z * spread;
  float y = uFloor + uv.y * uFrame.w * mix(1.0, 1.30, rDepth);
  if (planeClass < 0.30) {
    y = uFloor + 0.04 + seam * 0.08;
  } else if (planeClass > 0.72) {
    y = max(y, uFloor + uFrame.w * 0.96);
  }
  return vec3(x, y, worldZ + seam * 0.22);
}

void main() {
  int i = gl_VertexID % uMapDim.x;
  int j = gl_VertexID / uMapDim.x;
  vec2 uv = (vec2(i, j) + 0.5) / vec2(uMapDim);
  vec4 rm = texture(uRoomMap, uv);
  float conf = rm.a;
  if (conf < 0.14 || uCloudAlpha < 0.01) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vColor = vec3(0.0);
    vCoc = 0.0;
    return;
  }

  vec3 pos = roomPoint3D(uv, rm);
  float seam = rm.b;
  float planeClass = rm.g;
  float sh = lightShadow(pos);
  vec3 ray = goldenLightRays(pos);
  float gField = geoField(pos);

  vec3 floorCol = mix(uBase * 0.85, uHead, 0.25);
  vec3 wallCol = mix(uBase * 0.65, uKineticHot, seam * 0.78);
  vec3 ceilCol = mix(uTail * 2.2, uBase * 0.7, 0.5);
  vec3 col = planeClass < 0.30 ? floorCol : (planeClass > 0.72 ? ceilCol : wallCol);
  col = mix(col, uGeoColor * 1.4, clamp(gField * 0.6, 0.0, 0.6));

  float laser = 0.0;
  if (uScanActive > 0.5) {
    float vTop = 1.0 - uv.y;
    float d = abs(vTop - uScanSweep);
    laser = exp(-d * d * 240.0);
    col = mix(col, uKineticHot, clamp(laser * 0.95, 0.0, 1.0));
  }

  float borderFade = uScanActive > 0.5
    ? 1.0
    : smoothstep(0.0, 0.14, uv.x) * smoothstep(0.0, 0.14, 1.0 - uv.x) * smoothstep(0.0, 0.14, 1.0 - uv.y);
  float b = (0.12 + seam * 0.52 + laser * 1.15) * conf * uCloudAlpha * borderFade * mix(1.0, 0.35, sh);
  col = col * b + ray * (0.38 + seam * 0.48) * conf * uCloudAlpha * borderFade;

  vColor = col;
  vCoc = computeCoc(pos) * 0.65;
  gl_Position = uVP * vec4(pos, 1.0);
  gl_PointSize = clamp((uPx * (0.046 + seam * 0.028 + laser * 0.042)) / max(1.0, gl_Position.w), 1.4, 7.8);
}`;

export const CLOUD_FS = `${HEAD}
flat in vec3 vColor;
flat in float vCoc;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oCoc;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  if (r > 1.0) discard;
  float a = exp(-r * 3.2);
  vec3 rgb = vColor * a;
  float w = max(rgb.r, max(rgb.g, rgb.b));
  oColor = vec4(rgb, 1.0);
  oCoc = vec2(vCoc * w, w);
}`;

/* ── Unified 3D Triangulated Room Polygon Mesh (80 x 45 = 7,200 triangles with depth-tear culling!) ── */
export const MESH_VS = `${HEAD}
${SCENE}
layout(location = 0) in vec2 aUv;
layout(location = 1) in vec3 aBary;
uniform mat4 uVP;
out vec3 vBary;
out vec3 vWorld;
out vec3 vNorm;
out float vConf;
out float vSeam;
out float vPlane;
out float vTear;
out vec2 vUv;

vec3 roomPosAt(vec2 uv) {
  vec4 rm = texture(uRoomMap, clamp(uv, 0.0, 1.0));
  float rDepth = rm.r;
  float planeClass = rm.g;
  float seam = rm.b;
  float worldZ = mix(2.6, -uRoomDepth * 0.58, rDepth);
  float spread = mix(1.04, 1.66, rDepth);
  float x = (uv.x - 0.5) * uFrame.z * spread;
  float y = uFloor + uv.y * uFrame.w * mix(1.0, 1.30, rDepth);
  if (planeClass < 0.30) y = uFloor + 0.02;
  else if (planeClass > 0.72) y = max(y, uFloor + uFrame.w * 0.96);
  return vec3(x, y, worldZ + seam * 0.18);
}

void main() {
  vec4 rm = texture(uRoomMap, aUv);
  vec3 p = roomPosAt(aUv);
  vec2 e = vec2(1.0 / 80.0, 1.0 / 45.0);
  vec4 rmx = texture(uRoomMap, clamp(aUv + vec2(e.x, 0.0), 0.0, 1.0));
  vec4 rmy = texture(uRoomMap, clamp(aUv + vec2(0.0, e.y), 0.0, 1.0));
  vec3 px = roomPosAt(aUv + vec2(e.x, 0.0)) - p;
  vec3 py = roomPosAt(aUv + vec2(0.0, e.y)) - p;
  vec3 n = normalize(cross(px, py) + vec3(0.0, 0.0, 0.001));

  // Detect sharp depth OR plane-class discontinuities (floor->wall, foreground pillar->back wall)
  // so triangles never stretch across separate surfaces!
  float dJump = max(abs(rm.r - rmx.r), abs(rm.r - rmy.r));
  float pJump = max(abs(rm.g - rmx.g), abs(rm.g - rmy.g));
  float edgeLen = max(length(px), length(py));

  vBary = aBary;
  vWorld = p;
  vNorm = n;
  vConf = rm.a;
  vSeam = rm.b;
  vPlane = rm.g;
  vTear = max(dJump, max(pJump * 1.4, smoothstep(1.1, 2.2, edgeLen)));
  vUv = aUv;
  gl_Position = uVP * vec4(p, 1.0);
}`;

export const MESH_FS = `${HEAD}
${SCENE}
in vec3 vBary;
in vec3 vWorld;
in vec3 vNorm;
in float vConf;
in float vSeam;
in float vPlane;
in float vTear;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oCoc;
uniform float uMeshAlpha;

void main() {
  if (vConf < 0.20 || uMeshAlpha < 0.01 || vTear > 0.28) discard;

  vec3 d = fwidth(vBary);
  vec3 a3 = smoothstep(vec3(0.0), d * 1.45, vBary);
  float edge = 1.0 - min(min(a3.x, a3.y), a3.z);

  vec3 Lpos = activeLightPos();
  vec3 L = normalize(Lpos - vWorld);
  float ndl = max(abs(dot(normalize(vNorm), L)), 0.16);
  float sh = lightShadow(vWorld);
  vec3 ray = goldenLightRays(vWorld);
  float gField = geoField(vWorld);

  vec3 planeTint = vPlane < 0.30
    ? uBase * 0.86
    : (vPlane > 0.72 ? uTail * 2.1 : mix(uBase * 0.76, uKineticHot, vSeam * 0.68));
  planeTint = mix(planeTint, uGeoColor * 1.35, clamp(gField * 0.55, 0.0, 0.55));

  float laser = 0.0;
  if (uScanActive > 0.5) {
    float vTop = 1.0 - vUv.y;
    float dd = abs(vTop - uScanSweep);
    laser = exp(-dd * dd * 220.0);
    planeTint = mix(planeTint, uKineticHot, clamp(laser * 0.9, 0.0, 1.0));
  }

  float borderFade = uScanActive > 0.5
    ? 1.0
    : smoothstep(0.0, 0.16, vUv.x) * smoothstep(0.0, 0.16, 1.0 - vUv.x) * smoothstep(0.0, 0.16, 1.0 - vUv.y);
  float facet = (0.010 + 0.036 * ndl + vSeam * 0.035) * mix(1.0, 0.32, sh);
  float wire = edge * (0.16 + vSeam * 0.34 + laser * 0.72) * mix(1.0, 0.45, sh);
  vec3 rgb = planeTint * (facet + wire) + ray * (0.10 + edge * 0.34);
  rgb *= vConf * uMeshAlpha * borderFade * (1.0 - 0.88 * viewOcclusion(vWorld));

  float w = max(rgb.r, max(rgb.g, rgb.b));
  if (w < 0.004) discard;
  oColor = vec4(rgb, 1.0);
  oCoc = vec2(computeCoc(vWorld) * 0.5 * w, w);
}`;

/* ── Polycam-Style Real-Time 360° World-Space 3D Scan Mesh (128x56 = 14,080 triangles) ── */
export const SCAN_MESH_VS = `${HEAD}
layout(location = 0) in vec2 aIJ;
layout(location = 1) in vec2 aIJ1;
layout(location = 2) in vec2 aIJ2;
layout(location = 3) in vec3 aBary;
uniform sampler2D uScanPos;
uniform sampler2D uScanMeta;
uniform mat4 uVP;
out vec3 vBary;
out vec3 vWorld;
out vec3 vNorm;
out float vConf;
out float vEdge;
out float vCls;
out float vFresh;
out float vLuma;
out float vCull;

void main() {
  vec4 p0 = texelFetch(uScanPos, ivec2(aIJ), 0);
  vec4 p1 = texelFetch(uScanPos, ivec2(aIJ1), 0);
  vec4 p2 = texelFetch(uScanPos, ivec2(aIJ2), 0);

  float minConf = min(p0.w, min(p1.w, p2.w));
  float e01 = length(p1.xyz - p0.xyz);
  float e12 = length(p2.xyz - p1.xyz);
  float e20 = length(p0.xyz - p2.xyz);
  float maxLen = max(e01, max(e12, e20));

  if (minConf < 0.11 || maxLen > 3.6) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vCull = 1.0;
    vBary = aBary;
    vWorld = vec3(0.0);
    vNorm = vec3(0.0, 0.0, 1.0);
    vConf = 0.0;
    vEdge = 0.0;
    vCls = 0.5;
    vFresh = 0.0;
    vLuma = 0.0;
    return;
  }

  vec4 meta = texelFetch(uScanMeta, ivec2(aIJ), 0);
  vec3 n = normalize(cross(p1.xyz - p0.xyz, p2.xyz - p0.xyz) + vec3(0.0, 0.0, 0.0001));

  vCull = 0.0;
  vBary = aBary;
  vWorld = p0.xyz;
  vNorm = n;
  vConf = p0.w;
  vEdge = meta.r;
  vCls = meta.g;
  vFresh = meta.b;
  vLuma = meta.a;
  gl_Position = uVP * vec4(p0.xyz, 1.0);
}`;

export const SCAN_MESH_FS = `${HEAD}
in vec3 vBary;
in vec3 vWorld;
in vec3 vNorm;
in float vConf;
in float vEdge;
in float vCls;
in float vFresh;
in float vLuma;
in float vCull;
uniform vec3 uCam;
uniform vec3 uBase, uKineticHot;
uniform float uTime, uMeshAlpha, uArMode;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oCoc;

void main() {
  if (vCull > 0.5 || vConf < 0.11 || uMeshAlpha < 0.01) discard;

  vec3 d = fwidth(vBary);
  vec3 a3 = smoothstep(vec3(0.0), d * (uArMode > 0.5 ? 1.35 : 1.45), vBary);
  float wire = 1.0 - min(min(a3.x, a3.y), a3.z);

  vec3 V = snorm(uCam - vWorld);
  float ndv = abs(dot(snorm(vNorm), V));
  float fresnel = spow(1.0 - clamp(ndv, 0.0, 1.0), 2.2);

  // Polycam-style surface palette: calm emerald floor, crisp teal-slate walls, muted ceiling,
  // warm ivory-gold highlights on real detected architectural edges & corners!
  vec3 floorCol = vec3(0.14, 0.78, 0.58);
  vec3 wallCol = mix(vec3(0.18, 0.76, 0.78), vec3(0.95, 0.78, 0.42), smoothstep(0.20, 0.65, vEdge));
  vec3 ceilCol = vec3(0.36, 0.56, 0.82);
  vec3 surfCol = vCls < 0.30 ? floorCol : (vCls > 0.72 ? ceilCol : wallCol);

  if (uArMode > 0.5) {
    // Live AR Scanning View: translucent facets so camera shows through + crisp Polycam mesh & glowing fresh frontier!
    vec3 freshCol = vec3(0.55, 1.0, 0.90);
    vec3 edgeCol = vec3(1.0, 0.84, 0.46);
    vec3 lineCol = mix(surfCol, edgeCol, smoothstep(0.22, 0.62, vEdge));
    lineCol = mix(lineCol, freshCol, clamp(vFresh * 0.85, 0.0, 0.85));

    float facetAlpha = (0.10 + 0.14 * vConf + 0.12 * fresnel + 0.18 * vFresh) * (0.70 + 0.50 * vLuma);
    float wireAlpha = wire * (0.48 + 0.44 * vConf + 0.55 * vEdge + 0.65 * vFresh);
    float alpha = clamp((facetAlpha + wireAlpha) * uMeshAlpha, 0.0, 0.94);

    vec3 rgb = mix(surfCol * (0.50 + 0.50 * ndv), lineCol * (1.22 + 0.45 * vFresh), clamp(wire * 1.20 + vEdge * 0.48, 0.0, 1.0));
    oColor = vec4(rgb, alpha);
    oCoc = vec2(0.0, 0.0);
  } else {
    // Live 3D Projection Mode: subtle architectural cinema wireframe & sculpted depth
    vec3 projTint = mix(uBase * 0.85, uKineticHot, smoothstep(0.24, 0.70, vEdge) * 0.78);
    float facet = (0.010 + 0.028 * ndv + vEdge * 0.030) * vConf;
    float edgeLine = wire * (0.14 + 0.34 * vEdge) * vConf;
    vec3 rgb = projTint * (facet + edgeLine) * uMeshAlpha;
    float w = max(rgb.r, max(rgb.g, rgb.b));
    if (w < 0.003) discard;
    oColor = vec4(rgb, 1.0);
    oCoc = vec2(0.0, w);
  }
}`;

/* ── Console-only 3D Room Wireframe & Live Camera AR Underlay (NEVER shown in Projector Mode) ── */
export const UNDERLAY_FS = `${HEAD}
in vec2 vUv;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oCoc;
uniform sampler2D uVideo;
uniform float uOpacity, uDewarp, uNatural;
uniform int uMirror;

void main() {
  vec2 c = vUv - 0.5;
  c *= (1.0 - uDewarp * dot(c, c)) / max(0.2, 1.0 - uDewarp * 0.25);
  vec2 uv = c + 0.5;
  if (uMirror == 1) uv.x = 1.0 - uv.x;
  vec3 raw = texture(uVideo, clamp(uv, 0.0, 1.0)).rgb;
  float l = dot(raw, vec3(0.299, 0.587, 0.114));
  vec3 ghostTint = mix(vec3(l), raw, 0.35) * vec3(0.95, 1.0, 0.92);
  // In AR Scanning mode (uNatural=1), show crisp true-color live camera slightly grounded so 3D mesh pops!
  vec3 col = mix(ghostTint, raw * 0.86, uNatural);
  oColor = vec4(col * uOpacity, 1.0);
  oCoc = vec2(0.0, 0.0);
}`;

export const GUIDE_VS = `${HEAD}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aCol;
uniform mat4 uVP;
out vec3 vCol;
void main() {
  vCol = aCol;
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

export const GUIDE_FS = `${HEAD}
in vec3 vCol;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec2 oCoc;
void main() {
  oColor = vec4(vCol, 1.0);
  oCoc = vec2(0.0, 0.0);
}`;

/* ───────────────────────── Real Optical Depth of Field (Vogel Disc Bokeh) ───────────────────────── */

export const DOF_FS = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uScene;
uniform sampler2D uCoc;
uniform vec2 uTexel;
uniform float uMaxRadius;

const float GOLDEN_ANGLE = 2.39996323;
const int TAPS = 20;

float readCoc(vec2 uv) {
  vec2 c = texture(uCoc, uv).rg;
  return c.g > 1e-4 ? clamp(c.r / c.g, 0.0, 1.0) : 0.0;
}

void main() {
  vec3 center = texture(uScene, vUv).rgb;
  if (any(isnan(center)) || any(isinf(center))) center = vec3(0.0);
  float centerCoc = readCoc(vUv);

  if (centerCoc < 0.025 || uMaxRadius < 0.5) {
    o = vec4(center, 1.0);
    return;
  }

  float radius = centerCoc * uMaxRadius;
  vec3 acc = center * 1.15;
  float wSum = 1.15;

  for (int i = 1; i <= TAPS; i++) {
    float fi = float(i) / float(TAPS);
    float r = sqrt(fi) * radius;
    float ang = float(i) * GOLDEN_ANGLE;
    vec2 off = vec2(cos(ang), sin(ang)) * r * uTexel;
    vec2 suv = clamp(vUv + off, 0.0, 1.0);

    vec3 scol = texture(uScene, suv).rgb;
    float scoc = readCoc(suv);

    float w = smoothstep(0.0, centerCoc + 0.12, scoc + 0.08);
    float luma = max(scol.r, max(scol.g, scol.b));
    w *= (1.0 + 0.45 * smoothstep(0.35, 1.4, luma));

    acc += scol * w;
    wSum += w;
  }

  o = vec4(acc / max(wSum, 1e-4), 1.0);
}`;

/* ───────────────────────── Dual-Kawase Bloom + Anamorphic Horizontal Flare Streaks ───────────────────────── */

export const DOWN_FS = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uTexel;
void main() {
  vec3 s = texture(uTex, vUv + uTexel * vec2(-1.0, -1.0)).rgb +
           texture(uTex, vUv + uTexel * vec2( 1.0, -1.0)).rgb +
           texture(uTex, vUv + uTexel * vec2(-1.0,  1.0)).rgb +
           texture(uTex, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
  o = vec4(s * 0.25, 1.0);
}`;

export const UP_FS = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uWeight;
void main() {
  vec3 s = texture(uTex, vUv).rgb * 4.0;
  s += (texture(uTex, vUv + vec2(uTexel.x, 0.0)).rgb +
        texture(uTex, vUv - vec2(uTexel.x, 0.0)).rgb +
        texture(uTex, vUv + vec2(0.0, uTexel.y)).rgb +
        texture(uTex, vUv - vec2(0.0, uTexel.y)).rgb) * 2.0;
  s += texture(uTex, vUv + uTexel).rgb +
       texture(uTex, vUv - uTexel).rgb +
       texture(uTex, vUv + vec2( uTexel.x, -uTexel.y)).rgb +
       texture(uTex, vUv + vec2(-uTexel.x,  uTexel.y)).rgb;
  o = vec4((s / 16.0) * uWeight, 1.0);
}`;

export const STREAK_FS = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform float uStep, uThreshold;
void main() {
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int k = -8; k <= 8; k++) {
    float ak = abs(float(k));
    // Crisp optical anamorphic falloff: bright pinpoint core + whisper-thin cinema wing
    float w = exp(-ak * 0.42);
    vec3 s = texture(uTex, clamp(vUv + vec2(float(k) * uStep, 0.0), 0.0, 1.0)).rgb;
    float lum = max(s.r, max(s.g, s.b));
    float gate = smoothstep(uThreshold, uThreshold + 0.45, lum);
    acc += s * gate * w;
    wsum += w;
  }
  o = vec4(acc / max(wsum, 1e-4), 1.0);
}`;

/* ───────────────────────── Cinema 35mm / AgX-Inspired Filmic Composite ───────────────────────── */

export const COMPOSITE_FS = `${HEAD}
in vec2 vUv;
out vec4 o;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uStreak;
uniform vec2 uRes;
uniform vec3 uHalo, uFlare, uTubeGlow;
uniform float uTime, uBloomAmt, uStreakAmt, uVintageWarmth, uSaturation, uCrtMicro, uExposure, uScanlines, uPower, uBypassFilmic;

vec3 cinematicTonemap(vec3 hdr) {
  vec3 x = max(hdr, vec3(0.0));
  // Subtle filmic shoulder & shadow toe (ACES/AgX-inspired) with natural warm highlight desaturation
  vec3 a = x * (2.28 * x + 0.045);
  vec3 b = x * (2.22 * x + 0.56) + 0.055;
  vec3 col = clamp(a / max(b, vec3(1e-4)), 0.0, 1.0);

  // Preserve filmic highlight roll-off toward warm ivory instead of neon clipping
  float peak = max(x.r, max(x.g, x.b));
  float roll = smoothstep(0.85, 3.2, peak);
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, vec3(luma) * vec3(1.0, 0.965, 0.90), roll * 0.34);
  return col;
}

void main() {
  if (uBypassFilmic > 0.5) {
    // Clean, razor-sharp AR Scanning pass-through without heavy CRT vignette/chromatic blur
    vec3 raw = texture(uScene, vUv).rgb;
    o = vec4(clamp(raw, 0.0, 1.0), 1.0);
    return;
  }

  vec2 v = vUv - 0.5;
  float r2 = dot(v, v);

  // Delicate anamorphic optical dispersion near outer glass edges
  vec2 disp = v * r2 * (0.0028 + 0.0014 * uVintageWarmth);
  vec3 s;
  s.r = texture(uScene, clamp(vUv + disp, 0.0, 1.0)).r;
  s.g = texture(uScene, vUv).g;
  s.b = texture(uScene, clamp(vUv - disp, 0.0, 1.0)).b;

  vec3 b = texture(uBloom, vUv).rgb;
  vec3 st = texture(uStreak, vUv).rgb;

  // Guard against any non-finite texel so bloom/tonemap can never produce black artifacts
  if (any(isnan(s)) || any(isinf(s))) s = vec3(0.0);
  if (any(isnan(b)) || any(isinf(b))) b = vec3(0.0);
  if (any(isnan(st)) || any(isinf(st))) st = vec3(0.0);

  // Grounded cinema halation & ultra-subtle tube warmth (never washes out deep cinema blacks)
  float tubeBreath = 1.0 + 0.006 * uVintageWarmth * sin(uTime * 0.82 + sin(uTime * 0.27));
  vec3 warmHalation = b * mix(vec3(1.0), uHalo, 0.34) * (1.0 + 0.08 * uVintageWarmth);
  vec3 tubeFloor = uTubeGlow * exp(-r2 * 3.8) * 0.09 * uVintageWarmth;
  vec3 hdr = (s * 1.04 + warmHalation * uBloomAmt + st * mix(vec3(1.0, 0.94, 0.84), uFlare, 0.52) * uStreakAmt + tubeFloor) * uExposure * tubeBreath;

  vec3 c = cinematicTonemap(hdr);

  // Filmic luminance-preserving saturation + subtle cinema shadow-to-highlight split tone
  float cLuma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = clamp(mix(vec3(cLuma), c, uSaturation), 0.0, 1.0);

  if (uVintageWarmth > 0.01) {
    float hi = smoothstep(0.22, 0.82, cLuma);
    float lo = 1.0 - smoothstep(0.02, 0.28, cLuma);
    vec3 warmHi = c * vec3(1.035, 1.005, 0.945);
    vec3 coolLo = c * vec3(0.95, 1.00, 1.02);
    c = mix(c, warmHi, hi * 0.22 * clamp(uVintageWarmth, 0.0, 1.5));
    c = mix(c, coolLo, lo * 0.14 * clamp(uVintageWarmth, 0.0, 1.5));
  }

  // Authentic vintage CRT monitor sub-pixel phosphor triad aperture grille + beam-width scanlines
  if (uCrtMicro > 0.005) {
    float micro = clamp(uCrtMicro, 0.0, 1.8);
    int sub = int(mod(floor(gl_FragCoord.x), 3.0));
    vec3 triad = sub == 0 ? vec3(1.10, 0.95, 0.95) : (sub == 1 ? vec3(0.95, 1.10, 0.95) : vec3(0.95, 0.95, 1.10));
    float stagger = mod(floor(gl_FragCoord.x / 3.0), 2.0) * 1.5708;
    float dotMask = 0.86 + 0.14 * sin(gl_FragCoord.y * 2.0944 + stagger);
    float beamBloom = mix(1.0, 0.58, smoothstep(0.35, 0.95, cLuma));
    c *= mix(vec3(1.0), triad * dotMask, micro * 0.36 * beamBloom);
  }

  if (uScanlines > 0.001) {
    float sl = 0.5 + 0.5 * sin(gl_FragCoord.y * 3.14159265 * 0.66);
    float beamFill = 1.0 - smoothstep(0.28, 0.92, cLuma) * 0.48;
    c *= 1.0 - uScanlines * 0.34 * sl * beamFill;
  }

  // Soft natural cinema lens vignette
  c *= 1.0 - smoothstep(0.20, 0.72, r2) * (0.48 + 0.08 * clamp(uVintageWarmth, 0.0, 1.5));

  // Fine 35mm organic film grain
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime * 17.0) * 100.0, vec2(12.9898, 78.233))) * 43758.5453);
  c += (n - 0.5) * ((0.014 + 0.006 * uVintageWarmth) * smoothstep(0.0, 0.24, lum) * (1.0 - 0.5 * lum) + 1.0 / 255.0);

  o = vec4(clamp(c * uPower, 0.0, 1.0), 1.0);
}`;
