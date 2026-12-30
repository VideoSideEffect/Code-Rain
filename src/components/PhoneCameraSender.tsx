import { useCallback, useEffect, useRef, useState } from "react";
import type { Telemetry } from "../engine/engine";
import type { FacingMode } from "../engine/settings";
import { Button } from "./controls";
import { cn } from "../utils/cn";

type QualityPreset = "safe8h" | "balanced" | "hd";

const PRESETS: Record<QualityPreset, { label: string; w: number; h: number; intervalMs: number; quality: number }> = {
  safe8h: { label: "480p · 12 FPS (8h Cool)", w: 480, h: 270, intervalMs: 82, quality: 0.68 },
  balanced: { label: "540p · 16 FPS (Balanced)", w: 540, h: 304, intervalMs: 62, quality: 0.72 },
  hd: { label: "640p · 20 FPS (High)", w: 640, h: 360, intervalMs: 50, quality: 0.76 },
};

// Lightweight world-space angular accumulator on the phone viewfinder for Polycam-style AR mesh feedback
const AR_COLS = 72;
const AR_ROWS = 32;
const AR_EL_MIN = -1.05;
const AR_EL_MAX = 1.05;

function fmtUptime(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function wrapAngle(a: number) {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Works on BOTH HTTPS and plain HTTP LAN pages (where navigator.clipboard is undefined!). */
function copyTextReliable(text: string): boolean {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      void navigator.clipboard.writeText(text).catch(() => {});
      return true;
    }
  } catch {
    /* fallback below */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Converts browser DeviceOrientation (alpha, beta, gamma in degrees) into camera-look
 * Euler angles (yaw, pitch, roll in radians) suitable for holding the phone upright or landscape
 * while filming a room.
 */
function deviceOrientationToCameraPose(alphaDeg: number, betaDeg: number, gammaDeg: number) {
  const deg = Math.PI / 180;
  const a = alphaDeg * deg;
  const b = betaDeg * deg;
  const g = gammaDeg * deg;

  // Z-X'-Y'' rotation matrix from device frame to earth frame
  const ca = Math.cos(a), sa = Math.sin(a);
  const cb = Math.cos(b), sb = Math.sin(b);
  const cg = Math.cos(g), sg = Math.sin(g);

  // Rear camera points along device -Z; transform (0, 0, -1) into world frame
  const fx = -(ca * sg + sa * sb * cg);
  const fy = -(sa * sg - ca * sb * cg);
  const fz = -(cb * cg);

  // Convert to Y-up room look angles (yaw around vertical Z_earth, pitch from horizon)
  const yaw = Math.atan2(fx, fy);
  const pitch = Math.asin(clamp(fz, -1, 1));

  // Device +X axis in earth frame -> roll relative to horizon
  const rx = ca * cg - sa * sb * sg;
  const ry = sa * cg + ca * sb * sg;
  const rz = -cb * sg;
  const roll = Math.atan2(rz, Math.hypot(rx, ry));

  return { yaw, pitch, roll };
}

/**
 * Dedicated 8-Hour Hardened Phone Camera Transmitter + Polycam-Style 3D AR Room Scanner
 * (opened at https://<LAN-IP>:4443/?camera).
 * Streams live camera frames + real-time Gyroscope pose (yaw/pitch/roll) directly into
 * the CODE RAIN 3D console while rendering a live world-anchored 3D scan mesh overlay.
 */
export function PhoneCameraSender() {
  const [facing, setFacing] = useState<FacingMode>("environment");
  const [preset, setPreset] = useState<QualityPreset>("balanced");
  const [streaming, setStreaming] = useState(false);
  const [dimMode, setDimMode] = useState(false);
  const [meshOverlay, setMeshOverlay] = useState(true);
  const [wakeLocked, setWakeLocked] = useState(false);
  const [gyroActive, setGyroActive] = useState(false);
  const [gyroNeedsPrompt, setGyroNeedsPrompt] = useState(false);
  const [error, setError] = useState("");
  const [sentFps, setSentFps] = useState(0);
  const [uptimeSec, setUptimeSec] = useState(0);
  const [framesSent, setFramesSent] = useState(0);
  const [txStatus, setTxStatus] = useState<"idle" | "ok" | "stalled">("idle");
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [httpsPort, setHttpsPort] = useState<number>(4443);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const meshOnRef = useRef(true);
  meshOnRef.current = meshOverlay;

  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null);
  const startTimeRef = useRef(0);
  const fpsCounterRef = useRef({ count: 0, last: performance.now() });

  // Live IMU + visual-fallback pose ref
  const poseRef = useRef({
    valid: false,
    yaw: 0,
    pitch: 0,
    roll: 0,
    baseYaw: null as number | null,
    visYaw: 0,
    visPitch: 0,
  });

  // Persistent world-space AR scan grid on phone viewfinder
  const arRef = useRef({
    conf: new Float32Array(AR_COLS * AR_ROWS),
    edge: new Float32Array(AR_COLS * AR_ROWS),
    fresh: new Float32Array(AR_COLS * AR_ROWS),
    prevSmall: null as Float32Array | null,
    wasScanning: false,
  });

  const scanStateRef = useRef<string>("idle");
  scanStateRef.current = telemetry?.scan.state ?? "idle";

  const hasCameraApi = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  const isSecure = typeof window !== "undefined" && (window.isSecureContext || hasCameraApi);

  // Listen to live Console SSE telemetry & discover exact HTTPS port
  useEffect(() => {
    void fetch("/api/lan-info")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { httpsPort?: number | null } | null) => {
        if (d?.httpsPort) setHttpsPort(d.httpsPort);
      })
      .catch(() => {});

    const es = new EventSource("/api/events");
    es.addEventListener("telemetry", (ev) => {
      try {
        const tel = JSON.parse((ev as MessageEvent).data) as Telemetry;
        setTelemetry(tel);
      } catch {
        /* ignore */
      }
    });
    return () => es.close();
  }, []);

  // Reset local AR mesh accumulator whenever a new scan begins
  useEffect(() => {
    const st = telemetry?.scan.state;
    if (st === "scanning" && !arRef.current.wasScanning) {
      arRef.current.conf.fill(0);
      arRef.current.edge.fill(0);
      arRef.current.fresh.fill(0);
      poseRef.current.baseYaw = poseRef.current.valid ? poseRef.current.yaw : null;
      poseRef.current.visYaw = 0;
      poseRef.current.visPitch = 0;
    }
    arRef.current.wasScanning = st === "scanning";
  }, [telemetry?.scan.state]);

  // Detect iOS DeviceOrientation permission requirement & attach listener
  const enableGyro = useCallback(async () => {
    try {
      const DOE = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<"granted" | "denied">;
      };
      if (typeof DOE?.requestPermission === "function") {
        const res = await DOE.requestPermission();
        if (res !== "granted") {
          setGyroNeedsPrompt(true);
          return;
        }
      }
      setGyroNeedsPrompt(false);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const DOE = typeof DeviceOrientationEvent !== "undefined"
      ? (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> })
      : null;
    if (typeof DOE?.requestPermission === "function") {
      setGyroNeedsPrompt(true);
    }

    const onOrient = (e: DeviceOrientationEvent) => {
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      const p = deviceOrientationToCameraPose(e.alpha, e.beta, e.gamma);
      poseRef.current.yaw = p.yaw;
      poseRef.current.pitch = p.pitch;
      poseRef.current.roll = p.roll;
      poseRef.current.valid = true;
      if (poseRef.current.baseYaw === null) poseRef.current.baseYaw = p.yaw;
      setGyroActive(true);
      setGyroNeedsPrompt(false);
    };
    window.addEventListener("deviceorientation", onOrient);
    return () => window.removeEventListener("deviceorientation", onOrient);
  }, []);

  const sendAction = useCallback((action: string, extra?: Record<string, unknown>) => {
    void fetch("/api/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "action", payload: { action, ...extra } }),
    }).catch(() => {});
  }, []);

  const acquireWakeLock = useCallback(async () => {
    try {
      const wl = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      if (wl) {
        wakeRef.current = await wl.request("screen");
        setWakeLocked(true);
      }
    } catch {
      setWakeLocked(false);
    }
  }, []);

  const releaseWakeLock = useCallback(() => {
    void wakeRef.current?.release();
    wakeRef.current = null;
    setWakeLocked(false);
  }, []);

  const stopStream = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((tr) => {
      tr.onended = null;
      tr.stop();
    });
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    releaseWakeLock();
    setStreaming(false);
    setDimMode(false);
    setSentFps(0);
    setTxStatus("idle");
  }, [releaseWakeLock]);

  const startStream = useCallback(
    async (mode: FacingMode, qual: QualityPreset) => {
      stopStream();
      setError("");
      // Also request iOS gyroscope permission on the same user tap if needed!
      void enableGyro();
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            `Chrome bloķē kameru uz parastas HTTP adreses (${window.location.origin}). Seko 1. solim augstāk (15 sek chrome://flags) VAI uzstādi CA sertifikātu un atver https://${window.location.hostname}:${httpsPort}/cam`,
          );
        }
        const cfg = PRESETS[qual];
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: mode },
            width: { ideal: cfg.w * 2 },
            height: { ideal: cfg.h * 2 },
            frameRate: { ideal: 24 },
          },
        });
        streamRef.current = stream;
        const vid = videoRef.current!;
        vid.srcObject = stream;
        await vid.play();

        await acquireWakeLock();
        startTimeRef.current = Date.now();
        setUptimeSec(0);
        setFramesSent(0);
        setStreaming(true);

        // Auto-switch the projector console to Phone Wi-Fi input
        sendAction("usePhoneStream");

        const track = stream.getVideoTracks()[0];
        track.onended = () => {
          setTimeout(() => {
            if (streamRef.current) void startStream(mode, qual);
          }, 1500);
        };

        const snap = document.createElement("canvas");
        snap.width = cfg.w;
        snap.height = cfg.h;
        const ctx = snap.getContext("2d", { willReadFrequently: true })!;

        // Small analysis buffer for fast Sobel edge & optical-flow AR mesh building on phone
        const aw = 80;
        const ah = 45;
        const small = document.createElement("canvas");
        small.width = aw;
        small.height = ah;
        const sctx = small.getContext("2d", { willReadFrequently: true })!;
        const currLuma = new Float32Array(aw * ah);
        const edgeMap = new Float32Array(aw * ah);

        let inFlight = false;
        let inFlightSince = 0;
        let lastOkMs = performance.now();
        let consecutiveFails = 0;
        let lastFrameMs = performance.now();

        timerRef.current = window.setInterval(() => {
          const nowMs = performance.now();
          const dt = Math.min(0.2, Math.max(0.02, (nowMs - lastFrameMs) / 1000));
          lastFrameMs = nowMs;
          setUptimeSec(Math.floor((Date.now() - startTimeRef.current) / 1000));

          // Hard watchdog: never allow a stalled Wi-Fi POST to deadlock the transmitter!
          if (inFlight && nowMs - inFlightSince > 2200) {
            inFlight = false;
          }
          if (inFlight || vid.readyState < 2) return;
          inFlight = true;
          inFlightSince = nowMs;

          try {
            // Center-crop cover so portrait & landscape phone orientation never stretches the image!
            const vw = vid.videoWidth || snap.width;
            const vh = vid.videoHeight || snap.height;
            const srcAsp = vw / Math.max(1, vh);
            const dstAsp = snap.width / snap.height;
            let sx = 0, sy = 0, sw = vw, sh = vh;
            if (srcAsp > dstAsp) {
              sw = vh * dstAsp;
              sx = (vw - sw) * 0.5;
            } else if (srcAsp < dstAsp) {
              sh = vw / dstAsp;
              sy = (vh - sh) * 0.5;
            }
            ctx.drawImage(vid, sx, sy, sw, sh, 0, 0, snap.width, snap.height);

            // ── Polycam-Style Real-Time AR 3D Mesh Viewfinder Overlay ──
            const ov = overlayRef.current;
            if (ov) {
              const og = ov.getContext("2d")!;
              og.clearRect(0, 0, ov.width, ov.height);
              const isScanning = scanStateRef.current === "scanning";
              if (meshOnRef.current || isScanning) {
                sctx.drawImage(snap, 0, 0, aw, ah);
                const sd = sctx.getImageData(0, 0, aw, ah).data;
                for (let i = 0; i < aw * ah; i++) {
                  currLuma[i] = (sd[i * 4] * 0.299 + sd[i * 4 + 1] * 0.587 + sd[i * 4 + 2] * 0.114) / 255;
                }
                edgeMap.fill(0);
                for (let y = 1; y < ah - 1; y++) {
                  for (let x = 1; x < aw - 1; x++) {
                    const gx =
                      -currLuma[(y - 1) * aw + (x - 1)] +
                      currLuma[(y - 1) * aw + (x + 1)] -
                      2 * currLuma[y * aw + (x - 1)] +
                      2 * currLuma[y * aw + (x + 1)] -
                      currLuma[(y + 1) * aw + (x - 1)] +
                      currLuma[(y + 1) * aw + (x + 1)];
                    const gy =
                      -currLuma[(y - 1) * aw + (x - 1)] -
                      2 * currLuma[(y - 1) * aw + x] -
                      currLuma[(y - 1) * aw + (x + 1)] +
                      currLuma[(y + 1) * aw + (x - 1)] +
                      2 * currLuma[(y + 1) * aw + x] +
                      currLuma[(y + 1) * aw + (x + 1)];
                    edgeMap[y * aw + x] = Math.min(1, Math.hypot(gx, gy) * 1.45);
                  }
                }

                if (!poseRef.current.valid && arRef.current.prevSmall) {
                  const prev = arRef.current.prevSmall;
                  let best = 1e9, bdx = 0, bdy = 0;
                  for (let dy = -4; dy <= 4; dy += 2) {
                    for (let dx = -6; dx <= 6; dx += 2) {
                      let ssd = 0;
                      for (let y = 8; y < ah - 8; y += 3) {
                        for (let x = 10; x < aw - 10; x += 3) {
                          const d = currLuma[y * aw + x] - prev[(y + dy) * aw + (x + dx)];
                          ssd += d * d;
                        }
                      }
                      if (ssd < best) {
                        best = ssd;
                        bdx = dx;
                        bdy = dy;
                      }
                    }
                  }
                  poseRef.current.visYaw = wrapAngle(poseRef.current.visYaw - bdx * 0.014);
                  poseRef.current.visPitch = clamp(poseRef.current.visPitch + bdy * 0.014, -0.95, 0.95);
                }
                if (!arRef.current.prevSmall) arRef.current.prevSmall = new Float32Array(aw * ah);
                arRef.current.prevSmall.set(currLuma);

                const yaw = poseRef.current.valid
                  ? wrapAngle(poseRef.current.yaw - (poseRef.current.baseYaw ?? 0))
                  : poseRef.current.visYaw;
                const pitch = poseRef.current.valid ? poseRef.current.pitch : poseRef.current.visPitch;

                const cp = Math.cos(pitch), sp = Math.sin(pitch);
                const cy = Math.cos(yaw), sy = Math.sin(yaw);
                const Fx = sy * cp, Fy = sp, Fz = -cy * cp;
                const rLen = Math.hypot(-Fz, Fx) || 1;
                const Rx = -Fz / rLen, Ry = 0, Rz = Fx / rLen;
                const Ux = Ry * Fz - Rz * Fy;
                const Uy = Rz * Fx - Rx * Fz;
                const Uz = Rx * Fy - Ry * Fx;

                const tanY = Math.tan((56 * Math.PI) / 360);
                const tanX = tanY * (ov.width / ov.height);

                const projX = new Float32Array(AR_COLS * AR_ROWS);
                const projY = new Float32Array(AR_COLS * AR_ROWS);
                const projVis = new Uint8Array(AR_COLS * AR_ROWS);
                const ar = arRef.current;
                const freshDecay = Math.exp(-dt * 1.9);

                for (let r = 0; r < AR_ROWS; r++) {
                  const el = AR_EL_MIN + (AR_EL_MAX - AR_EL_MIN) * (r / (AR_ROWS - 1));
                  const cosEl = Math.cos(el), sinEl = Math.sin(el);
                  for (let c = 0; c < AR_COLS; c++) {
                    const idx = r * AR_COLS + c;
                    ar.fresh[idx] *= freshDecay;
                    const az = (c / AR_COLS - 0.5) * Math.PI * 2;
                    const dx = Math.sin(az) * cosEl;
                    const dy = sinEl;
                    const dz = -Math.cos(az) * cosEl;
                    const lz = dx * Fx + dy * Fy + dz * Fz;
                    if (lz <= 0.2) continue;
                    const ndcX = (dx * Rx + dy * Ry + dz * Rz) / lz / tanX;
                    const ndcY = (dx * Ux + dy * Uy + dz * Uz) / lz / tanY;
                    if (Math.abs(ndcX) > 1.15 || Math.abs(ndcY) > 1.15) continue;

                    const sx_ = (ndcX * 0.5 + 0.5) * ov.width;
                    const sy_ = (0.5 - ndcY * 0.5) * ov.height;
                    projX[idx] = sx_;
                    projY[idx] = sy_;
                    projVis[idx] = 1;

                    if (Math.abs(ndcX) <= 0.94 && Math.abs(ndcY) <= 0.94) {
                      const ux = clamp(Math.round((ndcX * 0.5 + 0.5) * (aw - 1)), 1, aw - 2);
                      const uy = clamp(Math.round((0.5 - ndcY * 0.5) * (ah - 1)), 1, ah - 2);
                      const eVal = edgeMap[uy * aw + ux];
                      if (isScanning) {
                        const prevC = ar.conf[idx];
                        const centerW = clamp(1.0 - Math.hypot(ndcX * 0.72, ndcY * 0.78), 0.2, 1.0);
                        ar.conf[idx] = Math.min(1, prevC + (0.32 + eVal * 0.75) * centerW * dt * 2.2);
                        ar.edge[idx] = Math.max(ar.edge[idx] * 0.92, eVal);
                        if (prevC < 0.28 && ar.conf[idx] >= 0.14) ar.fresh[idx] = 1.0;
                      } else {
                        ar.conf[idx] = 0.35;
                        ar.edge[idx] = eVal;
                      }
                    }
                  }
                }

                og.lineWidth = 0.9;
                for (let r = 0; r < AR_ROWS - 1; r++) {
                  for (let c = 0; c < AR_COLS; c++) {
                    const c1 = (c + 1) % AR_COLS;
                    const i0 = r * AR_COLS + c;
                    const i1 = r * AR_COLS + c1;
                    const i2 = (r + 1) * AR_COLS + c;
                    const i3 = (r + 1) * AR_COLS + c1;
                    if (!projVis[i0] || !projVis[i1] || !projVis[i2] || !projVis[i3]) continue;
                    const minC = Math.min(ar.conf[i0], ar.conf[i1], ar.conf[i2], ar.conf[i3]);
                    if (minC < 0.14) continue;
                    if (Math.abs(projX[i0] - projX[i1]) > ov.width * 0.35) continue;

                    const hiEdge = Math.max(ar.edge[i0], ar.edge[i1], ar.edge[i2], ar.edge[i3]);
                    const fresh = Math.max(ar.fresh[i0], ar.fresh[i1], ar.fresh[i2], ar.fresh[i3]);
                    const alphaBase = isScanning ? 0.22 + minC * 0.38 : 0.12 + hiEdge * 0.28;

                    if (isScanning) {
                      og.fillStyle =
                        fresh > 0.25
                          ? `rgba(110, 240, 220, ${0.14 * fresh})`
                          : hiEdge > 0.26
                            ? `rgba(245, 198, 112, ${0.08 + hiEdge * 0.10})`
                            : `rgba(38, 185, 155, ${0.06 + minC * 0.07})`;
                      og.beginPath();
                      og.moveTo(projX[i0], projY[i0]);
                      og.lineTo(projX[i1], projY[i1]);
                      og.lineTo(projX[i3], projY[i3]);
                      og.lineTo(projX[i2], projY[i2]);
                      og.closePath();
                      og.fill();
                    }

                    og.strokeStyle =
                      fresh > 0.25
                        ? `rgba(175, 255, 242, ${0.45 + fresh * 0.45})`
                        : hiEdge > 0.26
                          ? `rgba(248, 202, 118, ${alphaBase + hiEdge * 0.42})`
                          : `rgba(72, 218, 178, ${alphaBase})`;
                    og.beginPath();
                    og.moveTo(projX[i0], projY[i0]);
                    og.lineTo(projX[i1], projY[i1]);
                    og.lineTo(projX[i3], projY[i3]);
                    og.lineTo(projX[i0], projY[i0]);
                    og.lineTo(projX[i2], projY[i2]);
                    og.lineTo(projX[i3], projY[i3]);
                    og.stroke();

                    if (hiEdge > 0.34) {
                      og.fillStyle = "rgba(255, 224, 156, 0.9)";
                      og.fillRect(projX[i0] - 1.5, projY[i0] - 1.5, 3, 3);
                    }
                  }
                }

                if (isScanning) {
                  const cx = ov.width * 0.5;
                  const cy_ = ov.height * 0.5;
                  og.strokeStyle = "rgba(248, 212, 138, 0.72)";
                  og.lineWidth = 1.2;
                  og.beginPath();
                  og.arc(cx, cy_, 14, 0, Math.PI * 2);
                  og.moveTo(cx - 22, cy_);
                  og.lineTo(cx - 8, cy_);
                  og.moveTo(cx + 8, cy_);
                  og.lineTo(cx + 22, cy_);
                  og.moveTo(cx, cy_ - 22);
                  og.lineTo(cx, cy_ - 8);
                  og.moveTo(cx, cy_ + 8);
                  og.lineTo(cx, cy_ + 22);
                  og.stroke();
                }
              }
            }

            const pSnap = poseRef.current;
            snap.toBlob(
              (blob) => {
                if (!blob) {
                  inFlight = false;
                  return;
                }
                const ctrl = new AbortController();
                const abortTimer = window.setTimeout(() => ctrl.abort(), 1800);
                const headers: Record<string, string> = {
                  "Content-Type": "image/jpeg",
                  "X-Pose-Valid": pSnap.valid ? "1" : "0",
                  "X-Pose-Yaw": pSnap.yaw.toFixed(5),
                  "X-Pose-Pitch": pSnap.pitch.toFixed(5),
                  "X-Pose-Roll": pSnap.roll.toFixed(5),
                };
                void fetch("/api/phone-frame", {
                  method: "POST",
                  headers,
                  body: blob,
                  signal: ctrl.signal,
                  cache: "no-store",
                })
                  .then((r) => {
                    if (!r.ok) throw new Error(`HTTP ${r.status}`);
                    consecutiveFails = 0;
                    lastOkMs = performance.now();
                    setTxStatus("ok");
                    setFramesSent((n) => n + 1);
                    const now = performance.now();
                    fpsCounterRef.current.count++;
                    if (now - fpsCounterRef.current.last >= 1000) {
                      setSentFps(
                        Math.round(
                          (fpsCounterRef.current.count * 1000) / (now - fpsCounterRef.current.last),
                        ),
                      );
                      fpsCounterRef.current = { count: 0, last: now };
                    }
                  })
                  .catch(() => {
                    consecutiveFails++;
                    if (consecutiveFails >= 3 || performance.now() - lastOkMs > 2500) {
                      setTxStatus("stalled");
                      setSentFps(0);
                    }
                  })
                  .finally(() => {
                    clearTimeout(abortTimer);
                    inFlight = false;
                  });
              },
              "image/jpeg",
              cfg.quality,
            );
          } catch {
            inFlight = false;
          }
        }, cfg.intervalMs);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setStreaming(false);
      }
    },
    [stopStream, acquireWakeLock, enableGyro, sendAction],
  );

  useEffect(() => {
    if (!streaming) return;
    const onVis = () => {
      if (document.visibilityState === "visible") void acquireWakeLock();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [streaming, acquireWakeLock]);

  useEffect(() => () => stopStream(), [stopStream]);

  const scan = telemetry?.scan;
  const isScanning = scan?.state === "scanning";

  if (streaming && dimMode) {
    return (
      <div
        onClick={() => setDimMode(false)}
        className="flex h-dvh w-screen flex-col items-center justify-center bg-black p-6 text-center select-none"
      >
        <div className="space-y-2 opacity-45">
          <div className="mx-auto h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400" />
          <p className="text-xs tracking-widest text-emerald-300">LIVE TRANSMITTER</p>
          <p className="text-[11px] tabular-nums text-amber-100/70">
            {sentFps} FPS · {fmtUptime(uptimeSec)} · {framesSent} frames
          </p>
          <p className="pt-4 text-[10px] text-amber-50/40">Tap anywhere to wake preview</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-dvh w-screen overflow-y-auto bg-[#070908] px-4 py-5 text-amber-50">
      <div className="mx-auto max-w-md space-y-4 pb-10">
        <header className="flex items-center justify-between border-b border-amber-100/15 pb-3">
          <div>
            <h1 className="text-sm font-bold tracking-wider text-amber-200">CODE RAIN · 3D SCAN CAMERA</h1>
            <p className="text-[10px] text-amber-50/50">Live Wi-Fi camera + Polycam 3D mesh scanner</p>
          </div>
          <a
            href="/r"
            className="rounded border border-amber-100/20 px-2.5 py-1 text-[10px] text-amber-200/80 hover:border-amber-200/50"
          >
            Remote UI
          </a>
        </header>

        {!isSecure && (
          <div className="space-y-3 rounded-xl border border-amber-400/45 bg-amber-950/25 p-3.5 text-[11px] leading-relaxed text-amber-100">
            <div>
              <p className="font-bold text-amber-200">Bezsaistes rūtera iestatīšana (Xiaomi / Android — 0 brīdinājumu!)</p>
              <p className="mt-1 text-[10.5px] text-amber-50/75">
                Chrome bloķē kameru bez HTTPS, bet rūterī bez interneta bloķē pašparakstītu HTTPS ar “Connect to Wi-Fi”. Izvēlies <b>vienu</b> no diviem vienreizējiem risinājumiem (pēc tam 0 brīdinājumu uz visiem laikiem!):
              </p>
            </div>

            {/* Option 1: Chrome insecure-origin flag (15 seconds, ZERO cert warnings, works over plain HTTP!) */}
            <div className="space-y-2 rounded-lg border border-emerald-400/35 bg-black/55 p-2.5">
              <p className="font-semibold text-emerald-300">1. Ātrākais (15 sek · Chrome flag · bez HTTPS):</p>
              <p className="text-[10px] text-amber-50/75">
                a) Nokopē šo adresi un atver jaunā Chrome cilnē:
              </p>
              <button
                type="button"
                onClick={() => {
                  const fl = "chrome://flags/#unsafely-treat-insecure-origin-as-secure";
                  copyTextReliable(fl);
                  setCopiedKey("flag");
                  setTimeout(() => setCopiedKey(null), 2000);
                }}
                className="flex w-full items-center justify-between gap-2 rounded border border-emerald-400/35 bg-emerald-950/40 px-2.5 py-2 text-left text-[10px] font-semibold text-emerald-200"
              >
                <span className="select-all truncate">chrome://flags/#unsafely-treat-insecure-origin-as-secure</span>
                <span className="shrink-0 rounded bg-emerald-500/25 px-2 py-0.5 text-[9.5px]">
                  {copiedKey === "flag" ? "Nokopēts ✓" : "Kopēt"}
                </span>
              </button>
              <p className="text-[10px] text-amber-50/75">
                b) Ielīmē šo adresi tajā laukā, pārslēdz uz <b>Enabled</b> un spied <b>Relaunch</b> (pēc tam kamera strādās ar 0 brīdinājumu!):
              </p>
              <button
                type="button"
                onClick={() => {
                  copyTextReliable(window.location.origin);
                  setCopiedKey("origin");
                  setTimeout(() => setCopiedKey(null), 2000);
                }}
                className="flex w-full items-center justify-between gap-2 rounded border border-amber-300/40 bg-amber-950/40 px-2.5 py-2 text-left text-[11px] font-semibold text-amber-200"
              >
                <span className="select-all truncate">{typeof window !== "undefined" ? window.location.origin : ""}</span>
                <span className="shrink-0 rounded bg-amber-500/25 px-2 py-0.5 text-[9.5px]">
                  {copiedKey === "origin" ? "Nokopēts ✓" : "Kopēt"}
                </span>
              </button>
            </div>

            {/* Option 2: Install Local Root CA certificate on Xiaomi HyperOS (Green Padlock HTTPS, works offline!) */}
            <div className="space-y-2 rounded-lg border border-amber-300/30 bg-black/55 p-2.5">
              <p className="font-semibold text-amber-200">2. Vai uzstādi lokālo CA sertifikātu (zaļā atslēga HTTPS):</p>
              <p className="text-[10px] text-amber-50/75">
                Lejupielādē sertifikātu → Xiaomi <b>Settings → Fingerprints/Security → Privacy → Encryption &amp; credentials → Install a certificate → CA certificate</b> → izvēlies <code>code-rain-ca.crt</code>.
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <a
                  href="/ca.crt"
                  className="rounded border border-amber-300/50 bg-amber-500/20 px-2.5 py-1.5 text-center text-[10px] font-semibold text-amber-100"
                >
                  🔒 Lejupielādēt CA
                </a>
                <a
                  href={`https://${window.location.hostname}:${httpsPort}/cam`}
                  className="rounded border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1.5 text-center text-[10px] font-semibold text-emerald-200"
                >
                  Atvērt HTTPS /cam
                </a>
              </div>
            </div>
          </div>
        )}

        <div className="relative overflow-hidden rounded-xl border border-amber-100/15 bg-black">
          <video
            ref={videoRef}
            muted
            playsInline
            className={cn("aspect-video w-full object-cover", !streaming && "opacity-30")}
          />
          <canvas
            ref={overlayRef}
            width={480}
            height={270}
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
          <div className="absolute left-2.5 top-2.5 flex items-center gap-2 rounded bg-black/75 px-2.5 py-1 text-[10px] backdrop-blur-sm">
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                isScanning
                  ? "animate-pulse bg-amber-400 shadow-[0_0_8px_#f59e0b]"
                  : streaming
                    ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                    : "bg-amber-400",
              )}
            />
            <span className="tabular-nums">
              {isScanning
                ? `SCANNING · ${Math.round((scan?.coverage ?? 0) * 100)}% · ${(scan?.trianglesCount ?? 0).toLocaleString()} tri`
                : streaming
                  ? `LIVE · ${sentFps} FPS · ${fmtUptime(uptimeSec)}`
                  : "STANDBY"}
            </span>
          </div>
          {streaming && (
            <div className="absolute right-2.5 top-2.5 flex gap-1.5">
              <span
                className={cn(
                  "rounded px-2 py-1 text-[9.5px]",
                  gyroActive ? "bg-emerald-950/85 text-emerald-300" : "bg-black/75 text-amber-200/70",
                )}
              >
                {gyroActive ? "3D GYRO LOCK" : "OPTICAL TRACK"}
              </span>
              {wakeLocked && (
                <span className="rounded bg-emerald-950/80 px-2 py-1 text-[9.5px] text-emerald-300">
                  WAKE
                </span>
              )}
            </div>
          )}
          {isScanning && scan && (
            <div className="absolute bottom-2 left-2.5 right-2.5 space-y-1.5 rounded-lg border border-amber-300/40 bg-black/82 px-3 py-2 text-[10.5px] backdrop-blur-sm">
              <div className="flex items-center gap-2 font-semibold text-amber-100">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-amber-500/25 text-sm text-amber-200">
                  {scan.guideStep === "left"
                    ? "←"
                    : scan.guideStep === "right"
                      ? "→"
                      : scan.guideStep === "floor"
                        ? "↓"
                        : scan.guideStep === "done"
                          ? "✓"
                          : "◎"}
                </span>
                <span className="leading-tight">{scan.guidePromptLv}</span>
              </div>
              <div className="grid grid-cols-4 gap-1 text-center text-[9px]">
                {(
                  [
                    ["Centrs", scan.guideChecks?.center],
                    ["Kreisā", scan.guideChecks?.left],
                    ["Labā", scan.guideChecks?.right],
                    ["Grīda", scan.guideChecks?.floor],
                  ] as const
                ).map(([lbl, ok]) => (
                  <span
                    key={lbl}
                    className={cn(
                      "rounded py-0.5",
                      ok ? "bg-emerald-500/25 text-emerald-300" : "bg-white/10 text-amber-50/55",
                    )}
                  >
                    {ok ? `✓ ${lbl}` : lbl}
                  </span>
                ))}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-amber-300 transition-all duration-150"
                  style={{ width: `${Math.round(scan.coverage * 100)}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {streaming && txStatus === "stalled" && (
          <div className="rounded-lg border border-red-400/45 bg-red-950/35 p-3 text-[10.5px] leading-relaxed text-red-100">
            <p className="font-bold text-red-200">⚠ Savienojums ar datoru pārtrūka (pārsūta no jauna…)</p>
            <p className="mt-1 text-red-100/80">
              Uz bezsaistes rūtera Android/Xiaomi bieži automātiski pārslēdzas uz 4G/5G! Ieslēdz telefonā{" "}
              <b>Lidmašīnas režīmu (Airplane Mode)</b> un tad atkal ieslēdz <b>Wi-Fi</b> — signāls vairs nepazudīs!
            </p>
          </div>
        )}

        {error && (
          <p className="rounded border border-red-400/35 bg-red-500/10 p-2.5 text-[11px] leading-snug text-red-200">
            {error}
          </p>
        )}

        {isSecure && (
          <div className="grid grid-cols-2 gap-2">
            <Button
              primary={!streaming}
              active={streaming}
              className="py-3 text-xs"
              onClick={() => (streaming ? stopStream() : void startStream(facing, preset))}
            >
              {streaming ? "Stop Camera" : "Start Live Camera"}
            </Button>
            <Button
              className="py-3 text-xs"
              onClick={() => {
                const next: FacingMode = facing === "environment" ? "user" : "environment";
                setFacing(next);
                if (streaming) void startStream(next, preset);
              }}
            >
              Lens: {facing === "environment" ? "Rear (Main)" : "Front"}
            </Button>
          </div>
        )}

        {/* Direct 3D Room Scanning Trigger on Phone */}
        {streaming && (
          <div className="space-y-2 rounded-lg border border-amber-400/30 bg-amber-950/15 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-200">
                3D Room Mesh Scanner
              </span>
              {gyroNeedsPrompt && (
                <button
                  type="button"
                  onClick={() => void enableGyro()}
                  className="rounded border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[9.5px] text-emerald-200"
                >
                  Enable Gyroscope
                </button>
              )}
            </div>
            <Button
              primary={!isScanning}
              active={isScanning}
              className="w-full py-2.5 text-xs"
              onClick={() => {
                if (isScanning) {
                  sendAction("finishScan");
                } else {
                  arRef.current.conf.fill(0);
                  arRef.current.edge.fill(0);
                  arRef.current.fresh.fill(0);
                  poseRef.current.baseYaw = poseRef.current.valid ? poseRef.current.yaw : null;
                  poseRef.current.visYaw = 0;
                  poseRef.current.visPitch = 0;
                  sendAction("startScan", { durationSec: 120 });
                }
              }}
            >
              {isScanning ? "■ Finish 3D Scan & Build Room" : "● Start 3D Room Scan (Polycam AR)"}
            </Button>
            {scan?.state === "aligning" && (
              <Button primary className="w-full py-2 text-xs" onClick={() => sendAction("confirmAlignment")}>
                ✓ Lock Camera & Go Live
              </Button>
            )}
          </div>
        )}

        {streaming && (
          <div className="grid grid-cols-2 gap-2">
            <Button active={meshOverlay} className="py-2.5" onClick={() => setMeshOverlay((v) => !v)}>
              AR Mesh Overlay: {meshOverlay ? "ON" : "OFF"}
            </Button>
            <Button className="py-2.5 text-amber-200" onClick={() => setDimMode(true)}>
              OLED Blackout (8h)
            </Button>
          </div>
        )}

        <section className="space-y-2 rounded-lg border border-amber-100/10 bg-black/40 p-3">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-amber-200/80">
            All-Night Stream Quality
          </span>
          <div className="grid grid-cols-1 gap-1.5">
            {(Object.keys(PRESETS) as QualityPreset[]).map((k) => (
              <Button
                key={k}
                active={preset === k}
                onClick={() => {
                  setPreset(k);
                  if (streaming) void startStream(facing, k);
                }}
                className="text-left"
              >
                {PRESETS[k].label}
              </Button>
            ))}
          </div>
        </section>

        <section className="space-y-1.5 rounded-lg border border-emerald-400/20 bg-emerald-950/15 p-3 text-[10.5px] leading-relaxed text-amber-50/70">
          <p className="font-semibold text-emerald-300">8-Hour Night Checklist for this Phone:</p>
          <p>1. Plug into wall power (use 15W–20W USB-C charger).</p>
          <p>2. Disable Auto-Lock (iOS: Settings → Display & Brightness → Auto-Lock → Never).</p>
          <p>3. Turn on Airplane Mode, then turn Wi-Fi back ON (stops calls/notifications).</p>
          <p>4. Lower brightness & tap “OLED Blackout (8h)” after scanning is done.</p>
        </section>
      </div>
    </div>
  );
}
