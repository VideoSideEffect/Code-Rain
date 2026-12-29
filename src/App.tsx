import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Meter, Section, Slider, Toggle } from "./components/controls";
import { PhoneCameraSender } from "./components/PhoneCameraSender";
import { RemoteControl } from "./components/RemoteControl";
import { Engine, type Telemetry } from "./engine/engine";
import { PROFILES } from "./engine/profiles";
import {
  DEFAULT_ORIENTATION,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type RoomOrientation,
  type Settings,
} from "./engine/settings";
import { useStrings } from "./i18n";
import { cn } from "./utils/cn";

const css = (c: number[]) => `rgb(${c.map((v) => Math.round(v * 255)).join(",")})`;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const fmtTime = (sec: number) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

interface LanInfo {
  ips: string[];
  port: number;
  httpsPort?: number | null;
  clients: number;
  phoneFrames?: number;
}

export default function App() {
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    if (params.has("camera")) return <PhoneCameraSender />;
    if (params.has("remote")) return <RemoteControl />;
  }
  return <ProjectorConsole />;
}

function ProjectorConsole() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [lanInfo, setLanInfo] = useState<LanInfo | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [panel, setPanel] = useState(true);
  const [projector, setProjector] = useState(false);
  const [idle, setIdle] = useState(false);
  const [fatal, setFatal] = useState("");

  const stage = useRef<HTMLDivElement>(null);
  const monitor = useRef<HTMLCanvasElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const mapInput = useRef<HTMLInputElement>(null);
  const engine = useRef<Engine | null>(null);
  const drag = useRef({ active: false, x: 0, y: 0 });
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const suppressSync = useRef(false);

  const str = useStrings(settings.lang);
  const hasLanApi = typeof window !== "undefined" && window.location.protocol.startsWith("http");

  const set = useCallback(<K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((s) => ({ ...s, [key]: value }));
  }, []);

  const setOri = useCallback(<K extends keyof RoomOrientation>(key: K, value: RoomOrientation[K]) => {
    setSettings((s) => ({ ...s, orientation: { ...s.orientation, [key]: value } }));
  }, []);

  // Initialize 3D WebGL2 Engine
  useEffect(() => {
    try {
      engine.current = new Engine(
        stage.current!,
        settingsRef.current,
        (i) => setSettings((s) => ({ ...s, profile: i })),
        (oriPatch) => setSettings((s) => ({ ...s, orientation: { ...s.orientation, ...oriPatch } })),
      );
    } catch (e) {
      setFatal((e as Error).message);
    }
    return () => {
      engine.current?.dispose();
      engine.current = null;
    };
  }, []);

  // Sync settings to Engine, localStorage, and Local Wi-Fi SSE server
  useEffect(() => {
    engine.current?.update(settings);
    const saveTimer = setTimeout(() => saveSettings(settings), 250);
    if (hasLanApi && !suppressSync.current) {
      void fetch("/api/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "state", payload: settings }),
      }).catch(() => {});
    }
    suppressSync.current = false;
    return () => clearTimeout(saveTimer);
  }, [settings, hasLanApi]);

  useEffect(() => {
    engine.current?.setProjectorMode(projector);
  }, [projector]);

  const enterProjector = useCallback(() => {
    setProjector(true);
    (document.activeElement as HTMLElement | null)?.blur();
    document.documentElement.requestFullscreen?.().catch(() => {});
  }, []);

  const exitProjector = useCallback(() => {
    setProjector(false);
    if (document.fullscreenElement) void document.exitFullscreen();
  }, []);

  const toggleProjector = useCallback(() => {
    setProjector((prev) => {
      if (prev) {
        if (document.fullscreenElement) void document.exitFullscreen();
        return false;
      }
      (document.activeElement as HTMLElement | null)?.blur();
      document.documentElement.requestFullscreen?.().catch(() => {});
      return true;
    });
  }, []);

  // Local Wi-Fi SSE listener (controls, touch gestures, phone camera frames, remote scan triggers)
  useEffect(() => {
    if (!hasLanApi) return;
    const fetchLan = () => {
      void fetch("/api/lan-info")
        .then((r) => (r.ok ? r.json() : null))
        .then((d: LanInfo | null) => {
          if (d) setLanInfo(d);
        })
        .catch(() => {});
    };
    fetchLan();
    const poll = setInterval(fetchLan, 8000);

    let es: EventSource | null = null;
    try {
      es = new EventSource("/api/events");
      es.addEventListener("state", (ev) => {
        try {
          const incoming = JSON.parse((ev as MessageEvent).data) as Partial<Settings>;
          suppressSync.current = true;
          setSettings((prev) => ({
            ...prev,
            ...incoming,
            orientation: { ...prev.orientation, ...(incoming.orientation || {}) },
          }));
        } catch {
          /* ignore */
        }
      });
      es.addEventListener("action", (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { action?: string; durationSec?: number };
          if (data.action === "captureBackground") engine.current?.captureBackground();
          else if (data.action === "toggleProjector") toggleProjector();
          else if (data.action === "usePhoneStream") engine.current?.connectPhoneStream();
          else if (data.action === "useTouchMode") engine.current?.useTouchMode();
          else if (data.action === "startScan") engine.current?.startRoomScan(data.durationSec || 120);
          else if (data.action === "finishScan") engine.current?.finishRoomScan();
          else if (data.action === "confirmAlignment") engine.current?.confirmRoomAlignment();
          else if (data.action === "openAlignment") engine.current?.openRoomAlignment();
        } catch {
          /* ignore */
        }
      });
      es.addEventListener("touch", (ev) => {
        try {
          const { id, x, y, down } = JSON.parse((ev as MessageEvent).data) as {
            id: number;
            x: number;
            y: number;
            down: boolean;
          };
          engine.current?.injectTouch(id, x, y, down);
        } catch {
          /* ignore */
        }
      });
      es.addEventListener("phone-frame", (ev) => {
        try {
          const { seq } = JSON.parse((ev as MessageEvent).data) as { seq: number };
          engine.current?.notifyPhoneFrame(seq);
        } catch {
          /* ignore */
        }
      });
    } catch {
      /* offline singlefile mode without server */
    }
    return () => {
      clearInterval(poll);
      es?.close();
    };
  }, [toggleProjector, hasLanApi]);

  const showPanel = panel && !projector;

  // Telemetry & Active Operator monitor loop
  useEffect(() => {
    let n = 0;
    const id = setInterval(() => {
      const e = engine.current;
      if (!e) return;
      const g = monitor.current?.getContext("2d");
      if (g && showPanel) e.drawMonitor(g);
      if (n++ % 3 === 0) {
        const tel = e.getTelemetry();
        setTelemetry(tel);
        if (hasLanApi && n % 9 === 0) {
          void fetch("/api/command", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type: "telemetry", payload: tel }),
          }).catch(() => {});
        }
      }
    }, 80);
    return () => clearInterval(id);
  }, [showPanel, hasLanApi]);

  const refreshDevices = useCallback(() => {
    void engine.current?.listDevices().then(setDevices);
  }, []);
  useEffect(() => {
    refreshDevices();
  }, [refreshDevices, telemetry?.label]);

  const unlockCameras = useCallback(() => {
    void engine.current?.unlockAllCameras().then(setDevices);
  }, []);

  const connectOBS = useCallback(() => {
    void engine.current?.connectOBS().then(refreshDevices);
  }, [refreshDevices]);

  useEffect(() => {
    const onFs = () => {
      if (!document.fullscreenElement) setProjector(false);
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // Keep projector awake all night via Wake Lock API
  useEffect(() => {
    if (!projector) return;
    let lock: { release: () => Promise<void> } | null = null;
    let done = false;
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<typeof lock> } }).wakeLock;
    const acquire = () => {
      wl?.request("screen")
        .then((l) => {
          if (done) void l?.release();
          else lock = l;
        })
        .catch(() => {});
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release();
    };
  }, [projector]);

  // Auto-hide pointer when idle
  useEffect(() => {
    let timer = setTimeout(() => setIdle(true), 2000);
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), 2000);
    };
    window.addEventListener("pointermove", wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const el = ev.target as HTMLElement;
      if (
        el.tagName === "TEXTAREA" ||
        el.tagName === "INPUT" ||
        el.tagName === "SELECT" ||
        ev.metaKey ||
        ev.ctrlKey ||
        ev.altKey
      ) {
        return;
      }
      const k = ev.key.toLowerCase();
      if (/^[1-6]$/.test(k)) set("profile", Number(k) - 1);
      else if (k === "a") set("autopilot", !settingsRef.current.autopilot);
      else if (k === "h") setPanel((p) => !p);
      else if (k === "f" || k === "p") toggleProjector();
      else if (k === "escape") exitProjector();
      else if (k === "o") connectOBS();
      else if (k === "d") engine.current?.useDemo();
      else if (k === "b") engine.current?.captureBackground();
      else if (k === "s") engine.current?.toggleRoomScan(settingsRef.current.scanDurationSec);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [set, toggleProjector, exitProjector, connectOBS]);

  // Stage pointer handler: Touch Performance in Touch Mode, smooth 3D camera orbit otherwise
  const isTouchMode = telemetry?.source === "touch";
  const onPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (isTouchMode) {
      const r = e.currentTarget.getBoundingClientRect();
      engine.current?.injectTouch(e.pointerId, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, true);
      return;
    }
    drag.current = { active: true, x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (isTouchMode) {
      if (e.buttons > 0 || e.pressure > 0) {
        const r = e.currentTarget.getBoundingClientRect();
        engine.current?.injectTouch(e.pointerId, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, true);
      }
      return;
    }
    if (!drag.current.active) return;
    engine.current?.orbitBy(e.clientX - drag.current.x, e.clientY - drag.current.y);
    drag.current.x = e.clientX;
    drag.current.y = e.clientY;
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (isTouchMode) {
      engine.current?.injectTouch(e.pointerId, 0, 0, false);
      return;
    }
    drag.current.active = false;
  };
  const onWheel = (e: React.WheelEvent) => {
    if (!isTouchMode) engine.current?.zoomBy(e.deltaY);
  };

  const exportMapFile = () => {
    const json = engine.current?.exportRoomMap();
    if (!json) return;
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vakuums-room-map-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const t = telemetry;
  const live = t?.source === "camera" || t?.source === "screen" || t?.source === "phone";
  const scan = t?.scan;
  const sourceTag =
    t?.source === "camera"
      ? str.sourceCam
      : t?.source === "screen"
        ? str.sourceScreen
        : t?.source === "phone"
          ? str.sourcePhone
          : t?.source === "touch"
            ? str.sourceTouch
            : t?.source === "file"
              ? str.sourceFile
              : str.sourceDemo;

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-black font-mono text-amber-50 md:flex-row">
      {/* 100% pure 3D living code projection stage */}
      <main
        className={cn(
          "relative min-h-0 min-w-0 flex-1 select-none",
          isTouchMode && "touch-none cursor-crosshair",
          !showPanel && idle && "cursor-none",
        )}
        onDoubleClick={() => (projector ? exitProjector() : enterProjector())}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
      >
        <div ref={stage} className="absolute inset-0" />
        {fatal && (
          <div className="absolute inset-0 grid place-items-center bg-black/90 p-8 text-center text-sm text-amber-200">
            <p className="max-w-md">{fatal}</p>
          </div>
        )}
        {/* Guided 4-Stage Spatial Scan / Processing / Camera Alignment HUD (console view only, NEVER in Projector Mode) */}
        {!projector && scan && (scan.state === "scanning" || scan.state === "processing" || scan.state === "aligning") && (
          <div
            className="pointer-events-auto absolute left-4 top-4 z-20 w-[330px] max-w-[calc(100%-2rem)] space-y-3 rounded-xl border border-amber-400/40 bg-[#070a09]/88 p-3.5 text-[11px] text-amber-50 shadow-[0_12px_40px_rgba(0,0,0,0.75)] backdrop-blur-md"
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
          >
            {/* Stage breadcrumb pills */}
            <div className="grid grid-cols-3 gap-1 text-center text-[9.5px] font-semibold uppercase tracking-wide">
              <span
                className={cn(
                  "rounded py-1",
                  scan.state === "scanning"
                    ? "bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/60"
                    : "bg-emerald-500/15 text-emerald-300",
                )}
              >
                {str.scanStep1}
              </span>
              <span
                className={cn(
                  "rounded py-1",
                  scan.state === "processing"
                    ? "bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/60"
                    : scan.state === "aligning"
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-white/[0.04] text-amber-50/40",
                )}
              >
                {str.scanStep2}
              </span>
              <span
                className={cn(
                  "rounded py-1",
                  scan.state === "aligning"
                    ? "bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/60"
                    : "bg-white/[0.04] text-amber-50/40",
                )}
              >
                {str.scanStep3}
              </span>
            </div>

            {/* Stage 1: Live Scanning — shows how much of the room & each wall has been scanned */}
            {scan.state === "scanning" && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 font-semibold text-amber-200">
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-amber-400 shadow-[0_0_10px_#f59e0b]" />
                    {str.scanCoverage}: {pct(scan.coverage)}
                  </span>
                  <span className="tabular-nums text-[10px] text-amber-100/70">
                    {fmtTime(scan.durationSec - scan.elapsedSec)} · {Math.round(scan.yawDeg)}°/{Math.round(scan.pitchDeg)}°
                  </span>
                </div>

                {/* Live Motion-Parallax Point Cloud & Unified Mesh counters */}
                <div className="grid grid-cols-2 gap-1.5 rounded border border-emerald-400/20 bg-black/45 px-2 py-1.5 text-[9.5px]">
                  <div>
                    <span className="block text-amber-50/45">{str.scanPointsLabel}</span>
                    <span className="font-semibold tabular-nums text-emerald-300">
                      {scan.pointsCount.toLocaleString()} pts
                    </span>
                  </div>
                  <div>
                    <span className="block text-amber-50/45">{str.scanMeshLabel}</span>
                    <span className="font-semibold tabular-nums text-amber-300">
                      {scan.trianglesCount.toLocaleString()} tri
                    </span>
                  </div>
                  <div className="col-span-2 flex items-center justify-between border-t border-white/10 pt-1 text-[9px]">
                    <span className={scan.motionParallaxActive ? "text-amber-300" : "text-emerald-300/75"}>
                      ● {scan.motionParallaxActive ? str.scanMotionBadge : str.scanStaticBadge}
                    </span>
                    <span className="text-amber-50/55">
                      {scan.planesCount} {str.scanPlanes} · {scan.pillarsCount} {str.scanPillars}
                    </span>
                  </div>
                </div>

                {/* 5-Sector Room Sweep Radar */}
                <div className="space-y-1">
                  <span className="block text-[9.5px] text-amber-50/55">{str.scanSectorsLabel}</span>
                  <div className="grid grid-cols-5 gap-1">
                    {scan.sectors.map((val, idx) => (
                      <div key={idx} className="space-y-1 text-center">
                        <div className="h-2 overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full transition-all duration-150"
                            style={{
                              width: `${Math.round(val * 100)}%`,
                              background: val > 0.65 ? "#f5b352" : "#34d399",
                            }}
                          />
                        </div>
                        <span className="block text-[8.5px] text-amber-50/45">
                          {["L2", "L1", "C", "R1", "R2"][idx]}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Per-surface architectural wall formation bars */}
                <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                  <Meter label={str.scanFloor} value={scan.floorPct} text={pct(scan.floorPct)} />
                  <Meter label={str.scanBackWall} value={scan.backWallPct} text={pct(scan.backWallPct)} />
                  <Meter label={str.scanSideWalls} value={scan.sideWallsPct} text={pct(scan.sideWallsPct)} />
                  <Meter label={str.scanCeiling} value={scan.ceilingPct} text={pct(scan.ceilingPct)} />
                </div>

                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  <Button primary className="col-span-2 !py-2" onClick={() => engine.current?.finishRoomScan()}>
                    {str.scanFinishNow}
                  </Button>
                  <Button className="!py-2" onClick={() => engine.current?.cancelRoomScan()}>
                    {str.scanCancel}
                  </Button>
                </div>
              </div>
            )}

            {/* Stage 2: Processing scanned room into 3D architectural planes */}
            {scan.state === "processing" && (
              <div className="space-y-2.5">
                <Meter
                  label={str.scanProcessing}
                  value={scan.progress}
                  alert
                  text={`${Math.round(scan.progress * 100)}%`}
                />
                <p className="text-[10.5px] leading-snug text-emerald-200/90">
                  {str.scanProcSteps[scan.processStep] ?? str.scanProcSteps[0]}
                </p>
                <div className="flex justify-between text-[9.5px] text-amber-50/50">
                  <span>{scan.planesCount} {str.scanPlanes}</span>
                  <span>{scan.pillarsCount} {str.scanPillars}</span>
                  <span>{str.scanHorizon} {pct(scan.detectedHorizon)}</span>
                </div>
              </div>
            )}

            {/* Stage 3: Match Camera Position & Angle to the Processed 3D Environment */}
            {scan.state === "aligning" && (
              <div className="space-y-2.5">
                <div>
                  <p className="font-semibold text-amber-200">{str.alignTitle}</p>
                  <p className="mt-0.5 text-[10px] leading-snug text-amber-50/55">{str.alignHint}</p>
                </div>

                <Slider
                  label={str.alignUnderlay}
                  value={settings.orientation.alignUnderlay}
                  min={0}
                  max={0.75}
                  format={pct}
                  onChange={(v) => setOri("alignUnderlay", v)}
                />
                <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                  <Slider
                    label={str.camPitch}
                    value={settings.orientation.camPitch}
                    min={-0.45}
                    max={0.45}
                    format={(v) => `${Math.round((v * 180) / Math.PI)}°`}
                    onChange={(v) => setOri("camPitch", v)}
                  />
                  <Slider
                    label={str.camYaw}
                    value={settings.orientation.camYaw}
                    min={-0.55}
                    max={0.55}
                    format={(v) => `${Math.round((v * 180) / Math.PI)}°`}
                    onChange={(v) => setOri("camYaw", v)}
                  />
                  <Slider
                    label={str.camRoll}
                    value={settings.orientation.camRoll}
                    min={-0.35}
                    max={0.35}
                    format={(v) => `${Math.round((v * 180) / Math.PI)}°`}
                    onChange={(v) => setOri("camRoll", v)}
                  />
                  <Slider
                    label={str.camFov}
                    value={settings.orientation.camFov}
                    min={38}
                    max={85}
                    step={1}
                    format={(v) => `${v}°`}
                    onChange={(v) => setOri("camFov", v)}
                  />
                  <Slider
                    label={str.floorY}
                    value={settings.orientation.floorY}
                    min={-5.5}
                    max={-2.5}
                    step={0.05}
                    format={(v) => `${v.toFixed(2)}m`}
                    onChange={(v) => setOri("floorY", v)}
                  />
                  <Slider
                    label={str.roomDepth}
                    value={settings.orientation.roomDepth}
                    min={4.5}
                    max={16}
                    step={0.25}
                    format={(v) => `${v.toFixed(1)}m`}
                    onChange={(v) => setOri("roomDepth", v)}
                  />
                </div>

                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  <Button onClick={() => engine.current?.autoMatchCameraToScan()} className="!px-1.5 text-[10px]">
                    {str.scanAutoMatch}
                  </Button>
                  <Button primary className="col-span-2 !py-2" onClick={() => engine.current?.confirmRoomAlignment()}>
                    {str.scanConfirmLive}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
        {!projector && isTouchMode && showPanel && (
          <div className="pointer-events-none absolute bottom-3 left-4 rounded border border-emerald-400/30 bg-black/70 px-3 py-1.5 text-[10px] text-emerald-200/85">
            {str.touchStageHint}
          </div>
        )}
        {!panel && !projector && !idle && (
          <Button onClick={() => setPanel(true)} className="absolute right-3 top-3 bg-black/75">
            {str.showConsole}
          </Button>
        )}
      </main>

      {/* Console panel (100% hidden in Projector Mode) */}
      {showPanel && (
        <aside className="flex h-[48%] w-full shrink-0 flex-col border-t border-amber-100/12 bg-[#090b0a] md:h-full md:w-[356px] md:border-l md:border-t-0">
          <header className="space-y-3 px-4 pb-3.5 pt-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="mt-0.5 h-3 w-3 rounded-full bg-gradient-to-br from-emerald-400 to-amber-400 shadow-[0_0_10px_rgba(52,211,153,0.65)]" />
                <div>
                  <h1 className="text-[15px] font-bold tracking-wider text-amber-100">VAKUUMS</h1>
                  <p className="text-[10px] text-amber-50/45">{str.subtitle}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => set("lang", settings.lang === "lv" ? "en" : "lv")}
                  className="rounded border border-amber-100/15 px-1.5 py-0.5 text-[10px] text-amber-200/75 hover:border-amber-200/40"
                >
                  {settings.lang.toUpperCase()}
                </button>
                <button
                  type="button"
                  onClick={() => setPanel(false)}
                  className="text-[10px] text-amber-50/45 hover:text-amber-200"
                >
                  {str.hide}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button primary onClick={connectOBS} title="O">
                {str.connectObs}
              </Button>
              <Button primary onClick={enterProjector} title="F">
                {str.projectorMode}
              </Button>
            </div>

            <div className="flex items-center gap-2 text-[10px] text-amber-50/65">
              <span
                className={cn(
                  "h-2 w-2 shrink-0 rounded-full",
                  live ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-amber-400 shadow-[0_0_8px_#f59e0b]",
                )}
              />
              <span className="truncate">
                {t ? `${t.label} · ${t.resolution} · ${Math.round(t.fps)} fps` : str.starting}
              </span>
            </div>

            {t?.error && (
              <p className="rounded border border-red-400/30 bg-red-500/10 p-2 text-[10px] leading-snug text-red-200">
                {t.error}
              </p>
            )}
          </header>

          <div className="console-scroll min-h-0 flex-1 overflow-y-auto">
            {/* Active Operator Monitor & Live QC Readouts */}
            <div className="space-y-3 px-4 pb-4">
              <canvas
                ref={monitor}
                width={320}
                height={180}
                className="w-full rounded border border-amber-100/15 bg-black"
              />
              <p className="text-[10px] leading-snug text-amber-50/42">{str.monitorHint}</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                <Meter label={str.autoGain} value={(t?.gain ?? 1) / 3.5} text={`×${(t?.gain ?? 1).toFixed(2)}`} />
                <Meter label={str.noiseGate} value={(t?.gate ?? 0) * 6} text={(t?.gate ?? 0).toFixed(3)} />
                <Meter label={str.motion} value={t?.energy ?? 0} text={pct(t?.energy ?? 0)} />
                <Meter
                  label={str.antiStrobe}
                  value={t?.strobe ? 1 : 0}
                  alert={t?.strobe}
                  text={t?.strobe ? str.holding : `${t?.strobes ?? 0} ${str.caught}`}
                />
              </div>
            </div>

            {/* 6 Architectural 3D Profiles */}
            <Section
              title={str.secProfiles}
              open
              aside={settings.autopilot ? `${str.nextIn} ${Math.ceil(t?.autopilotLeft ?? 0)} s` : undefined}
            >
              <div className="grid grid-cols-2 gap-2">
                {PROFILES.map((p, i) => (
                  <Button
                    key={p.nameEn}
                    active={settings.profile === i}
                    onClick={() => set("profile", i)}
                    className="!px-2 text-left"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          background: `linear-gradient(135deg, ${css(p.v.base)}, ${css(p.v.kineticHot)})`,
                          boxShadow: `0 0 8px ${css(p.v.base)}`,
                        }}
                      />
                      <span className="min-w-0">
                        <span className="block truncate">
                          {i + 1}. {settings.lang === "lv" ? p.nameLv : p.nameEn}
                        </span>
                        <span className="block truncate text-[9px] text-emerald-300/55">
                          {settings.lang === "lv" ? p.branchLv : p.branchEn}
                        </span>
                        <span className="block truncate text-[8.5px] text-amber-50/38">
                          {settings.lang === "lv" ? p.geometryLv : p.geometryEn}
                        </span>
                      </span>
                    </span>
                  </Button>
                ))}
              </div>
              <Toggle
                label={str.autopilot}
                hint={str.autopilotHint}
                checked={settings.autopilot}
                onChange={(v) => set("autopilot", v)}
              />
              <Slider
                label={str.autopilotHold}
                value={settings.autopilotSec}
                min={10}
                max={240}
                step={5}
                format={(v) => `${v} s`}
                onChange={(v) => set("autopilotSec", v)}
              />
              <Slider
                label={str.morphTime}
                value={settings.morphSec}
                min={1}
                max={20}
                step={0.5}
                format={(v) => `${v} s`}
                onChange={(v) => set("morphSec", v)}
              />
            </Section>

            {/* Universal Input Mode: Every Camera, Browser/Screen, Phone Wi-Fi, Touch, File, Demo */}
            <Section title={str.secSource} open aside={sourceTag}>
              <div className="grid grid-cols-3 gap-1.5">
                <Button active={t?.source === "demo"} onClick={() => engine.current?.useDemo()} className="!px-1.5">
                  {str.modeDemo}
                </Button>
                <Button
                  active={t?.source === "camera"}
                  onClick={() => void engine.current?.connectCamera(undefined, settings.facingMode).then(refreshDevices)}
                  className="!px-1.5"
                >
                  {str.modeCam}
                </Button>
                <Button onClick={connectOBS} className="!px-1.5">
                  {str.modeObs}
                </Button>
                <Button
                  active={t?.source === "screen"}
                  onClick={() => void engine.current?.connectScreenCapture()}
                  className="!px-1.5"
                >
                  {str.modeScreen}
                </Button>
                <Button
                  active={t?.source === "phone"}
                  onClick={() => engine.current?.connectPhoneStream()}
                  className="!px-1.5"
                >
                  {str.modePhone}
                </Button>
                <Button
                  active={t?.source === "touch"}
                  onClick={() => engine.current?.useTouchMode()}
                  className="!px-1.5"
                >
                  {str.modeTouch}
                </Button>
              </div>

              {/* Contextual inline quick-guide when Phone Wi-Fi camera input is selected */}
              {t?.source === "phone" && (
                <div className="space-y-2 rounded-lg border border-amber-400/35 bg-amber-950/20 p-2.5 text-[10px] leading-relaxed text-amber-50/80">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-200">{str.phoneGuideTitle}</span>
                    <span
                      className={cn(
                        "shrink-0 rounded px-1.5 py-0.5 text-[9px]",
                        (lanInfo?.phoneFrames ?? 0) > 0
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-amber-500/15 text-amber-300",
                      )}
                    >
                      {(lanInfo?.phoneFrames ?? 0) > 0 ? str.phoneGuideLive : str.phoneGuideWaiting}
                    </span>
                  </div>
                  <p className="text-amber-50/65">{str.phoneGuideStep1}</p>
                  {lanInfo ? (
                    <div className="space-y-1.5">
                      <p className="text-amber-50/65">{str.phoneGuideStep2}</p>
                      {(lanInfo.ips.length ? lanInfo.ips : ["localhost"]).map((ip) => {
                        const camUrl = lanInfo.httpsPort
                          ? `https://${ip}:${lanInfo.httpsPort}/?camera`
                          : `http://${ip}:${lanInfo.port}/?camera`;
                        return (
                          <div
                            key={ip}
                            className="flex items-center justify-between gap-1.5 rounded border border-amber-300/40 bg-black/70 px-2 py-1.5 font-semibold text-amber-200"
                          >
                            <span className="select-all truncate">{camUrl}</span>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(camUrl).catch(() => {});
                                setCopiedUrl(camUrl);
                                setTimeout(() => setCopiedUrl((u) => (u === camUrl ? null : u)), 1800);
                              }}
                              className="shrink-0 rounded border border-amber-300/35 bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] text-amber-100 hover:bg-amber-500/30"
                            >
                              {copiedUrl === camUrl ? str.copiedBtn : str.copyBtn}
                            </button>
                          </div>
                        );
                      })}
                      <p className="text-amber-50/65">{str.phoneGuideStep3}</p>
                    </div>
                  ) : (
                    <p className="text-amber-300/80">{str.phoneGuideOffline}</p>
                  )}
                </div>
              )}

              <div className="flex gap-1.5">
                <Button className="flex-1" onClick={unlockCameras}>
                  {str.unlockCameras}
                </Button>
              </div>

              <select
                aria-label="Camera device"
                className="w-full rounded border border-amber-100/15 bg-black px-2 py-2 text-[11px] text-amber-100"
                value=""
                onFocus={refreshDevices}
                onChange={(e) => {
                  if (e.target.value === "env") {
                    set("facingMode", "environment");
                    void engine.current?.connectCamera(undefined, "environment").then(refreshDevices);
                  } else if (e.target.value === "user") {
                    set("facingMode", "user");
                    void engine.current?.connectCamera(undefined, "user").then(refreshDevices);
                  } else if (e.target.value) {
                    void engine.current?.connectCamera(e.target.value);
                  }
                }}
              >
                <option value="">
                  {str.chooseCamera} ({devices.length})
                </option>
                <option value="env">{str.rearCam} (environment)</option>
                <option value="user">{str.frontCam} (user / selfie)</option>
                {devices.map((d, i) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Kamera ${i + 1}`}
                  </option>
                ))}
              </select>

              <input
                ref={fileInput}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void engine.current?.loadVideoFile(f);
                  e.target.value = "";
                }}
              />
              <Button className="w-full" onClick={() => fileInput.current?.click()}>
                {str.loadVideoFile}
              </Button>
              <Toggle label={str.mirror} checked={settings.mirror} onChange={(v) => set("mirror", v)} />
              <Slider
                label={str.dewarp}
                value={settings.dewarp}
                min={0}
                max={0.6}
                onChange={(v) => set("dewarp", v)}
              />
              <Toggle
                label={str.demoStrobe}
                hint={str.demoStrobeHint}
                checked={settings.demoStrobe}
                onChange={(v) => set("demoStrobe", v)}
              />
            </Section>

            {/* 3D Room Environment Scanner Mode (4-stage guided flow) */}
            <Section
              title={str.secScan}
              open
              aside={
                scan?.state === "scanning"
                  ? `${pct(scan.coverage)}`
                  : scan?.state === "processing"
                    ? str.scanProcessing
                    : scan?.state === "aligning"
                      ? str.scanAligning
                      : scan?.state === "mapped"
                        ? str.scanMapped
                        : str.scanIdle
              }
            >
              <p className="text-[10px] leading-snug text-amber-50/48">{str.scanHint}</p>

              {scan?.state === "scanning" ? (
                <div className="space-y-2.5 rounded border border-amber-400/35 bg-amber-500/[0.07] p-2.5">
                  <Button
                    primary
                    className="w-full !py-2.5"
                    onClick={() => engine.current?.finishRoomScan()}
                  >
                    {str.scanToggleStop}
                  </Button>
                  <Meter
                    label={`${str.scanActive} (${fmtTime(scan.durationSec - scan.elapsedSec)})`}
                    value={scan.coverage}
                    alert
                    text={pct(scan.coverage)}
                  />
                  <div className="flex items-center justify-between rounded bg-black/40 px-2 py-1 text-[9.5px] tabular-nums">
                    <span className="text-emerald-300">{scan.pointsCount.toLocaleString()} pts</span>
                    <span className="text-amber-300">{scan.trianglesCount.toLocaleString()} tri</span>
                    <span className="text-amber-50/60">
                      {Math.round(scan.yawDeg)}° / {Math.round(scan.pitchDeg)}°
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                    <Meter label={str.scanFloor} value={scan.floorPct} text={pct(scan.floorPct)} />
                    <Meter label={str.scanBackWall} value={scan.backWallPct} text={pct(scan.backWallPct)} />
                    <Meter label={str.scanSideWalls} value={scan.sideWallsPct} text={pct(scan.sideWallsPct)} />
                    <Meter label={str.scanCeiling} value={scan.ceilingPct} text={pct(scan.ceilingPct)} />
                  </div>
                  <Button className="w-full" onClick={() => engine.current?.cancelRoomScan()}>
                    {str.scanCancel}
                  </Button>
                </div>
              ) : scan?.state === "processing" ? (
                <div className="space-y-2 rounded border border-amber-400/35 bg-amber-500/[0.07] p-2.5">
                  <Meter label={str.scanProcessing} value={scan.progress} alert text={pct(scan.progress)} />
                  <p className="text-[10px] text-emerald-200/85">
                    {str.scanProcSteps[scan.processStep] ?? str.scanProcSteps[0]}
                  </p>
                </div>
              ) : scan?.state === "aligning" ? (
                <div className="space-y-2 rounded border border-emerald-400/40 bg-emerald-500/[0.08] p-2.5">
                  <p className="text-[10.5px] font-semibold text-emerald-200">{str.alignTitle}</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button onClick={() => engine.current?.autoMatchCameraToScan()}>{str.scanAutoMatch}</Button>
                    <Button primary onClick={() => engine.current?.confirmRoomAlignment()}>
                      {str.scanConfirmLive}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {/* Prominent One-Click Scan Room Toggle Button */}
                  <Button
                    primary
                    className="w-full !py-2.5"
                    onClick={() => engine.current?.toggleRoomScan(settings.scanDurationSec)}
                  >
                    {str.scanToggleStart}
                  </Button>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button
                      active={settings.scanDurationSec === 120}
                      onClick={() => {
                        set("scanDurationSec", 120);
                        engine.current?.startRoomScan(120);
                      }}
                      className="!px-1.5 text-[10px]"
                    >
                      {str.scanStart2m}
                    </Button>
                    <Button
                      active={settings.scanDurationSec === 15}
                      onClick={() => {
                        set("scanDurationSec", 15);
                        engine.current?.startRoomScan(15);
                      }}
                      className="!px-1.5 text-[10px]"
                    >
                      {str.scanStart15s}
                    </Button>
                  </div>
                  <Button className="w-full" onClick={() => engine.current?.openRoomAlignment()}>
                    {str.scanOpenAlign}
                  </Button>
                </div>
              )}

              <Toggle
                label={str.roomMapOn}
                checked={settings.roomMapEnabled}
                onChange={(v) => set("roomMapEnabled", v)}
              />
              <div>
                <span className="mb-1.5 block text-[11px] text-amber-50/70">{str.roomRenderLabel}</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ["code", str.roomModeCode],
                      ["pointcloud", str.roomModeCloud],
                      ["polygon", str.roomModePoly],
                      ["hybrid", str.roomModeHybrid],
                    ] as const
                  ).map(([mode, lbl]) => (
                    <Button
                      key={mode}
                      active={settings.roomRenderMode === mode}
                      onClick={() => set("roomRenderMode", mode)}
                      className="!px-1.5"
                    >
                      {lbl}
                    </Button>
                  ))}
                </div>
              </div>
              <Slider
                label={str.roomPlaneStr}
                value={settings.roomPlaneStrength}
                min={0}
                max={1.8}
                onChange={(v) => set("roomPlaneStrength", v)}
              />
              <Slider
                label={str.spatialPlacement}
                value={settings.spatialPlacement}
                min={0}
                max={1.5}
                onChange={(v) => set("spatialPlacement", v)}
              />

              <input
                ref={mapInput}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    void f.text().then((txt) => engine.current?.importRoomMap(txt));
                  }
                  e.target.value = "";
                }}
              />
              <div className="grid grid-cols-3 gap-1.5">
                <Button onClick={exportMapFile} className="!px-1.5 text-[10px]">
                  {str.exportMap}
                </Button>
                <Button onClick={() => mapInput.current?.click()} className="!px-1.5 text-[10px]">
                  {str.importMap}
                </Button>
                <Button onClick={() => engine.current?.resetRoomMap()} className="!px-1.5 text-[10px]">
                  {str.resetMap}
                </Button>
              </div>
            </Section>

            {/* Orientation & Camera-to-Scene Matching */}
            <Section title={str.secOrientation} aside={`${settings.orientation.camFov}°`}>
              <Toggle
                label={str.showGuide}
                hint={str.showGuideHint}
                checked={settings.orientation.showGuide}
                onChange={(v) => setOri("showGuide", v)}
              />
              <Slider
                label={str.camPitch}
                value={settings.orientation.camPitch}
                min={-0.45}
                max={0.45}
                format={(v) => `${Math.round((v * 180) / Math.PI)}°`}
                onChange={(v) => setOri("camPitch", v)}
              />
              <Slider
                label={str.camRoll}
                value={settings.orientation.camRoll}
                min={-0.35}
                max={0.35}
                format={(v) => `${Math.round((v * 180) / Math.PI)}°`}
                onChange={(v) => setOri("camRoll", v)}
              />
              <Slider
                label={str.camYaw}
                value={settings.orientation.camYaw}
                min={-0.55}
                max={0.55}
                format={(v) => `${Math.round((v * 180) / Math.PI)}°`}
                onChange={(v) => setOri("camYaw", v)}
              />
              <Slider
                label={str.camHeight}
                value={settings.orientation.camHeight}
                min={0.8}
                max={4.2}
                step={0.05}
                format={(v) => `${v.toFixed(2)} m`}
                onChange={(v) => setOri("camHeight", v)}
              />
              <Slider
                label={str.camFov}
                value={settings.orientation.camFov}
                min={38}
                max={85}
                step={1}
                format={(v) => `${v}°`}
                onChange={(v) => setOri("camFov", v)}
              />
              <Slider
                label={str.horizonY}
                value={settings.orientation.horizonY}
                min={0.22}
                max={0.78}
                format={pct}
                onChange={(v) => setOri("horizonY", v)}
              />
              <Slider
                label={str.floorY}
                value={settings.orientation.floorY}
                min={-5.5}
                max={-2.5}
                step={0.05}
                format={(v) => `${v.toFixed(2)} m`}
                onChange={(v) => setOri("floorY", v)}
              />
              <Slider
                label={str.roomDepth}
                value={settings.orientation.roomDepth}
                min={4.5}
                max={16}
                step={0.25}
                format={(v) => `${v.toFixed(1)} m`}
                onChange={(v) => setOri("roomDepth", v)}
              />
              <Toggle
                label={str.useGyro}
                checked={settings.orientation.useGyro}
                onChange={(v) => setOri("useGyro", v)}
              />
              <Button className="w-full" onClick={() => set("orientation", { ...DEFAULT_ORIENTATION })}>
                {str.resetOrientation}
              </Button>
            </Section>

            {/* Active Operator */}
            <Section
              title={str.secOperator}
              aside={settings.operatorOn ? `×${(t?.zoom ?? 1).toFixed(2)} · ${t?.clusters ?? 0}` : "off"}
            >
              <Toggle
                label={str.autoTrack}
                hint={str.autoTrackHint}
                checked={settings.operatorOn}
                onChange={(v) => set("operatorOn", v)}
              />
              <Slider
                label={str.maxZoom}
                value={settings.maxZoom}
                min={1}
                max={3}
                format={(v) => `×${v.toFixed(2)}`}
                onChange={(v) => set("maxZoom", v)}
              />
              <Slider
                label={str.cameraGlide}
                value={settings.operatorEase}
                min={0.5}
                max={8}
                step={0.1}
                format={(v) => `${v.toFixed(1)} s`}
                onChange={(v) => set("operatorEase", v)}
              />
            </Section>

            {/* QC Supervisor */}
            <Section title={str.secQc}>
              <Toggle label={str.autoGain} checked={settings.autoGain} onChange={(v) => set("autoGain", v)} />
              {!settings.autoGain && (
                <Slider
                  label={str.manualGain}
                  value={settings.gain}
                  min={0.5}
                  max={4}
                  onChange={(v) => set("gain", v)}
                />
              )}
              <Slider
                label={str.noiseGate}
                value={settings.noiseGate}
                min={0.01}
                max={0.15}
                step={0.005}
                format={(v) => v.toFixed(3)}
                onChange={(v) => set("noiseGate", v)}
              />
              <Toggle
                label={str.antiStrobe}
                hint={str.antiStrobeHint}
                checked={settings.antiStrobe}
                onChange={(v) => set("antiStrobe", v)}
              />
            </Section>

            {/* Silhouettes, Gold Light Rays & Kinetic Amber */}
            <Section title={str.secAlchemy}>
              <Button className="w-full" onClick={() => engine.current?.captureBackground()} title="B">
                {str.captureFloor}
              </Button>
              <Slider label={str.lightRays} value={settings.lightRays} min={0} max={2.2} onChange={(v) => set("lightRays", v)} />
              <Slider label={str.lumaKey} value={settings.lumaKey} min={0} max={1} onChange={(v) => set("lumaKey", v)} />
              <Slider
                label={str.bgMemory}
                value={settings.bgMemory}
                min={5}
                max={180}
                step={5}
                format={(v) => `${v} s`}
                onChange={(v) => set("bgMemory", v)}
              />
              <div>
                <span className="mb-1.5 block text-[11px] text-amber-50/70">{str.density}</span>
                <div className="grid grid-cols-4 gap-1">
                  {[144, 192, 240, 288].map((d) => (
                    <Button key={d} active={settings.density === d} onClick={() => set("density", d)} className="!px-1">
                      {d}
                    </Button>
                  ))}
                </div>
              </div>
              <Slider
                label={str.kineticTrail}
                value={settings.trail}
                min={0.2}
                max={4.5}
                step={0.05}
                format={(v) => `${v.toFixed(2)} s`}
                onChange={(v) => set("trail", v)}
              />
              <Slider
                label={str.kineticWarmth}
                value={settings.kineticWarmth}
                min={0}
                max={2.2}
                onChange={(v) => set("kineticWarmth", v)}
              />
              <Slider label={str.relief} value={settings.relief} min={0} max={2} onChange={(v) => set("relief", v)} />
              <Slider
                label={str.rainSpeed}
                value={settings.rainSpeed}
                min={0.08}
                max={3.5}
                step={0.02}
                format={(v) => `×${v.toFixed(2)}`}
                onChange={(v) => set("rainSpeed", v)}
              />
              <Slider
                label={str.lineDensity}
                value={settings.lineDensity}
                min={0.25}
                max={1.8}
                format={pct}
                onChange={(v) => set("lineDensity", v)}
              />
              <Slider label={str.airRain} value={settings.airRain} min={0} max={2.2} onChange={(v) => set("airRain", v)} />
              <Slider
                label={str.deityParticles}
                value={settings.deityParticles}
                min={0}
                max={2.2}
                onChange={(v) => set("deityParticles", v)}
              />
            </Section>

            {/* Optics, Smooth Penumbra Shadows & Interactive 3D Sacred Geometry */}
            <Section title={str.secOptics}>
              <Slider label={str.dofStrength} value={settings.dofStrength} min={0} max={2.0} onChange={(v) => set("dofStrength", v)} />
              <Toggle
                label={str.dofAutoFocus}
                hint={str.dofAutoFocusHint}
                checked={settings.dofAutoFocus}
                onChange={(v) => set("dofAutoFocus", v)}
              />
              <Slider
                label={str.dofFocus}
                value={settings.dofFocusOffset}
                min={-8}
                max={8}
                step={0.1}
                format={(v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)} m`}
                onChange={(v) => set("dofFocusOffset", v)}
              />
              <Slider
                label={str.vintageWarmth}
                value={settings.vintageWarmth}
                min={0}
                max={2.0}
                onChange={(v) => set("vintageWarmth", v)}
              />
              <Slider
                label={str.saturation}
                value={settings.saturation}
                min={0.2}
                max={2.0}
                format={pct}
                onChange={(v) => set("saturation", v)}
              />
              <Slider
                label={str.crtMicroMask}
                value={settings.crtMicroMask}
                min={0}
                max={1.8}
                format={pct}
                onChange={(v) => set("crtMicroMask", v)}
              />
              <Slider label={str.shadows} value={settings.shadows} min={0} max={1.6} onChange={(v) => set("shadows", v)} />
              <Slider
                label={str.shadowSoftness}
                value={settings.shadowSoftness}
                min={0.2}
                max={2.2}
                onChange={(v) => set("shadowSoftness", v)}
              />
              <Slider label={str.reflections} value={settings.reflections} min={0} max={2} onChange={(v) => set("reflections", v)} />
              <Slider label={str.geometry} value={settings.geometry} min={0} max={2} onChange={(v) => set("geometry", v)} />
              <Slider
                label={str.geoInteraction}
                value={settings.geoInteraction}
                min={0}
                max={2.2}
                onChange={(v) => set("geoInteraction", v)}
              />
              <Slider label={str.glow} value={settings.glow} min={0} max={2.2} onChange={(v) => set("glow", v)} />
              <Slider label={str.anamorphicFlare} value={settings.anamorphicFlare} min={0} max={2.2} onChange={(v) => set("anamorphicFlare", v)} />
              <Slider label={str.scanlines} value={settings.scanlines} min={0} max={0.8} onChange={(v) => set("scanlines", v)} />
              <Slider label={str.exposure} value={settings.exposure} min={0.45} max={1.8} onChange={(v) => set("exposure", v)} />
              <Slider label={str.drift} value={settings.drift} min={0} max={2} onChange={(v) => set("drift", v)} />
              <Slider
                label={str.renderScale}
                value={settings.renderScale}
                min={0.5}
                max={1.25}
                step={0.05}
                format={(v) =>
                  t && Math.abs(t.effectiveScale - v) > 0.02
                    ? `${pct(v)} (${pct(t.effectiveScale)})`
                    : pct(v)
                }
                onChange={(v) => set("renderScale", v)}
              />
              <Toggle
                label={str.fpsGuard}
                hint={str.fpsGuardHint}
                checked={settings.autoFpsGuard}
                onChange={(v) => set("autoFpsGuard", v)}
              />
              <Button className="w-full" onClick={() => engine.current?.resetOrbit()}>
                {str.resetOrbit}
              </Button>
            </Section>

            {/* 1,111 Old Latvian Blessings + Custom Mantras */}
            <Section title={str.secMantras} aside={settings.useOldLatvian1111 ? "1111 active" : "custom"}>
              <Toggle
                label={str.use1111Label}
                hint={str.use1111Hint}
                checked={settings.useOldLatvian1111}
                onChange={(v) => set("useOldLatvian1111", v)}
              />
              <Slider
                label={str.mantraShare}
                value={settings.mantraShare}
                min={0}
                max={1}
                format={pct}
                onChange={(v) => set("mantraShare", v)}
              />
              <p className="text-[10px] leading-snug text-amber-50/45">{str.mantrasHint}</p>
              <textarea
                aria-label="Mantras"
                rows={6}
                value={settings.mantras}
                onChange={(e) => set("mantras", e.target.value)}
                spellCheck={false}
                className="w-full resize-y rounded border border-amber-100/15 bg-black p-2 text-[11px] uppercase leading-relaxed text-amber-100 outline-none focus:border-amber-300/60"
              />
            </Section>

            {/* Local Wi-Fi Remote & Phone Camera Bridge */}
            <Section title={str.secWifi} aside={lanInfo ? `${lanInfo.clients} LAN` : "offline"}>
              <p className="text-[10px] leading-snug text-amber-50/50">{str.wifiHint}</p>
              {lanInfo ? (
                <div className="space-y-2">
                  {(lanInfo.ips.length ? lanInfo.ips : ["localhost"]).map((ip) => {
                    const remoteUrl = `http://${ip}:${lanInfo.port}/?remote`;
                    const camUrl = lanInfo.httpsPort
                      ? `https://${ip}:${lanInfo.httpsPort}/?camera`
                      : `http://${ip}:${lanInfo.port}/?camera`;
                    return (
                      <div key={ip} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 rounded border border-amber-400/35 bg-amber-950/25 px-2.5 py-2 text-[10.5px] text-amber-200">
                          <span className="truncate" title={camUrl}>
                            📷 {camUrl}
                          </span>
                          <a
                            href={camUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 text-[10px] text-amber-300 underline"
                          >
                            {str.openRemote}
                          </a>
                        </div>
                        <div className="flex items-center justify-between gap-2 rounded border border-emerald-400/25 bg-emerald-950/25 px-2.5 py-2 text-[10.5px] text-emerald-200">
                          <span className="truncate" title={remoteUrl}>
                            🎛 {remoteUrl}
                          </span>
                          <a
                            href={remoteUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 text-[10px] text-amber-300 underline"
                          >
                            {str.openRemote}
                          </a>
                        </div>
                      </div>
                    );
                  })}
                  <p className="text-[10px] text-amber-50/45">
                    {lanInfo.clients} {str.wifiDevices}
                  </p>
                </div>
              ) : (
                <p className="text-[10px] text-amber-200/60">{str.wifiOffline}</p>
              )}
            </Section>

            <div className="space-y-3 border-t border-amber-100/10 p-4 text-[10px] leading-relaxed text-amber-50/42">
              <p>{str.keysHint}</p>
              <Button
                className="w-full"
                onClick={() =>
                  setSettings({
                    ...DEFAULT_SETTINGS,
                    orientation: { ...DEFAULT_ORIENTATION },
                    lang: settings.lang,
                    mantras: settings.mantras,
                    profile: settings.profile,
                  })
                }
              >
                {str.resetAll}
              </Button>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
