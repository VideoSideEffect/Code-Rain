import { useCallback, useEffect, useRef, useState } from "react";
import { PROFILES } from "../engine/profiles";
import { DEFAULT_SETTINGS, type FacingMode, type Settings } from "../engine/settings";
import type { Telemetry } from "../engine/engine";
import { useStrings } from "../i18n";
import { Button, Meter, Slider, Toggle } from "./controls";
import { cn } from "../utils/cn";

const css = (c: number[]) => `rgb(${c.map((v) => Math.round(v * 255)).join(",")})`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

/**
 * Touch-friendly Local Wi-Fi Remote Controller (opened at /?remote on phone/tablet).
 * Includes:
 * - Live Phone Camera Streaming over local Wi-Fi directly into the projector console
 * - Interactive 3D Touch Performance Pad
 * - 3D Room Scanner remote trigger
 * - 6 Architectural Profiles, Mantras editor, and Light/DoF/Geometry faders
 */
export function RemoteControl() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [connected, setConnected] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [camError, setCamError] = useState("");
  const [facing, setFacing] = useState<FacingMode>("environment");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const padRef = useRef<HTMLDivElement>(null);

  const t = useStrings(settings.lang);

  useEffect(() => {
    const es = new EventSource("/api/events");
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.addEventListener("state", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as Partial<Settings>;
        setSettings((prev) => ({
          ...prev,
          ...data,
          orientation: { ...prev.orientation, ...(data.orientation || {}) },
        }));
        setConnected(true);
      } catch {
        /* ignore */
      }
    });
    es.addEventListener("telemetry", (ev) => {
      try {
        setTelemetry(JSON.parse((ev as MessageEvent).data) as Telemetry);
      } catch {
        /* ignore */
      }
    });
    return () => es.close();
  }, []);

  const pushState = useCallback((next: Settings) => {
    void fetch("/api/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "state", payload: next }),
    }).catch(() => {});
  }, []);

  const sendAction = useCallback((action: string, extra?: Record<string, unknown>) => {
    void fetch("/api/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "action", payload: { action, ...extra } }),
    }).catch(() => {});
  }, []);

  const set = useCallback(
    <K extends keyof Settings>(key: K, value: Settings[K]) => {
      setSettings((prev) => {
        const next = { ...prev, [key]: value };
        pushState(next);
        return next;
      });
    },
    [pushState],
  );

  // Phone Camera -> Local Wi-Fi Frame Streamer
  const stopPhoneCam = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setStreaming(false);
  }, []);

  const startPhoneCam = useCallback(
    async (mode: FacingMode) => {
      stopPhoneCam();
      setCamError("");
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            "Pārlūks bloķē kameru bez HTTPS (izmanto localhost/HTTPS vai Skārienpaliktni zemāk).",
          );
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: mode }, width: { ideal: 640 }, height: { ideal: 360 } },
        });
        streamRef.current = stream;
        const vid = videoRef.current!;
        vid.srcObject = stream;
        await vid.play();
        setStreaming(true);
        sendAction("usePhoneStream");

        const snap = document.createElement("canvas");
        snap.width = 480;
        snap.height = 270;
        const ctx = snap.getContext("2d")!;
        let busy = false;
        timerRef.current = window.setInterval(() => {
          if (busy || vid.readyState < 2) return;
          busy = true;
          ctx.drawImage(vid, 0, 0, snap.width, snap.height);
          snap.toBlob(
            (blob) => {
              if (!blob) {
                busy = false;
                return;
              }
              void fetch("/api/phone-frame", {
                method: "POST",
                headers: { "Content-Type": "image/jpeg" },
                body: blob,
              })
                .catch(() => {})
                .finally(() => {
                  busy = false;
                });
            },
            "image/jpeg",
            0.72,
          );
        }, 75);
      } catch (e) {
        setCamError(e instanceof Error ? e.message : String(e));
      }
    },
    [stopPhoneCam, sendAction],
  );

  useEffect(() => () => stopPhoneCam(), [stopPhoneCam]);

  // Remote Touch Pad -> Live 3D kinetic sculpture on projector
  const sendTouch = useCallback((e: React.PointerEvent, down: boolean) => {
    const rect = padRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    void fetch("/api/command", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "touch", payload: { id: e.pointerId, x, y, down } }),
    }).catch(() => {});
  }, []);

  return (
    <div className="h-dvh w-screen overflow-y-auto bg-[#080a09] px-4 py-5 text-amber-50">
      <div className="mx-auto max-w-md space-y-4 pb-12">
        <header className="flex items-center justify-between border-b border-amber-100/15 pb-3">
          <div>
            <h1 className="text-sm font-bold tracking-wider text-amber-200">{t.remoteTitle}</h1>
            <div className="mt-1 flex items-center gap-2 text-[11px] text-amber-50/60">
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  connected ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : "bg-amber-400 animate-pulse",
                )}
              />
              <span>{connected ? t.remoteConnected : t.remoteWaiting}</span>
            </div>
          </div>
          <Button onClick={() => set("lang", settings.lang === "lv" ? "en" : "lv")}>
            {settings.lang.toUpperCase()}
          </Button>
        </header>

        {telemetry && (
          <div className="grid grid-cols-2 gap-3 rounded-lg border border-amber-100/10 bg-black/50 p-3">
            <Meter label="FPS" value={telemetry.fps / 60} text={`${Math.round(telemetry.fps)} fps`} />
            <Meter label={t.motion} value={telemetry.energy} text={pct(telemetry.energy)} />
            <Meter
              label={t.antiStrobe}
              value={telemetry.strobe ? 1 : 0}
              alert={telemetry.strobe}
              text={telemetry.strobe ? t.holding : `${telemetry.strobes} ${t.caught}`}
            />
            <Meter
              label={t.secScan}
              value={telemetry.scan.progress}
              text={
                telemetry.scan.state === "scanning"
                  ? `${Math.round(telemetry.scan.progress * 100)}%`
                  : telemetry.scan.state === "mapped"
                    ? t.scanMapped
                    : t.scanIdle
              }
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <Button primary className="py-2.5" onClick={() => sendAction("captureBackground")}>
            {t.captureFloor}
          </Button>
          <Button primary className="py-2.5" onClick={() => sendAction("toggleProjector")}>
            {t.projectorMode}
          </Button>
        </div>

        {/* Phone Camera Streamer + Live Touch Pad */}
        <section className="space-y-3 rounded-lg border border-emerald-400/20 bg-black/45 p-3.5">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-emerald-200/90">
            {t.phoneCamTitle}
          </h2>
          <video ref={videoRef} muted playsInline className={cn("w-full rounded border border-amber-100/15 bg-black", !streaming && "hidden")} />
          <div className="grid grid-cols-2 gap-2">
            <Button
              primary={!streaming}
              active={streaming}
              onClick={() => (streaming ? stopPhoneCam() : void startPhoneCam(facing))}
            >
              {streaming ? t.stopPhoneCam : t.startPhoneCam}
            </Button>
            <Button
              onClick={() => {
                const next: FacingMode = facing === "environment" ? "user" : "environment";
                setFacing(next);
                if (streaming) void startPhoneCam(next);
              }}
            >
              {t.flipLens} ({facing === "environment" ? "Back" : "Front"})
            </Button>
          </div>
          {camError && <p className="text-[10px] leading-snug text-amber-300/85">{camError}</p>}

          <div className="space-y-2 border-t border-amber-100/10 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-amber-100/85">{t.touchPadTitle}</span>
              <Button onClick={() => sendAction("useTouchMode")}>{t.useTouchOnProj}</Button>
            </div>
            <div
              ref={padRef}
              onPointerDown={(e) => {
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                sendTouch(e, true);
              }}
              onPointerMove={(e) => {
                if (e.buttons > 0 || e.pressure > 0) sendTouch(e, true);
              }}
              onPointerUp={(e) => sendTouch(e, false)}
              onPointerCancel={(e) => sendTouch(e, false)}
              className="grid h-36 w-full touch-none place-items-center rounded-lg border border-amber-300/30 bg-gradient-to-br from-emerald-950/35 via-black to-amber-950/35 p-4 text-center text-[10px] text-amber-100/50 select-none"
            >
              {t.touchPadHint}
            </div>
          </div>
        </section>

        {/* Remote 3D Room Scanner Control */}
        <section className="space-y-2.5 rounded-lg border border-amber-100/10 bg-black/40 p-3.5">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-amber-200/85">
            {t.secScan}
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <Button primary onClick={() => sendAction("startScan", { durationSec: 120 })}>
              {t.scanStart2m}
            </Button>
            <Button onClick={() => sendAction("startScan", { durationSec: 15 })}>
              {t.scanStart15s}
            </Button>
          </div>
          {telemetry?.scan.state === "scanning" && (
            <Button active className="w-full" onClick={() => sendAction("finishScan")}>
              {t.scanFinishNow} ({Math.round(telemetry.scan.coverage * 100)}%)
            </Button>
          )}
          {telemetry?.scan.state === "aligning" && (
            <Button primary className="w-full" onClick={() => sendAction("confirmAlignment")}>
              {t.scanConfirmLive}
            </Button>
          )}
          {telemetry?.scan.state === "mapped" && (
            <Button className="w-full" onClick={() => sendAction("openAlignment")}>
              {t.scanOpenAlign}
            </Button>
          )}
        </section>

        {/* 6 Architectural Profiles */}
        <section className="space-y-3 rounded-lg border border-amber-100/10 bg-black/40 p-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-amber-200/85">
              {t.secProfiles}
            </h2>
            <span className="text-[10px] text-emerald-300/70">
              {settings.autopilot && telemetry ? `${t.nextIn} ${Math.ceil(telemetry.autopilotLeft)}s` : ""}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {PROFILES.map((p, i) => (
              <Button
                key={p.nameEn}
                active={settings.profile === i}
                onClick={() => set("profile", i)}
                className="py-2 text-left"
              >
                <span className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{
                      background: `linear-gradient(135deg, ${css(p.v.base)}, ${css(p.v.kineticHot)})`,
                      boxShadow: `0 0 8px ${css(p.v.base)}`,
                    }}
                  />
                  <span className="min-w-0">
                    <span className="block truncate">{settings.lang === "lv" ? p.nameLv : p.nameEn}</span>
                    <span className="block truncate text-[9px] text-amber-50/45">
                      {settings.lang === "lv" ? p.branchLv : p.branchEn}
                    </span>
                  </span>
                </span>
              </Button>
            ))}
          </div>
          <Toggle label={t.autopilot} checked={settings.autopilot} onChange={(v) => set("autopilot", v)} />
        </section>

        {/* Live 1,111 Old Latvian Blessings + Custom Mantras */}
        <section className="space-y-3 rounded-lg border border-amber-100/10 bg-black/40 p-3.5">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-amber-200/85">
            {t.secMantras}
          </h2>
          <Toggle
            label={t.use1111Label}
            checked={settings.useOldLatvian1111}
            onChange={(v) => set("useOldLatvian1111", v)}
          />
          <Slider
            label={t.mantraShare}
            value={settings.mantraShare}
            min={0}
            max={1}
            format={pct}
            onChange={(v) => set("mantraShare", v)}
          />
          <textarea
            rows={5}
            value={settings.mantras}
            onChange={(e) => set("mantras", e.target.value)}
            spellCheck={false}
            className="w-full rounded border border-amber-100/15 bg-black p-2.5 text-[12px] uppercase leading-relaxed text-amber-100 outline-none focus:border-amber-300/60"
          />
        </section>

        {/* Atmosphere & Lighting */}
        <section className="space-y-3 rounded-lg border border-amber-100/10 bg-black/40 p-3.5">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-amber-200/85">
            {t.secAlchemy}
          </h2>
          <Slider label={t.rainSpeed} value={settings.rainSpeed} min={0.08} max={3.5} step={0.02} format={(v) => `×${v.toFixed(2)}`} onChange={(v) => set("rainSpeed", v)} />
          <Slider label={t.lineDensity} value={settings.lineDensity} min={0.25} max={1.8} format={pct} onChange={(v) => set("lineDensity", v)} />
          <Slider label={t.deityParticles} value={settings.deityParticles} min={0} max={2.2} onChange={(v) => set("deityParticles", v)} />
          <Slider label={t.saturation} value={settings.saturation} min={0.2} max={2.0} format={pct} onChange={(v) => set("saturation", v)} />
          <Slider label={t.crtMicroMask} value={settings.crtMicroMask} min={0} max={1.8} format={pct} onChange={(v) => set("crtMicroMask", v)} />
          <Slider label={t.lightRays} value={settings.lightRays} min={0} max={2.2} onChange={(v) => set("lightRays", v)} />
          <Slider label={t.kineticWarmth} value={settings.kineticWarmth} min={0} max={2.2} onChange={(v) => set("kineticWarmth", v)} />
          <Slider label={t.spatialPlacement} value={settings.spatialPlacement} min={0} max={1.5} onChange={(v) => set("spatialPlacement", v)} />
          <Slider label={t.geoInteraction} value={settings.geoInteraction} min={0} max={2.0} onChange={(v) => set("geoInteraction", v)} />
          <Slider label={t.dofStrength} value={settings.dofStrength} min={0} max={2.0} onChange={(v) => set("dofStrength", v)} />
          <Slider label={t.glow} value={settings.glow} min={0} max={2.2} onChange={(v) => set("glow", v)} />
        </section>
      </div>
    </div>
  );
}
