/**
 * Expanded Ancient Latvian Deity & Mythological Emblem Font ("Senlatviešu dievību zīmju fonts").
 * 64 handcrafted vector emblems representing Baltic / Latvian deities, Mātes (Mothers),
 * cosmic beings, and sacred ethnographic daina signs — designed to glow with razor-crisp
 * clarity in vintage P31 phosphor & Nixie gold alongside 6 Gothic Fraktur ("vecā druka")
 * fonts and Elder Futhark runes.
 */
export interface DeityGlyph {
  id: number;
  nameLv: string;
  meaningEn: string;
}

export const DEITY_COUNT = 64;

export const LATVIAN_DEITIES: readonly DeityGlyph[] = [
  // ── Cosmic & Principal Baltic Deities (0..11) ──
  { id: 0, nameLv: "Dievs", meaningEn: "Sky Father · Cosmic Order" },
  { id: 1, nameLv: "Māra", meaningEn: "Mother of Earth & Material Life" },
  { id: 2, nameLv: "Laima", meaningEn: "Goddess of Destiny & Fortune" },
  { id: 3, nameLv: "Saule", meaningEn: "Sun Mother · Light & Warmth" },
  { id: 4, nameLv: "Mēness", meaningEn: "Moon · Night & Time Keeper" },
  { id: 5, nameLv: "Pērkons", meaningEn: "Thunder · Cleansing Fire & Power" },
  { id: 6, nameLv: "Auseklis", meaningEn: "Morning Star · Victory of Light" },
  { id: 7, nameLv: "Jumis", meaningEn: "Abundance, Harvest & Fertility" },
  { id: 8, nameLv: "Ūsiņš", meaningEn: "Spring Dawn & Solar Horseman" },
  { id: 9, nameLv: "Jānis", meaningEn: "Midsummer Solstice Flame" },
  { id: 10, nameLv: "Mārtiņš", meaningEn: "Autumn Light & Protection" },
  { id: 11, nameLv: "Metenis", meaningEn: "Turning of Cycles & Renewal" },

  // ── Great Mothers & Fate Sisters (12..23) ──
  { id: 12, nameLv: "Veļu Māte", meaningEn: "Keeper of Ancestral Spirits" },
  { id: 13, nameLv: "Meža Māte", meaningEn: "Mother of the Sacred Forest" },
  { id: 14, nameLv: "Ūdens Māte", meaningEn: "Mother of Waters & Flow" },
  { id: 15, nameLv: "Vēja Māte", meaningEn: "Mother of Wind & Breath" },
  { id: 16, nameLv: "Zemes Māte", meaningEn: "Earth Mother · Deep Roots" },
  { id: 17, nameLv: "Uguns Māte", meaningEn: "Keeper of the Sacred Hearth" },
  { id: 18, nameLv: "Kārta", meaningEn: "Goddess of Harmony & Balance" },
  { id: 19, nameLv: "Dēkla", meaningEn: "Weaver of Life's Thread" },
  { id: 20, nameLv: "Zalktis", meaningEn: "Sacred Serpent · Wisdom & Healing" },
  { id: 21, nameLv: "Austras Koks", meaningEn: "Tree of Dawn · World Axis" },
  { id: 22, nameLv: "Akas Zīme", meaningEn: "Sacred Well of Memory & Depth" },
  { id: 23, nameLv: "Krupītis", meaningEn: "Earth Guardian & Seed of Life" },

  // ── Expanded Sky, Sea, Night, Weather & Nature Mothers (24..39) ──
  { id: 24, nameLv: "Jūras Māte", meaningEn: "Mother of the Baltic Sea" },
  { id: 25, nameLv: "Nakts Māte", meaningEn: "Mother of Night & Starlight" },
  { id: 26, nameLv: "Rīta Māte", meaningEn: "Mother of Early Dawn" },
  { id: 27, nameLv: "Vakara Zvaigzne", meaningEn: "Evening Star of Rest" },
  { id: 28, nameLv: "Sniega Māte", meaningEn: "Mother of Winter Snow & Stillness" },
  { id: 29, nameLv: "Lietus Māte", meaningEn: "Mother of Nourishing Rain" },
  { id: 30, nameLv: "Miglas Māte", meaningEn: "Mother of Mist & Thresholds" },
  { id: 31, nameLv: "Ceļa Māte", meaningEn: "Mother of Roads & Wanderers" },
  { id: 32, nameLv: "Lauka Māte", meaningEn: "Mother of Open Fields" },
  { id: 33, nameLv: "Dārza Māte", meaningEn: "Mother of Gardens & Blossoms" },
  { id: 34, nameLv: "Pirts Māte", meaningEn: "Mother of Steam & Purification" },
  { id: 35, nameLv: "Sētas Māte", meaningEn: "Mother of the Homestead" },
  { id: 36, nameLv: "Mājas Kungs", meaningEn: "Guardian Spirit of the House" },
  { id: 37, nameLv: "Ceroklis", meaningEn: "Ancient God of Grain & Harvest" },
  { id: 38, nameLv: "Gaisa Pūķis", meaningEn: "Fiery Sky Dragon of Fortune" },
  { id: 39, nameLv: "Lauma", meaningEn: "Winged Weaver of Forest & Sky" },

  // ── Celestial Kin, Mythic Spirits & Deep Earth Mothers (40..51) ──
  { id: 40, nameLv: "Viedā Ragana", meaningEn: "Wise Seeress of Moon & Herbs" },
  { id: 41, nameLv: "Lietuvēna Krusts", meaningEn: "Protective Five-Point Threshold Star" },
  { id: 42, nameLv: "Saules Meita", meaningEn: "Daughter of the Sun" },
  { id: 43, nameLv: "Dieva Dēli", meaningEn: "Twin Sons of Sky Father" },
  { id: 44, nameLv: "Mēness Meita", meaningEn: "Daughter of the Moon" },
  { id: 45, nameLv: "Pērkona Māte", meaningEn: "Mother of Storm & Thunder" },
  { id: 46, nameLv: "Bangpūtis", meaningEn: "God of Sea Waves & Storm Winds" },
  { id: 47, nameLv: "Vētras Māte", meaningEn: "Mother of Tempests & Clearing" },
  { id: 48, nameLv: "Akmens Māte", meaningEn: "Mother of Megaliths & Endurance" },
  { id: 49, nameLv: "Smilšu Māte", meaningEn: "Mother of Sands & Earth Threshold" },
  { id: 50, nameLv: "Kapu Māte", meaningEn: "Mother of Ancestral Hills" },
  { id: 51, nameLv: "Krūmu Māte", meaningEn: "Mother of Wild Thickets" },

  // ── Song, Time, Craft & Living Creature Mothers (52..63) ──
  { id: 52, nameLv: "Pļavas Māte", meaningEn: "Mother of Wildflower Meadows" },
  { id: 53, nameLv: "Bites Māte", meaningEn: "Mother of Bees & Golden Honey" },
  { id: 54, nameLv: "Putnu Māte", meaningEn: "Mother of Birds & Sky Messengers" },
  { id: 55, nameLv: "Lopu Māte", meaningEn: "Mother of Herds & Sustenance" },
  { id: 56, nameLv: "Maizes Māte", meaningEn: "Mother of Rye Bread & Hearth" },
  { id: 57, nameLv: "Miega Māte", meaningEn: "Mother of Sleep & Deep Dreams" },
  { id: 58, nameLv: "Dziesmas Māte", meaningEn: "Mother of Dainas & Kokle Song" },
  { id: 59, nameLv: "Laika Māte", meaningEn: "Mother of Time & Eternal Weaving" },
  { id: 60, nameLv: "Debesu Kalējs", meaningEn: "Heavenly Blacksmith of Sun & Stars" },
  { id: 61, nameLv: "Laimas Krusts", meaningEn: "Diagonal Cross of Sacred Balance" },
  { id: 62, nameLv: "Zvaigznes Māte", meaningEn: "Mother of Stars & Sietiņš Crown" },
  { id: 63, nameLv: "Zemes Rūķis", meaningEn: "Underground Keeper of Earth Fire" },
];

export const ELDER_FUTHARK_RUNES: readonly string[] = [
  "ᚠ", "ᚢ", "ᚦ", "ᚨ", "ᚱ", "ᚲ", "ᚷ", "ᚹ",
  "ᚺ", "ᚾ", "ᛁ", "ᛃ", "ᛇ", "ᛈ", "ᛉ", "ᛊ",
  "ᛏ", "ᛒ", "ᛖ", "ᛗ", "ᛚ", "ᛜ", "ᛞ", "ᛟ",
];

export function drawLatvianDeityGlyph(
  ctx: CanvasRenderingContext2D,
  id: number, // 0..63
  cx: number,
  cy: number,
  r: number,
) {
  ctx.beginPath();
  const L = (x1: number, y1: number, x2: number, y2: number) => {
    ctx.moveTo(cx + x1 * r, cy + y1 * r);
    ctx.lineTo(cx + x2 * r, cy + y2 * r);
  };
  const C = (ox: number, oy: number, rad: number, a0 = 0, a1 = Math.PI * 2) => {
    ctx.moveTo(cx + ox * r + Math.cos(a0) * rad * r, cy + oy * r + Math.sin(a0) * rad * r);
    ctx.arc(cx + ox * r, cy + oy * r, rad * r, a0, a1);
  };
  const D = (ox: number, oy: number, rx: number, ry = rx) => {
    L(ox, oy - ry, ox + rx, oy);
    L(ox + rx, oy, ox, oy + ry);
    L(ox, oy + ry, ox - rx, oy);
    L(ox - rx, oy, ox, oy - ry);
  };
  const POLY = (pts: [number, number][], close = true) => {
    if (!pts.length) return;
    ctx.moveTo(cx + pts[0][0] * r, cy + pts[0][1] * r);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(cx + pts[i][0] * r, cy + pts[i][1] * r);
    if (close) ctx.lineTo(cx + pts[0][0] * r, cy + pts[0][1] * r);
  };

  switch (((id % DEITY_COUNT) + DEITY_COUNT) % DEITY_COUNT) {
    case 0: {
      // DIEVS — Radiant Sky Triangle + Crown Rays
      L(0, -0.82, -0.84, 0.72);
      L(0, -0.82, 0.84, 0.72);
      L(-0.84, 0.72, 0.84, 0.72);
      L(0, -0.42, 0, 0.72);
      L(-0.44, 0.14, 0.44, 0.14);
      L(0, -0.82, 0, -1.0);
      L(-0.28, -0.88, -0.14, -0.68);
      L(0.28, -0.88, 0.14, -0.68);
      break;
    }
    case 1: {
      // MĀRA — Māras Krusts (Cross of Crosses)
      L(0, -0.88, 0, 0.88);
      L(-0.88, 0, 0.88, 0);
      L(-0.34, -0.56, 0.34, -0.56);
      L(-0.34, 0.56, 0.34, 0.56);
      L(-0.56, -0.34, -0.56, 0.34);
      L(0.56, -0.34, 0.56, 0.34);
      break;
    }
    case 2: {
      // LAIMA — Laimas Slotiņa (Sacred Pine Branch of Destiny)
      L(0, -0.92, 0, 0.92);
      for (const y of [-0.52, -0.12, 0.28, 0.68]) {
        L(0, y, -0.72, y - 0.32);
        L(0, y, 0.72, y - 0.32);
      }
      break;
    }
    case 3: {
      // SAULE — Sun Mother (Concentric Solar Diamond + 8 Rays)
      C(0, 0, 0.26);
      D(0, 0, 0.62);
      L(0, -0.95, 0, -0.62); L(0, 0.62, 0, 0.95);
      L(-0.95, 0, -0.62, 0); L(0.62, 0, 0.95, 0);
      L(-0.70, -0.70, -0.36, -0.36); L(0.70, -0.70, 0.36, -0.36);
      L(-0.70, 0.70, -0.36, 0.36); L(0.70, 0.70, 0.36, 0.36);
      break;
    }
    case 4: {
      // MĒNESS — Twin Crescent Horns + Central Star
      C(0, 0, 0.72, Math.PI * 0.22, Math.PI * 1.78);
      C(0.18, 0, 0.56, Math.PI * 0.32, Math.PI * 1.68);
      L(0.36, -0.32, 0.36, 0.32);
      L(0.06, 0, 0.66, 0);
      break;
    }
    case 5: {
      // PĒRKONS — 8-Branch Oak Thunder Star
      L(0, -0.90, 0, 0.90);
      L(-0.90, 0, 0.90, 0);
      L(-0.64, -0.64, 0.64, 0.64);
      L(-0.64, 0.64, 0.64, -0.64);
      L(0, -0.90, -0.24, -0.70); L(0, -0.90, 0.24, -0.70);
      L(0, 0.90, -0.24, 0.70); L(0, 0.90, 0.24, 0.70);
      L(-0.90, 0, -0.70, -0.24); L(-0.90, 0, -0.70, 0.24);
      L(0.90, 0, 0.70, -0.24); L(0.90, 0, 0.70, 0.24);
      break;
    }
    case 6: {
      // AUSEKLIS — 8-Pointed Morning Star
      POLY([[0, -0.92], [0.24, -0.24], [0.92, 0], [0.24, 0.24], [0, 0.92], [-0.24, 0.24], [-0.92, 0], [-0.24, -0.24]]);
      L(-0.64, -0.64, 0.64, 0.64);
      L(-0.64, 0.64, 0.64, -0.64);
      break;
    }
    case 7: {
      // JUMIS — Twin-Crowned Harvest Arch
      L(-0.68, 0.84, 0.44, -0.82);
      L(0.68, 0.84, -0.44, -0.82);
      L(-0.44, -0.82, -0.86, -0.48);
      L(0.44, -0.82, 0.86, -0.48);
      L(-0.42, 0.22, 0.42, 0.22);
      L(0, -0.18, 0, 0.84);
      break;
    }
    case 8: {
      // ŪSIŅŠ — Twin-Horse Solar Portal
      L(-0.66, -0.78, -0.66, 0.78);
      L(0.66, -0.78, 0.66, 0.78);
      L(-0.66, 0, 0.66, 0);
      L(-0.66, -0.78, -0.22, -0.34); L(0.66, -0.78, 0.22, -0.34);
      L(-0.66, 0.78, -0.22, 0.34); L(0.66, 0.78, 0.22, 0.34);
      C(0, 0, 0.24);
      break;
    }
    case 9: {
      // JĀNIS — Solstice Solar Flame & Wreath
      C(0, 0.14, 0.56);
      L(0, -0.92, -0.34, -0.20);
      L(0, -0.92, 0.34, -0.20);
      L(0, -0.92, 0, 0.72);
      L(-0.56, 0.14, 0.56, 0.14);
      break;
    }
    case 10: {
      // MĀRTIŅŠ — Twin Solar Rooster / Shield Crest
      POLY([[0, -0.86], [0.76, -0.24], [0, 0.86], [-0.76, -0.24]]);
      L(-0.76, -0.24, -0.92, -0.62); L(0.76, -0.24, 0.92, -0.62);
      L(-0.38, -0.10, 0.38, -0.10);
      L(0, -0.52, 0, 0.48);
      break;
    }
    case 11: {
      // METENIS — Turning Wheel / Hourglass of Renewal
      L(-0.72, -0.82, 0.72, -0.82);
      L(0.72, -0.82, -0.72, 0.82);
      L(-0.72, 0.82, 0.72, 0.82);
      L(0.72, 0.82, -0.72, -0.82);
      C(0, 0, 0.30);
      break;
    }
    case 12: {
      // VEĻU MĀTE — Ancestral Threshold Gate & Quiet Flame
      L(-0.68, 0.86, -0.68, -0.45);
      L(0.68, 0.86, 0.68, -0.45);
      C(0, -0.45, 0.68, Math.PI, 0);
      L(0, 0.68, 0, -0.22);
      L(0, -0.22, -0.22, 0.16);
      L(0, -0.22, 0.22, 0.16);
      break;
    }
    case 13: {
      // MEŽA MĀTE — Sacred Forest Crown & Antler Branches
      L(0, 0.88, 0, -0.52);
      L(0, -0.12, -0.78, -0.72); L(0, -0.12, 0.78, -0.72);
      L(-0.42, -0.44, -0.32, -0.88); L(0.42, -0.44, 0.32, -0.88);
      L(-0.58, 0.32, 0, -0.08); L(0.58, 0.32, 0, -0.08);
      L(-0.52, 0.88, 0.52, 0.88);
      break;
    }
    case 14: {
      // ŪDENS MĀTE — Triple Sacred Wave (Māras Līklocis)
      for (const oy of [-0.48, 0.0, 0.48]) {
        L(-0.86, oy + 0.18, -0.43, oy - 0.18);
        L(-0.43, oy - 0.18, 0.0, oy + 0.18);
        L(0.0, oy + 0.18, 0.43, oy - 0.18);
        L(0.43, oy - 0.18, 0.86, oy + 0.18);
      }
      break;
    }
    case 15: {
      // VĒJA MĀTE — Four-Wind Spiral Breath Vortex
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2;
        const c = Math.cos(a), s = Math.sin(a);
        const x1 = c * 0.84, y1 = s * 0.84;
        const x2 = x1 - s * 0.45, y2 = y1 + c * 0.45;
        L(0, 0, x1, y1);
        L(x1, y1, x2, y2);
      }
      C(0, 0, 0.22);
      break;
    }
    case 16: {
      // ZEMES MĀTE — Downward Earth Chalice & Deep Root Diamond
      POLY([[-0.82, -0.72], [0.82, -0.72], [0, 0.84]]);
      D(0, 0, 0.34);
      break;
    }
    case 17: {
      // UGUNS MĀTE — Triple Sacred Hearth Flame
      L(-0.74, 0.78, 0.74, 0.78);
      L(-0.48, 0.78, 0, -0.88); L(0.48, 0.78, 0, -0.88);
      L(-0.68, 0.78, -0.46, -0.22); L(-0.46, -0.22, -0.18, 0.42);
      L(0.68, 0.78, 0.46, -0.22); L(0.46, -0.22, 0.18, 0.42);
      break;
    }
    case 18: {
      // KĀRTA — Goddess of Balance & Sacred Symmetry
      L(0, -0.88, 0, 0.88);
      L(-0.82, -0.32, 0.82, -0.32);
      POLY([[-0.82, -0.32], [-0.58, 0.22], [-0.94, 0.22]]);
      POLY([[0.82, -0.32], [0.58, 0.22], [0.94, 0.22]]);
      L(-0.42, 0.88, 0.42, 0.88);
      break;
    }
    case 19: {
      // DĒKLA — Spindle & Woven Thread of Life
      L(0, -0.92, 0, 0.92);
      D(0, 0, 0.52, 0.68);
      L(-0.78, -0.28, 0.78, 0.28);
      L(-0.78, 0.28, 0.78, -0.28);
      break;
    }
    case 20: {
      // ZALKTIS — Sacred Serpent of Wisdom & Healing
      POLY([[-0.68, -0.44], [-0.68, -0.80], [0.68, -0.80], [0.68, -0.04], [-0.68, -0.04], [-0.68, 0.80], [0.68, 0.80], [0.68, 0.44]], false);
      break;
    }
    case 21: {
      // AUSTRAS KOKS — Cosmic Tree of Dawn
      L(0, 0.88, 0, -0.88);
      L(0, 0.16, -0.76, -0.42); L(0, 0.16, 0.76, -0.42);
      L(0, -0.28, -0.54, -0.78); L(0, -0.28, 0.54, -0.78);
      L(0, 0.48, -0.66, 0.88); L(0, 0.48, 0.66, 0.88);
      L(-0.44, 0.88, 0.44, 0.88);
      break;
    }
    case 22: {
      // AKAS ZĪME — Sacred Well of Depth & Memory
      L(-0.40, -0.88, -0.40, 0.88);
      L(0.40, -0.88, 0.40, 0.88);
      L(-0.88, -0.40, 0.88, -0.40);
      L(-0.88, 0.40, 0.88, 0.40);
      L(-0.40, -0.40, 0.40, 0.40);
      L(0.40, -0.40, -0.40, 0.40);
      break;
    }
    case 23: {
      // KRUPĪTIS — Earth Guardian & Living Seed
      D(0, 0, 0.46, 0.54);
      L(-0.46, -0.16, -0.84, -0.70); L(0.46, -0.16, 0.84, -0.70);
      L(-0.46, 0.16, -0.84, 0.70); L(0.46, 0.16, 0.84, 0.70);
      L(0, -0.54, 0, -0.88); L(0, 0.54, 0, 0.88);
      break;
    }
    case 24: {
      // JŪRAS MĀTE — Baltic Sea Mother (Trident Crest & Deep Waves)
      L(0, -0.86, 0, 0.42);
      L(-0.54, -0.56, -0.54, 0.08);
      L(0.54, -0.56, 0.54, 0.08);
      C(0, 0.08, 0.54, 0, Math.PI);
      L(-0.88, 0.78, -0.44, 0.56); L(-0.44, 0.56, 0, 0.78); L(0, 0.78, 0.44, 0.56); L(0.44, 0.56, 0.88, 0.78);
      break;
    }
    case 25: {
      // NAKTS MĀTE — Nocturnal Veil Arch + Three Midnight Stars
      C(0, 0.25, 0.76, Math.PI * 1.05, Math.PI * 1.95);
      C(0, 0.45, 0.58, Math.PI * 1.12, Math.PI * 1.88);
      for (const [sx, sy] of [[0, -0.66], [-0.56, -0.34], [0.56, -0.34]] as const) {
        L(sx - 0.16, sy, sx + 0.16, sy);
        L(sx, sy - 0.16, sx, sy + 0.16);
      }
      L(-0.78, 0.72, 0.78, 0.72);
      break;
    }
    case 26: {
      // RĪTA MĀTE — Rising Sun over Twin Dawn Pillars
      L(-0.86, 0.36, 0.86, 0.36);
      C(0, 0.36, 0.46, Math.PI, 0);
      for (let k = 0; k <= 4; k++) {
        const a = Math.PI + (k / 4) * Math.PI;
        L(Math.cos(a) * 0.54, 0.36 + Math.sin(a) * 0.54, Math.cos(a) * 0.88, 0.36 + Math.sin(a) * 0.88);
      }
      L(-0.52, 0.36, -0.52, 0.84);
      L(0.52, 0.36, 0.52, 0.84);
      break;
    }
    case 27: {
      // VAKARA ZVAIGZNE — Six-Point Dusk Star over Calm Horizon
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI) / 3;
        L(Math.cos(a) * -0.62, -0.22 + Math.sin(a) * -0.62, Math.cos(a) * 0.62, -0.22 + Math.sin(a) * 0.62);
      }
      L(-0.86, 0.56, 0.86, 0.56);
      L(-0.52, 0.80, 0.52, 0.80);
      break;
    }
    case 28: {
      // SNIEGA MĀTE — Six-Fold Latvian Winter Snowflake Crystal
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        const c = Math.cos(a), s = Math.sin(a);
        L(0, 0, c * 0.88, s * 0.88);
        const mx = c * 0.54, my = s * 0.54;
        const px = -s * 0.24, py = c * 0.24;
        L(mx, my, mx + c * 0.22 + px, my + s * 0.22 + py);
        L(mx, my, mx + c * 0.22 - px, my + s * 0.22 - py);
      }
      break;
    }
    case 29: {
      // LIETUS MĀTE — Cloud Arch & Rhythmic Slanted Rain-Drops
      C(-0.34, -0.44, 0.32, Math.PI * 0.9, Math.PI * 1.9);
      C(0.08, -0.52, 0.36, Math.PI * 1.05, Math.PI * 2.05);
      C(0.46, -0.38, 0.26, Math.PI * 1.2, Math.PI * 0.1);
      L(-0.68, -0.14, 0.72, -0.14);
      for (const rx of [-0.54, -0.18, 0.18, 0.54]) {
        L(rx, 0.10, rx - 0.18, 0.82);
      }
      break;
    }
    case 30: {
      // MIGLAS MĀTE — Drifting Interlaced Mist Veils
      for (const oy of [-0.54, 0.0, 0.54]) {
        L(-0.84, oy, 0.42, oy);
        C(0.42, oy - 0.14, 0.14, Math.PI * 0.5, Math.PI * 1.75);
        L(-0.42, oy + 0.24, 0.84, oy + 0.24);
      }
      break;
    }
    case 31: {
      // CEĻA MĀTE — Crossroads Compass & Wayfarer Arrows
      D(0, 0, 0.42);
      L(0, -0.90, 0, 0.90);
      L(-0.90, 0, 0.90, 0);
      L(0, -0.90, -0.22, -0.66); L(0, -0.90, 0.22, -0.66);
      L(0, 0.90, -0.22, 0.66); L(0, 0.90, 0.22, 0.66);
      L(-0.90, 0, -0.66, -0.22); L(-0.90, 0, -0.66, 0.22);
      L(0.90, 0, 0.66, -0.22); L(0.90, 0, 0.66, 0.22);
      break;
    }
    case 32: {
      // LAUKA MĀTE — Furrowed Field Diamond & Center Grain
      D(0, 0, 0.86);
      L(-0.43, -0.43, 0.43, 0.43);
      L(-0.43, 0.43, 0.43, -0.43);
      L(-0.64, -0.22, 0.22, 0.64);
      L(-0.22, -0.64, 0.64, 0.22);
      break;
    }
    case 33: {
      // DĀRZA MĀTE — Enclosed Four-Petal Sanctuary Blossom
      POLY([[-0.76, -0.76], [0.76, -0.76], [0.76, 0.76], [-0.76, 0.76]]);
      C(0, -0.34, 0.28);
      C(0, 0.34, 0.28);
      C(-0.34, 0, 0.28);
      C(0.34, 0, 0.28);
      break;
    }
    case 34: {
      // PIRTS MĀTE — Sacred Steam Hearth Dome & Rising Vapor Waves
      C(0, 0.62, 0.74, Math.PI, 0);
      L(-0.84, 0.62, 0.84, 0.62);
      for (const sx of [-0.38, 0, 0.38]) {
        L(sx, 0.08, sx - 0.14, -0.24);
        L(sx - 0.14, -0.24, sx + 0.14, -0.56);
        L(sx + 0.14, -0.56, sx, -0.88);
      }
      break;
    }
    case 35: {
      // SĒTAS MĀTE — Protective Homestead Roof & Threshold
      POLY([[-0.84, -0.06], [0, -0.84], [0.84, -0.06]], false);
      POLY([[-0.64, -0.06], [-0.64, 0.82], [0.64, 0.82], [0.64, -0.06]], false);
      D(0, 0.36, 0.28);
      break;
    }
    case 36: {
      // MĀJAS KUNGS — Twin Crossed Roof Horseheads (Jumta Zirgi)
      L(-0.78, 0.84, 0.38, -0.84);
      L(0.78, 0.84, -0.38, -0.84);
      L(-0.38, -0.84, -0.78, -0.64);
      L(0.38, -0.84, 0.78, -0.64);
      L(-0.56, 0.42, 0.56, 0.42);
      L(0, 0.04, 0, 0.84);
      break;
    }
    case 37: {
      // CEROKLIS — Three Bound Wheat Stalks
      L(0, -0.88, 0, 0.88);
      L(-0.52, -0.74, -0.18, 0.88);
      L(0.52, -0.74, 0.18, 0.88);
      L(-0.46, 0.20, 0.46, 0.20);
      for (const y of [-0.62, -0.34]) {
        L(0, y, -0.24, y - 0.18);
        L(0, y, 0.24, y - 0.18);
      }
      break;
    }
    case 38: {
      // GAISA PŪĶIS — Winged Fiery Sky Serpent
      POLY([[-0.72, -0.64], [0, -0.86], [0.68, -0.36], [-0.68, 0.36], [0, 0.86], [0.72, 0.64]], false);
      L(-0.84, -0.12, -0.26, -0.44);
      L(0.84, 0.12, 0.26, 0.44);
      break;
    }
    case 39: {
      // LAUMA — Winged Weaver of Forest & Sky
      L(0, -0.84, 0, 0.84);
      POLY([[0, -0.16], [-0.82, -0.72], [-0.68, 0.16], [0, 0.22]]);
      POLY([[0, -0.16], [0.82, -0.72], [0.68, 0.16], [0, 0.22]]);
      L(0, 0.22, -0.48, 0.78);
      L(0, 0.22, 0.48, 0.78);
      break;
    }
    case 40: {
      // VIEDĀ RAGANA — Crescent Chalice & Wild Herb Branch
      C(0, -0.46, 0.46, 0.15, Math.PI - 0.15);
      L(0, 0.0, 0, 0.88);
      L(0, 0.48, -0.52, 0.12);
      L(0, 0.48, 0.52, 0.12);
      L(-0.42, 0.88, 0.42, 0.88);
      C(0, -0.64, 0.16);
      break;
    }
    case 41: {
      // LIETUVĒNA KRUSTS — Classic Latvian Five-Point Protective Star (Pentagram)
      const pts: [number, number][] = [];
      for (let k = 0; k < 5; k++) {
        const idx = (k * 2) % 5;
        const a = -Math.PI / 2 + (idx * Math.PI * 2) / 5;
        pts.push([Math.cos(a) * 0.88, Math.sin(a) * 0.88]);
      }
      POLY(pts, true);
      break;
    }
    case 42: {
      // SAULES MEITA — Radiant Solar Crown & Veil Diamond
      POLY([[-0.76, -0.12], [-0.52, -0.74], [-0.18, -0.26], [0, -0.86], [0.18, -0.26], [0.52, -0.74], [0.76, -0.12]], false);
      L(-0.76, -0.12, 0.76, -0.12);
      D(0, 0.42, 0.44);
      break;
    }
    case 43: {
      // DIEVA DĒLI — Twin Celestial Spears & Twin Stars
      L(-0.44, -0.72, -0.44, 0.86);
      L(0.44, -0.72, 0.44, 0.86);
      L(-0.44, -0.72, -0.68, -0.34); L(-0.44, -0.72, -0.20, -0.34);
      L(0.44, -0.72, 0.20, -0.34); L(0.44, -0.72, 0.68, -0.34);
      L(-0.44, 0.28, 0.44, 0.28);
      break;
    }
    case 44: {
      // MĒNESS MEITA — Twin Opposing Crescents Enclosing a Seed
      C(-0.44, 0, 0.56, -Math.PI * 0.42, Math.PI * 0.42);
      C(0.44, 0, 0.56, Math.PI * 0.58, Math.PI * 1.42);
      D(0, 0, 0.24);
      L(0, -0.84, 0, -0.46);
      L(0, 0.46, 0, 0.84);
      break;
    }
    case 45: {
      // PĒRKONA MĀTE — Resonant Circle Framed by Twin Lightning Bolts
      C(0, 0, 0.36);
      POLY([[-0.76, -0.84], [-0.46, -0.12], [-0.72, -0.12], [-0.42, 0.84]], false);
      POLY([[0.76, -0.84], [0.46, -0.12], [0.72, -0.12], [0.42, 0.84]], false);
      break;
    }
    case 46: {
      // BANGPŪTIS — Curling Baltic Storm Wave Crest
      C(-0.14, -0.12, 0.56, Math.PI * 0.85, Math.PI * 2.15);
      C(-0.04, -0.12, 0.28, Math.PI * 1.0, Math.PI * 2.35);
      L(-0.86, 0.46, 0.86, 0.46);
      L(-0.62, 0.78, 0.62, 0.78);
      break;
    }
    case 47: {
      // VĒTRAS MĀTE — Counter-Rotating Wind Chevrons
      for (let k = 0; k < 3; k++) {
        const y = -0.58 + k * 0.58;
        L(-0.82, y - 0.16, 0.0, y + 0.18);
        L(0.0, y + 0.18, 0.82, y - 0.16);
      }
      L(0, -0.86, 0, 0.86);
      break;
    }
    case 48: {
      // AKMENS MĀTE — Stepped Megalithic Cairn
      POLY([[-0.84, 0.80], [-0.62, 0.28], [0.62, 0.28], [0.84, 0.80]]);
      POLY([[-0.56, 0.28], [-0.36, -0.26], [0.36, -0.26], [0.56, 0.28]]);
      POLY([[-0.30, -0.26], [0, -0.82], [0.30, -0.26]]);
      break;
    }
    case 49: {
      // SMILŠU MĀTE — Sifting Dune Hourglass & Horizon
      POLY([[-0.66, -0.78], [0.66, -0.78], [0, 0], [0.66, 0.78], [-0.66, 0.78], [0, 0]]);
      L(-0.84, 0.0, -0.34, 0.0);
      L(0.34, 0.0, 0.84, 0.0);
      break;
    }
    case 50: {
      // KAPU MĀTE — Sacred Ancestral Mound & Eternal Cross-Tree
      C(0, 0.78, 0.76, Math.PI, 0);
      L(-0.84, 0.78, 0.84, 0.78);
      L(0, 0.02, 0, -0.86);
      L(-0.42, -0.48, 0.42, -0.48);
      L(-0.26, -0.22, 0.26, -0.22);
      break;
    }
    case 51: {
      // KRŪMU MĀTE — Wild Thicket Crown & Berries
      L(0, 0.84, -0.64, -0.52);
      L(0, 0.84, 0, -0.82);
      L(0, 0.84, 0.64, -0.52);
      C(-0.64, -0.64, 0.14);
      C(0, -0.82, 0.14);
      C(0.64, -0.64, 0.14);
      L(-0.52, 0.84, 0.52, 0.84);
      break;
    }
    case 52: {
      // PĻAVAS MĀTE — Three Blooming Meadow Wildflowers
      L(-0.78, 0.82, 0.78, 0.82);
      for (const [bx, topY] of [[-0.50, -0.42], [0, -0.78], [0.50, -0.42]] as const) {
        L(bx, 0.82, bx, topY);
        D(bx, topY, 0.20);
      }
      break;
    }
    case 53: {
      // BITES MĀTE — Sacred Honeycomb Hexagon & Wings
      const hex: [number, number][] = [];
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3 - Math.PI / 6;
        hex.push([Math.cos(a) * 0.68, Math.sin(a) * 0.68]);
      }
      POLY(hex, true);
      C(0, 0, 0.24);
      L(-0.68, 0, -0.92, -0.34);
      L(0.68, 0, 0.92, -0.34);
      break;
    }
    case 54: {
      // PUTNU MĀTE — Spreading Sacred Bird in Flight
      POLY([[-0.90, -0.34], [-0.42, -0.66], [0, -0.18], [0.42, -0.66], [0.90, -0.34]], false);
      L(-0.64, -0.18, 0, 0.24);
      L(0.64, -0.18, 0, 0.24);
      L(0, -0.68, 0, 0.78);
      L(0, 0.78, -0.34, 0.50);
      L(0, 0.78, 0.34, 0.50);
      break;
    }
    case 55: {
      // LOPU MĀTE — Horned Chalice of Sustenance
      C(0, -0.36, 0.62, 0.25, Math.PI - 0.25);
      L(-0.56, -0.20, -0.82, -0.78);
      L(0.56, -0.20, 0.82, -0.78);
      L(0, 0.26, 0, 0.86);
      L(-0.46, 0.86, 0.46, 0.86);
      break;
    }
    case 56: {
      // MAIZES MĀTE — Rye Loaf Oval with Protective Cross
      C(0, 0, 0.72);
      L(-0.56, 0, 0.56, 0);
      L(0, -0.56, 0, 0.56);
      L(-0.26, -0.26, 0.26, 0.26);
      L(-0.26, 0.26, 0.26, -0.26);
      break;
    }
    case 57: {
      // MIEGA MĀTE — Dreaming Eye Arch & Floating Sleep Moon
      C(0, -0.42, 0.72, Math.PI * 0.2, Math.PI * 0.8);
      C(0, 0.42, 0.72, Math.PI * 1.2, Math.PI * 1.8);
      C(0, 0, 0.22);
      L(-0.44, 0.42, -0.54, 0.74);
      L(0, 0.52, 0, 0.84);
      L(0.44, 0.42, 0.54, 0.74);
      break;
    }
    case 58: {
      // DZIESMAS MĀTE — Baltic Kokle Harp with 5 Strings
      POLY([[-0.42, 0.84], [-0.74, -0.46], [0.74, -0.84], [0.42, 0.84]]);
      for (const sx of [-0.36, -0.18, 0, 0.18, 0.36]) {
        L(sx, 0.76, sx * 1.15, -0.54 - sx * 0.24);
      }
      break;
    }
    case 59: {
      // LAIKA MĀTE — Eternal Woven Lemniscate & Vertical Axis
      C(-0.40, 0, 0.40);
      C(0.40, 0, 0.40);
      L(0, -0.88, 0, 0.88);
      L(-0.26, -0.68, 0.26, -0.68);
      L(-0.26, 0.68, 0.26, 0.68);
      break;
    }
    case 60: {
      // DEBESU KALĒJS — Heavenly Blacksmith Anvil & Star Spark
      L(-0.82, 0.22, 0.82, 0.22);
      POLY([[-0.62, 0.22], [-0.38, 0.80], [0.38, 0.80], [0.62, 0.22]]);
      L(0, -0.88, 0, -0.12);
      L(-0.42, -0.50, 0.42, -0.50);
      L(-0.28, -0.78, 0.28, -0.22);
      L(0.28, -0.78, -0.28, -0.22);
      break;
    }
    case 61: {
      // LAIMAS KRUSTS — Diagonal Lattice Cross of Sacred Balance
      L(-0.82, -0.82, 0.82, 0.82);
      L(-0.82, 0.82, 0.82, -0.82);
      D(0, 0, 0.56);
      D(0, 0, 0.24);
      break;
    }
    case 62: {
      // ZVAIGZNES MĀTE — Seven-Star Sietiņš Crown
      const stars: [number, number][] = [
        [0, -0.72], [-0.56, -0.34], [0.56, -0.34],
        [0, 0.0], [-0.62, 0.42], [0.62, 0.42], [0, 0.78],
      ];
      for (const [sx, sy] of stars) {
        L(sx - 0.14, sy, sx + 0.14, sy);
        L(sx, sy - 0.14, sx, sy + 0.14);
      }
      L(-0.56, -0.34, 0, -0.72); L(0, -0.72, 0.56, -0.34);
      L(-0.62, 0.42, 0, 0.78); L(0, 0.78, 0.62, 0.42);
      break;
    }
    default: {
      // ZEMES RŪĶIS — Underground Earth Crystal & Lantern
      POLY([[0, -0.88], [0.52, -0.22], [0.36, 0.82], [-0.36, 0.82], [-0.52, -0.22]]);
      L(-0.52, -0.22, 0.52, -0.22);
      L(0, -0.88, 0, 0.82);
      L(-0.78, 0.22, -0.44, 0.22);
      L(0.44, 0.22, 0.78, 0.22);
      break;
    }
  }
  ctx.stroke();
}
