import { useCallback, useEffect, useRef, useState } from "react";
import type { FacingMode } from "../engine/settings";
import { Button } from "./controls";
import { cn } from "../utils/cn";

type QualityPreset = "safe8h" | "balanced" | "hd";

const PRESETS: Record<QualityPreset, { label: string; w: number; h: number; intervalMs: number; quality: number }> = {
  safe8h: { label: "480p · 12 FPS (8h Cool)", w: 480, h: 270, intervalMs: 82, quality: 0.68 },
  balanced: { label: "540p · 16 FPS (Balanced)", w: 540, h: 304, intervalMs: 62, quality: 0.72 },
  hd: { label: "640p · 20 FPS (High)", w: 640, h: 360, intervalMs: 50, quality: 0.76 },
};

function fmtUptime(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
 * Dedicated 8-Hour Hardened Phone Camera Transmitter (opened at https://<LAN-IP>:4443/?camera).
 * Streams any phone's rear or front camera directly into the VAKUUMS console over local Wi-Fi
 * with Screen Wake Lock, OLED Blackout thermal-save mode, and automatic stream recovery.
 */
export function PhoneCameraSender() {
  const [facing, setFacing] = useState<FacingMode>("environment");
  const [preset, setPreset] = useState<QualityPreset>("safe8h");
  const [streaming, setStreaming] = useState(false);
  const [dimMode, setDimMode] = useState(false);
  const [meshOverlay, setMeshOverlay] = useState(true);
  const [wakeLocked, setWakeLocked] = useState(false);
  const [error, setError] = useState("");
  const [sentFps, setSentFps] = useState(0);
  const [uptimeSec, setUptimeSec] = useState(0);
  const [framesSent, setFramesSent] = useState(0);

  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const meshOnRef = useRef(true);
  meshOnRef.current = meshOverlay;
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null);
  const startTimeRef = useRef(0);
  const fpsCounterRef = useRef({ count: 0, last: performance.now() });

  const isSecure = typeof window !== "undefined" && window.isSecureContext;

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
  }, [releaseWakeLock]);

  const startStream = useCallback(
    async (mode: FacingMode, qual: QualityPreset) => {
      stopStream();
      setError("");
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            "Camera API requires HTTPS on mobile browsers. Open this page using the https://<IP>:4443/?camera link shown in the console.",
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
        void fetch("/api/command", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "action", payload: { action: "usePhoneStream" } }),
        }).catch(() => {});

        // Automatic track watchdog: if OS resets camera track, recover automatically
        const track = stream.getVideoTracks()[0];
        track.onended = () => {
          setTimeout(() => {
            if (streamRef.current) void startStream(mode, qual);
          }, 1500);
        };

        const snap = document.createElement("canvas");
        snap.width = cfg.w;
        snap.height = cfg.h;
        const ctx = snap.getContext("2d")!;
        let inFlight = false;

        timerRef.current = window.setInterval(() => {
          setUptimeSec(Math.floor((Date.now() - startTimeRef.current) / 1000));
          if (inFlight || vid.readyState < 2) return;
          inFlight = true;
          ctx.drawImage(vid, 0, 0, snap.width, snap.height);

          // Draw live Polycam-style triangulated point-cloud mesh overlay on the phone viewfinder!
          const ov = overlayRef.current;
          if (ov) {
            const og = ov.getContext("2d")!;
            og.clearRect(0, 0, ov.width, ov.height);
            if (meshOnRef.current) {
              const idata = ctx.getImageData(0, 0, snap.width, snap.height).data;
              const cols = 14;
              const rows = 9;
              const pts: { x: number; y: number; e: number }[][] = [];
              for (let r = 0; r <= rows; r++) {
                const rowArr: { x: number; y: number; e: number }[] = [];
                for (let c = 0; c <= cols; c++) {
                  const sx = Math.min(snap.width - 2, Math.max(1, Math.round((c / cols) * (snap.width - 1))));
                  const sy = Math.min(snap.height - 2, Math.max(1, Math.round((r / rows) * (snap.height - 1))));
                  const i0 = (sy * snap.width + sx) * 4;
                  const ix = (sy * snap.width + sx + 1) * 4;
                  const iy = ((sy + 1) * snap.width + sx) * 4;
                  const l0 = idata[i0] + idata[i0 + 1] + idata[i0 + 2];
                  const lx = idata[ix] + idata[ix + 1] + idata[ix + 2];
                  const ly = idata[iy] + idata[iy + 1] + idata[iy + 2];
                  const edge = Math.min(1, (Math.abs(l0 - lx) + Math.abs(l0 - ly)) / 180);
                  const ox = (c / cols) * ov.width;
                  const oy = (r / rows) * ov.height - edge * 6;
                  rowArr.push({ x: ox, y: oy, e: edge });
                }
                pts.push(rowArr);
              }
              og.lineWidth = 0.8;
              for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                  const a = pts[r][c];
                  const b = pts[r][c + 1];
                  const d = pts[r + 1][c];
                  const e = pts[r + 1][c + 1];
                  const hi = Math.max(a.e, b.e, d.e, e.e);
                  og.strokeStyle =
                    hi > 0.28
                      ? `rgba(245, 179, 82, ${0.24 + hi * 0.52})`
                      : `rgba(52, 211, 153, ${0.14 + hi * 0.35})`;
                  og.beginPath();
                  og.moveTo(a.x, a.y);
                  og.lineTo(b.x, b.y);
                  og.lineTo(e.x, e.y);
                  og.lineTo(a.x, a.y);
                  og.lineTo(d.x, d.y);
                  og.lineTo(e.x, e.y);
                  og.stroke();
                  if (a.e > 0.16) {
                    og.fillStyle = a.e > 0.35 ? "#f5b352" : "#34d399";
                    og.fillRect(a.x - 1.5, a.y - 1.5, 3, 3);
                  }
                }
              }
            }
          }

          snap.toBlob(
            (blob) => {
              if (!blob) {
                inFlight = false;
                return;
              }
              void fetch("/api/phone-frame", {
                method: "POST",
                headers: { "Content-Type": "image/jpeg" },
                body: blob,
              })
                .then((r) => {
                  if (!r.ok) return;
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
                .catch(() => {})
                .finally(() => {
                  inFlight = false;
                });
            },
            "image/jpeg",
            cfg.quality,
          );
        }, cfg.intervalMs);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setStreaming(false);
      }
    },
    [stopStream, acquireWakeLock],
  );

  // Re-acquire Wake Lock if the phone tab becomes visible again
  useEffect(() => {
    if (!streaming) return;
    const onVis = () => {
      if (document.visibilityState === "visible") void acquireWakeLock();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [streaming, acquireWakeLock]);

  useEffect(() => () => stopStream(), [stopStream]);

  // Low-heat OLED Blackout screen for 8-hour continuous unattended streaming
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
            <h1 className="text-sm font-bold tracking-wider text-amber-200">VAKUUMS · PHONE CAMERA</h1>
            <p className="text-[10px] text-amber-50/50">Direct local Wi-Fi live feed transmitter</p>
          </div>
          <a
            href="/?remote"
            className="rounded border border-amber-100/20 px-2.5 py-1 text-[10px] text-amber-200/80 hover:border-amber-200/50"
          >
            Remote UI
          </a>
        </header>

        {!isSecure && (
          <div className="rounded-lg border border-amber-400/40 bg-amber-500/10 p-3 text-[11px] leading-relaxed text-amber-100">
            <p className="font-semibold text-amber-200">HTTPS required for phone camera access</p>
            <p className="mt-1 text-amber-50/75">
              Mobile browsers block cameras on plain <code>http://</code> LAN addresses. Switch to the secure local address:
            </p>
            <a
              href={`https://${window.location.hostname}:4443/?camera`}
              className="mt-2 inline-block rounded border border-amber-300/50 bg-amber-500/20 px-3 py-1.5 font-semibold text-amber-100"
            >
              Open https://{window.location.hostname}:4443/?camera
            </a>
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
          <div className="absolute left-2.5 top-2.5 flex items-center gap-2 rounded bg-black/75 px-2.5 py-1 text-[10px]">
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                streaming ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-amber-400",
              )}
            />
            <span className="tabular-nums">
              {streaming ? `LIVE · ${sentFps} FPS · ${fmtUptime(uptimeSec)}` : "STANDBY"}
            </span>
          </div>
          {streaming && wakeLocked && (
            <span className="absolute right-2.5 top-2.5 rounded bg-emerald-950/80 px-2 py-1 text-[9.5px] text-emerald-300">
              WAKE LOCK ON
            </span>
          )}
        </div>

        {error && (
          <p className="rounded border border-red-400/35 bg-red-500/10 p-2.5 text-[11px] leading-snug text-red-200">
            {error}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2">
          <Button
            primary={!streaming}
            active={streaming}
            className="py-3 text-xs"
            onClick={() => (streaming ? stopStream() : void startStream(facing, preset))}
          >
            {streaming ? "Stop Streaming" : "Start Live Camera"}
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

        {streaming && (
          <div className="grid grid-cols-2 gap-2">
            <Button active={meshOverlay} className="py-2.5" onClick={() => setMeshOverlay((v) => !v)}>
              3D Mesh Viewfinder: {meshOverlay ? "ON" : "OFF"}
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
          <p>1. Plug into wall power (avoid cheap 5W chargers — use 15W–20W USB-C).</p>
          <p>2. Disable Auto-Lock (iOS: Settings → Display & Brightness → Auto-Lock → Never).</p>
          <p>3. Turn on Airplane Mode, then turn Wi-Fi back ON (stops calls/notifications interrupting camera).</p>
          <p>4. Lower screen brightness to minimum & tap “OLED Screen Blackout” above to keep the phone cool.</p>
        </section>
      </div>
    </div>
  );
}
