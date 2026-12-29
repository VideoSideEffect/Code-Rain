import { DEITY_COUNT, ELDER_FUTHARK_RUNES, drawLatvianDeityGlyph } from "./latvianDeities";
import { SPIRITUAL_MANTRAS_1111 } from "./mantras1111";

/**
 * 8-Band Expressive Old Latvian Print ("Vecā druka") + 64 Custom Ancient Latvian Deity
 * Emblems (Bold & Filigree) + 24 Elder Futhark Runes High-Resolution Phosphor Atlas.
 *
 * 6 Gothic / Old-Print Text Bands (96 slots each = 6 rows x 16 cols):
 *   Band 0 (rows  0.. 5): UnifrakturMaguntia  — Classic 19th-century Latvian Gothic Fraktur
 *   Band 1 (rows  6..11): UnifrakturCook 700  — Bold sharp traditional Fraktur
 *   Band 2 (rows 12..17): Pirata One          — Tall dramatic carved Blackletter
 *   Band 3 (rows 18..23): Grenze Gotisch 700  — Sculpted Baltic Gothic (native LV)
 *   Band 4 (rows 24..29): Texturina 700       — Authentic Gutenberg medieval Textura
 *   Band 5 (rows 30..35): MedievalSharp / Germania One — Calligraphic Old Print
 *
 * Band 6 (rows 36..41, slots 576..671): Bold Sacred Deities & Runes
 *   0..63 : All 64 Custom-Forged Ancient Latvian Deity Emblems (bold phosphor)
 *   64..87: 24 Elder Futhark Runes (Noto Sans Runic)
 *   88..95: 8 Principal Cosmic Deities (double-glow)
 *
 * Band 7 (rows 42..47, slots 672..767): Filigree Sacred Deities & Glow Runes
 *   0..63 : All 64 Ancient Latvian Deity Emblems (delicate etched filigree)
 *   64..87: 24 Double-Glow Elder Futhark Runes
 *   88..95: 8 Mythological Mothers (filigree double-glow)
 */
export const BAND_GLYPHS = 96;
export const TEXT_BANDS = 6;
export const TOTAL_BANDS = 8; // 6 Gothic text bands + 2 Sacred Deity & Rune bands
export const ATLAS_COLS = 16;
export const ATLAS_ROWS = (BAND_GLYPHS / ATLAS_COLS) * TOTAL_BANDS; // 48 rows (3840px)
export const RANDOM_GLYPHS = 95;

const CELL_W = 64;
const CELL_H = 80;

const DIGITS = "0123456789"; // slots 1..10
const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"; // slots 11..36
const UPPER_LV = "ĀČĒĢĪĶĻŅŠŪŽ"; // slots 37..47
const LOWER = "abcdefghijklmnopqrstuvwxyz"; // slots 48..73
const LOWER_LV = "āčēģīķļņšūž"; // slots 74..84
const PUNCT = ".,-!?:;'\"…·"; // slots 85..95

const SLOT_CHAR: (string | null)[] = new Array(BAND_GLYPHS).fill(null);
const CHAR_INDEX = new Map<string, number>();

const register = (str: string, startSlot: number) => {
  const arr = Array.from(str);
  for (let i = 0; i < arr.length && startSlot + i < BAND_GLYPHS; i++) {
    const slot = startSlot + i;
    SLOT_CHAR[slot] = arr[i];
    CHAR_INDEX.set(arr[i], slot);
  }
};

register(DIGITS, 1);
register(UPPER, 11);
register(UPPER_LV, 37);
register(LOWER, 48);
register(LOWER_LV, 74);
register(PUNCT, 85);
// Map em-dash and Latvian quotes seamlessly
CHAR_INDEX.set("—", CHAR_INDEX.get("-")!);
CHAR_INDEX.set("–", CHAR_INDEX.get("-")!);
CHAR_INDEX.set("„", CHAR_INDEX.get('"')!);
CHAR_INDEX.set("”", CHAR_INDEX.get('"')!);
CHAR_INDEX.set("’", CHAR_INDEX.get("'")!);

type DiacriticKind = "macron" | "caron" | "cedilla";
const LV_DECOMPOSE: Record<string, { base: string; kind: DiacriticKind; upper: boolean }> = {
  Ā: { base: "A", kind: "macron", upper: true },
  Ē: { base: "E", kind: "macron", upper: true },
  Ī: { base: "I", kind: "macron", upper: true },
  Ū: { base: "U", kind: "macron", upper: true },
  Č: { base: "C", kind: "caron", upper: true },
  Š: { base: "S", kind: "caron", upper: true },
  Ž: { base: "Z", kind: "caron", upper: true },
  Ģ: { base: "G", kind: "cedilla", upper: true },
  Ķ: { base: "K", kind: "cedilla", upper: true },
  Ļ: { base: "L", kind: "cedilla", upper: true },
  Ņ: { base: "N", kind: "cedilla", upper: true },
  ā: { base: "a", kind: "macron", upper: false },
  ē: { base: "e", kind: "macron", upper: false },
  ī: { base: "i", kind: "macron", upper: false },
  ū: { base: "u", kind: "macron", upper: false },
  č: { base: "c", kind: "caron", upper: false },
  š: { base: "s", kind: "caron", upper: false },
  ž: { base: "z", kind: "caron", upper: false },
  ģ: { base: "g", kind: "cedilla", upper: false },
  ķ: { base: "k", kind: "cedilla", upper: false },
  ļ: { base: "l", kind: "cedilla", upper: false },
  ņ: { base: "n", kind: "cedilla", upper: false },
};

const TEXT_BAND_CONFIG = [
  // Band 0: Authentic 19th-century Latvian Gothic Fraktur
  { css: "400 58px 'UnifrakturMaguntia', serif", yOff: 5, synthLv: true },
  // Band 1: Bold sharp traditional Fraktur
  { css: "700 56px 'UnifrakturCook', serif", yOff: 5, synthLv: true },
  // Band 2: Dramatic tall Gothic Blackletter
  { css: "400 60px 'Pirata One', serif", yOff: 5, synthLv: true },
  // Band 3: Sculpted Baltic Gothic Blackletter (native Latin-Ext)
  { css: "700 58px 'Grenze Gotisch', serif", yOff: 4, synthLv: false },
  // Band 4: Medieval Gutenberg Textura
  { css: "700 54px 'Texturina', serif", yOff: 4, synthLv: false },
  // Band 5: Carved Old Print Calligraphic Gothic
  { css: "400 54px 'MedievalSharp', 'Germania One', serif", yOff: 4, synthLv: true },
];

/** Draws a matching calligraphic Gothic diacritic (macron / caron / cedilla) on Fraktur letters. */
function drawGothicDiacritic(
  ctx: CanvasRenderingContext2D,
  kind: DiacriticKind,
  upper: boolean,
  cx: number,
  cy: number,
  isI: boolean,
) {
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.98)";
  ctx.fillStyle = "rgba(255,255,255,0.98)";
  ctx.lineWidth = 3.2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (kind === "macron") {
    const y = cy + (upper ? -26 : isI ? -22 : -18);
    // Diamond-tipped Gothic macron bar
    ctx.beginPath();
    ctx.moveTo(cx - 12, y + 1);
    ctx.lineTo(cx, y - 2.2);
    ctx.lineTo(cx + 12, y + 1);
    ctx.lineTo(cx, y + 2.8);
    ctx.closePath();
    ctx.fill();
  } else if (kind === "caron") {
    const y = cy + (upper ? -28 : -19);
    ctx.beginPath();
    ctx.moveTo(cx - 10, y - 4);
    ctx.lineTo(cx, y + 4);
    ctx.lineTo(cx + 10, y - 4);
    ctx.stroke();
  } else {
    // Gothic cedilla comma below (or above lowercase 'ģ')
    if (isI) {
      // Used here as flag for lowercase 'ģ' whose comma sits cleanly on top in Latvian typography
      const y = cy - 20;
      ctx.beginPath();
      ctx.arc(cx + 1, y, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx + 2, y);
      ctx.quadraticCurveTo(cx + 1, y + 6, cx - 3, y + 8);
      ctx.stroke();
    } else {
      const y = cy + (upper ? 27 : 25);
      ctx.beginPath();
      ctx.moveTo(cx + 1, y - 2);
      ctx.quadraticCurveTo(cx + 2, y + 5, cx - 4, y + 8);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function buildGlyphAtlas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = ATLAS_COLS * CELL_W;
  canvas.height = ATLAS_ROWS * CELL_H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // ── Bands 0..5: 6 Expressive Old Latvian Print / Gothic Fraktur Fonts ──
  for (let band = 0; band < TEXT_BANDS; band++) {
    const cfg = TEXT_BAND_CONFIG[band];
    const baseIndex = band * BAND_GLYPHS;

    for (let slot = 1; slot < BAND_GLYPHS; slot++) {
      const ch = SLOT_CHAR[slot];
      if (!ch) continue;
      const idx = baseIndex + slot;
      const cx = (idx % ATLAS_COLS) * CELL_W + CELL_W * 0.5;
      const cy = Math.floor(idx / ATLAS_COLS) * CELL_H + CELL_H * 0.5;

      const dec = cfg.synthLv ? LV_DECOMPOSE[ch] : undefined;
      const drawCh = dec ? (dec.base === "i" ? "ı" : dec.base) : ch;
      const safeDrawCh = drawCh === "ı" ? "i" : drawCh;

      ctx.save();
      ctx.font = cfg.css;
      // Soft CRT phosphor edge bloom
      ctx.shadowColor = "rgba(255,255,255,0.52)";
      ctx.shadowBlur = 5.0;
      ctx.fillStyle = "rgba(255,255,255,0.42)";
      ctx.fillText(safeDrawCh, cx, cy + cfg.yOff);
      // Crisp electron-beam Gothic core
      ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255,255,255,0.98)";
      ctx.fillText(safeDrawCh, cx, cy + cfg.yOff);

      if (dec) {
        drawGothicDiacritic(
          ctx,
          dec.kind,
          dec.upper,
          cx,
          cy + cfg.yOff,
          dec.base === "i" || (ch === "ģ"),
        );
      }
      ctx.restore();
    }
  }

  // ── Bands 6 & 7: All 64 Custom Ancient Latvian Deity Emblems (Bold & Filigree) + 24 Elder Futhark Runes ──
  const PRINCIPAL_HIGHLIGHTS = [0, 1, 2, 3, 4, 5, 6, 21];
  const MYTH_HIGHLIGHTS = [24, 25, 28, 41, 58, 59, 60, 62];

  for (let bandOffset = 0; bandOffset < 2; bandOffset++) {
    const isFiligreeBand = bandOffset === 1;
    const sacredBase = (TEXT_BANDS + bandOffset) * BAND_GLYPHS;
    for (let slot = 0; slot < BAND_GLYPHS; slot++) {
      const idx = sacredBase + slot;
      const cx = (idx % ATLAS_COLS) * CELL_W + CELL_W * 0.5;
      const cy = Math.floor(idx / ATLAS_COLS) * CELL_H + CELL_H * 0.5;
      const r = Math.min(CELL_W, CELL_H) * 0.40;

      if (slot < DEITY_COUNT) {
        const strokeW = isFiligreeBand ? 2.3 : 3.5;
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = "rgba(255,255,255,0.24)";
        ctx.lineWidth = strokeW * 2.3;
        drawLatvianDeityGlyph(ctx, slot, cx, cy, r);
        ctx.strokeStyle = "rgba(255,255,255,0.98)";
        ctx.lineWidth = strokeW;
        drawLatvianDeityGlyph(ctx, slot, cx, cy, r);
        ctx.restore();
      } else if (slot < DEITY_COUNT + ELDER_FUTHARK_RUNES.length) {
        const rune = ELDER_FUTHARK_RUNES[slot - DEITY_COUNT];
        ctx.save();
        ctx.font = "400 56px 'Noto Sans Runic', serif";
        ctx.shadowColor = "rgba(255,255,255,0.6)";
        ctx.shadowBlur = isFiligreeBand ? 7.5 : 4.5;
        ctx.fillStyle = "rgba(255,255,255,0.48)";
        ctx.fillText(rune, cx, cy + 3);
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(255,255,255,0.98)";
        ctx.fillText(rune, cx, cy + 3);
        ctx.restore();
      } else {
        const hIdx = slot - (DEITY_COUNT + ELDER_FUTHARK_RUNES.length);
        const deityId = isFiligreeBand
          ? MYTH_HIGHLIGHTS[hIdx % MYTH_HIGHLIGHTS.length]
          : PRINCIPAL_HIGHLIGHTS[hIdx % PRINCIPAL_HIGHLIGHTS.length];
        const strokeW = isFiligreeBand ? 2.6 : 4.0;
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.strokeStyle = "rgba(255,255,255,0.34)";
        ctx.lineWidth = strokeW * 2.6;
        drawLatvianDeityGlyph(ctx, deityId, cx, cy, r);
        ctx.strokeStyle = "rgba(255,255,255,1.0)";
        ctx.lineWidth = strokeW;
        drawLatvianDeityGlyph(ctx, deityId, cx, cy, r);
        ctx.restore();
      }
    }
  }

  return canvas;
}

/** Ensures all-caps inputs convert to graceful Sentence Case for authentic Gothic Fraktur readability. */
function toGothicSentenceCase(line: string): string {
  const letters = line.replace(/[^A-Za-zĀČĒĢĪĶĻŅŠŪŽāčēģīķļņšūž]/g, "");
  const isAllUpper = letters.length > 1 && letters === letters.toLocaleUpperCase("lv");
  if (!isAllUpper) return line;
  const lower = line.toLocaleLowerCase("lv");
  return lower.replace(/(^|[.!?—–-]\s+)([a-zāčēģīķļņšūž])/gu, (_, p1: string, p2: string) => p1 + p2.toLocaleUpperCase("lv"));
}

export const MANTRA_W = 64;
export const MANTRA_H = 1200;

/** Encodes custom mantras + all 1,111 modern Latvian spiritual blessings into an R8 texture (slots 0..95). */
export function encodeMantras(text: string, include1111 = true): { data: Uint8Array; count: number } {
  const customLines = text
    .split("\n")
    .map((l) => l.trim().normalize("NFC"))
    .filter(Boolean);

  const combined = include1111
    ? [...customLines, ...SPIRITUAL_MANTRAS_1111].slice(0, MANTRA_H)
    : customLines.slice(0, MANTRA_H);

  const data = new Uint8Array(MANTRA_W * MANTRA_H);
  combined.forEach((rawLine, row) => {
    const formatted = toGothicSentenceCase(rawLine);
    const chars = Array.from(formatted).slice(0, MANTRA_W - 1);
    data[row * MANTRA_W] = chars.length;
    chars.forEach((ch, i) => {
      data[row * MANTRA_W + 1 + i] = CHAR_INDEX.get(ch) ?? CHAR_INDEX.get(ch.toLocaleLowerCase("lv")) ?? 0;
    });
  });
  return { data, count: combined.length };
}
