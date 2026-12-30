/**
 * Zero-dependency 100% offline ISO/IEC 18004 QR Code encoder (Model 2, Byte mode, EC Level M).
 * Supports Versions 1–6 (up to 106 UTF-8 bytes) — ideal for instant LAN URL phone pairing!
 */

interface VersionSpec {
  ver: number;
  size: number;
  dataBytes: number;
  ecPerBlock: number;
  blocks: number;
  align: number[];
}

// ISO/IEC 18004 Table 9 — Error Correction Level M (Versions 1..6)
const SPECS: VersionSpec[] = [
  { ver: 1, size: 21, dataBytes: 16, ecPerBlock: 10, blocks: 1, align: [] },
  { ver: 2, size: 25, dataBytes: 28, ecPerBlock: 16, blocks: 1, align: [6, 18] },
  { ver: 3, size: 29, dataBytes: 44, ecPerBlock: 26, blocks: 1, align: [6, 22] },
  { ver: 4, size: 33, dataBytes: 64, ecPerBlock: 18, blocks: 2, align: [6, 26] },
  { ver: 5, size: 37, dataBytes: 86, ecPerBlock: 24, blocks: 2, align: [6, 30] },
  { ver: 6, size: 41, dataBytes: 108, ecPerBlock: 16, blocks: 4, align: [6, 34] },
];

// GF(256) tables for QR Reed-Solomon (primitive polynomial 0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGenerator(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function formatBitsM(maskId: number): number {
  // EC Level M indicator = 00
  const data = (0 << 3) | (maskId & 7);
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function maskCond(maskId: number, r: number, c: number): boolean {
  switch (maskId) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penaltyScore(grid: Uint8Array, size: number): number {
  let score = 0;
  // Rule 1: horizontal & vertical runs >= 5
  for (let r = 0; r < size; r++) {
    let runC = 1;
    let runR = 1;
    for (let c = 1; c < size; c++) {
      if (grid[r * size + c] === grid[r * size + c - 1]) {
        runC++;
      } else {
        if (runC >= 5) score += 3 + (runC - 5);
        runC = 1;
      }
      if (grid[c * size + r] === grid[(c - 1) * size + r]) {
        runR++;
      } else {
        if (runR >= 5) score += 3 + (runR - 5);
        runR = 1;
      }
    }
    if (runC >= 5) score += 3 + (runC - 5);
    if (runR >= 5) score += 3 + (runR - 5);
  }
  // Rule 2: 2x2 same-color blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = grid[r * size + c];
      if (v === grid[r * size + c + 1] && v === grid[(r + 1) * size + c] && v === grid[(r + 1) * size + c + 1]) {
        score += 3;
      }
    }
  }
  // Rule 4: dark module balance
  let dark = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i]) dark++;
  const pct = (dark * 100) / grid.length;
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export interface QrMatrix {
  size: number;
  modules: Uint8Array; // 1 = dark, 0 = light (row-major)
}

export function encodeQr(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const spec = SPECS.find((s) => bytes.length <= s.dataBytes - 2);
  if (!spec) {
    throw new Error(`QR payload too long (${bytes.length} bytes, max 106)`);
  }

  // 1. Build bit stream: Byte mode (0100) + 8-bit length + payload + terminator + pad bytes
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = spec.dataBytes * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.dataBytes);
  for (let i = 0; i < bits.length / 8; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    data[i] = v;
  }
  const pads = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < spec.dataBytes; i++, p ^= 1) {
    data[i] = pads[p];
  }

  // 2. Split into equal RS blocks & interleave data + EC codewords
  const blockDataLen = spec.dataBytes / spec.blocks;
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = data.subarray(b * blockDataLen, (b + 1) * blockDataLen);
    dataBlocks.push(slice);
    ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
  }

  const codewords: number[] = [];
  for (let i = 0; i < blockDataLen; i++) {
    for (let b = 0; b < spec.blocks; b++) codewords.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) codewords.push(ecBlocks[b][i]);
  }

  // 3. Place function patterns (finders, separators, timing, alignment, format reserve)
  const N = spec.size;
  const base = new Uint8Array(N * N);
  const isFunc = new Uint8Array(N * N);

  const setFn = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= N || c >= N) return;
    base[r * N + c] = dark ? 1 : 0;
    isFunc[r * N + c] = 1;
  };

  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inside &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFn(r0 + dr, c0 + dc, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, N - 7);
  drawFinder(N - 7, 0);

  // Timing patterns
  for (let i = 8; i < N - 8; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  // Alignment patterns (skipping finder overlaps)
  for (const ar of spec.align) {
    for (const ac of spec.align) {
      if (isFunc[ar * N + ac]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFn(ar + dr, ac + dc, dark);
        }
      }
    }
  }

  // Reserve format areas + fixed dark module
  for (let i = 0; i <= 8; i++) {
    if (!isFunc[8 * N + i]) setFn(8, i, false);
    if (!isFunc[i * N + 8]) setFn(i, 8, false);
  }
  for (let i = N - 8; i < N; i++) {
    setFn(8, i, false);
    setFn(i, 8, false);
  }
  setFn(N - 8, 8, true);

  // 4. Zig-zag data placement
  let bitIdx = 0;
  const totalDataBits = codewords.length * 8;
  let upward = true;
  for (let right = N - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < N; step++) {
      const r = upward ? N - 1 - step : step;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunc[r * N + c]) continue;
        let bit = 0;
        if (bitIdx < totalDataBits) {
          bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
        }
        base[r * N + c] = bit;
        bitIdx++;
      }
    }
    upward = !upward;
  }

  // 5. Evaluate all 8 masks and pick the lowest-penalty scannable matrix
  let bestMask = 0;
  let bestScore = Infinity;
  let bestGrid = new Uint8Array(N * N);

  const writeFormat = (grid: Uint8Array, maskId: number) => {
    const fmt = formatBitsM(maskId);
    const bit = (i: number) => (fmt >> i) & 1;
    // Copy 1 around top-left finder
    for (let i = 0; i <= 5; i++) grid[8 * N + i] = bit(14 - i);
    grid[8 * N + 7] = bit(8);
    grid[8 * N + 8] = bit(7);
    grid[7 * N + 8] = bit(6);
    for (let i = 0; i <= 5; i++) grid[(5 - i) * N + 8] = bit(5 - i);
    // Copy 2 along bottom-left (bits 14..8 bottom-to-top) and top-right (bits 7..0 left-to-right)
    for (let i = 0; i <= 6; i++) grid[(N - 1 - i) * N + 8] = bit(14 - i);
    grid[(N - 8) * N + 8] = 1;
    for (let i = 0; i <= 7; i++) grid[8 * N + (N - 8 + i)] = bit(7 - i);
  };

  for (let m = 0; m < 8; m++) {
    const cand = new Uint8Array(base);
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (!isFunc[r * N + c] && maskCond(m, r, c)) {
          cand[r * N + c] ^= 1;
        }
      }
    }
    writeFormat(cand, m);
    const s = penaltyScore(cand, N);
    if (s < bestScore) {
      bestScore = s;
      bestMask = m;
      bestGrid = cand;
    }
  }
  void bestMask;
  return { size: N, modules: bestGrid };
}
