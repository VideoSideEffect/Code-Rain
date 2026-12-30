import { Analyzer } from "./analyzer";
import { DemoDancefloor } from "./demoDancefloor";
import { GEO_SHAPES, buildGeoVolume } from "./geometry";
import { PROFILES, blendProfiles } from "./profiles";
import { Renderer, type CameraFrame, type ScanViewMode } from "./renderer";
import { RoomScanner, type ScanTelemetry } from "./roomScanner";
import type { FacingMode, InputMode, RoomOrientation, Settings } from "./settings";
import { TouchInputCanvas } from "./touchCanvas";

export interface Telemetry {
  fps: number;
  effectiveScale: number;
  source: InputMode;
  label: string;
  resolution: string;
  status: string;
  error: string;
  gain: number;
  gate: number;
  noise: number;
  strobe: boolean;
  strobes: number;
  energy: number;
  zoom: number;
  clusters: number;
  autopilotLeft: number;
  scan: ScanTelemetry;
  scanViewMode: ScanViewMode;
  orbitActive: boolean;
}

type Vec3 = [number, number, number];

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function norm3(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

function rotateAroundAxis(v: Vec3, axis: Vec3, ang: number): Vec3 {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const dot = axis[0] * v[0] + axis[1] * v[1] + axis[2] * v[2];
  const cr = cross3(axis, v);
  return [
    v[0] * c + cr[0] * s + axis[0] * dot * (1 - c),
    v[1] * c + cr[1] * s + axis[1] * dot * (1 - c),
    v[2] * c + cr[2] * s + axis[2] * dot * (1 - c),
  ];
}

const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const oneHot = (i: number) => PROFILES.map((_, k) => (k === i ? 1 : 0));

export class Engine {
  private canvas = document.createElement("canvas");
  private container: HTMLElement;
  private renderer: Renderer;
  private analyzer = new Analyzer();
  private demo = new DemoDancefloor();
  private touch = new TouchInputCanvas();
  private scanner = new RoomScanner();

  private video = document.createElement("video");
  private phoneCanvas = document.createElement("canvas");
  private phoneCtx: CanvasRenderingContext2D;
  private phoneFrameReady = false;
  private phoneFetching = false;
  private phoneFetchStartMs = 0;
  private phoneSeq = 0;
  private phoneLastRecvMs = 0;
  private phoneConnectedAtMs = 0;
  private phoneFallbackActive = false;

  private stream: MediaStream | null = null;
  private fileUrl: string | null = null;
  private settings: Settings;
  private projectorMode = false;
  private onProfile: (i: number) => void;
  private onOrientationCalibrated?: (patch: Partial<RoomOrientation>) => void;

  private source: InputMode = "demo";
  private label = "Demo dancflors";
  private status = "Demo dancflors aktīvs";
  private error = "";
  private wantObs = false;

  private raf = 0;
  private last = performance.now();
  private time = 0;
  private rainT = 40;
  private echoPhase = 0;
  private volW: number[] = [];
  private volClock = 1;
  private frameClock = 1;
  private lastVideoTime = -1;
  private sinceFrame = 0;
  private needsReset = true;
  private crop: number[] = [0, 0, 1, 1];
  private fps = 60;

  private adaptiveScale = 1.0;
  private lowFpsSec = 0;
  private highFpsSec = 0;

  // Pivot-based 3D camera orbit & pan state (orbits around exact clicked 3D world point!)
  private userCamActive = false;
  private userCamTarget: Vec3 = [0, 1.25, 16.4];
  private userCamCurr: Vec3 = [0, 1.25, 16.4];
  private userLookTarget: Vec3 = [0, -0.25, 0];
  private userLookCurr: Vec3 = [0, -0.25, 0];
  private activePivot: Vec3 = [0, -0.25, 0];
  private pivotDragging = false;
  private pivotGlow = 0;
  private lastCamFrame: CameraFrame | null = null;
  private scanViewMode: ScanViewMode = "camera";
  private gyroOffset = { pitch: 0, roll: 0, yaw: 0 };

  private weights: number[];
  private from: number[];
  private to: number[];
  private morph = 1;
  private profile: number;
  private autoClock = 0;
  private resizer: ResizeObserver;
  private connectId = 0;

  constructor(
    container: HTMLElement,
    settings: Settings,
    onProfile: (i: number) => void,
    onOrientationCalibrated?: (patch: Partial<RoomOrientation>) => void,
  ) {
    this.container = container;
    this.settings = settings;
    this.onProfile = onProfile;
    this.onOrientationCalibrated = onOrientationCalibrated;
    this.profile = settings.profile;
    this.weights = oneHot(this.profile);
    this.from = this.weights;
    this.to = this.weights;

    this.phoneCanvas.width = 480;
    this.phoneCanvas.height = 270;
    this.phoneCtx = this.phoneCanvas.getContext("2d")!;

    this.canvas.style.cssText = "width:100%;height:100%;display:block";
    container.appendChild(this.canvas);
    try {
      this.renderer = new Renderer(this.canvas);
    } catch (e) {
      this.canvas.remove();
      throw e;
    }
    this.renderer.setDensity(settings.density);
    this.renderer.setMantras(settings.mantras, settings.useOldLatvian1111);
    this.renderer.setGeoVolume(buildGeoVolume(this.weights, 1 + settings.geoInteraction * 0.5));
    this.volW = [...this.weights];
    this.renderer.uploadRoomMap(this.scanner.mapRGBA);
    this.renderer.uploadScanMesh(this.scanner.scanPosRGBA, this.scanner.scanMetaRGBA);
    this.scanner.dirty = false;
    this.scanner.scanMeshDirty = false;

    this.video.muted = true;
    this.video.playsInline = true;
    this.video.loop = true;

    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(container);
    this.resize();

    this.canvas.addEventListener("webglcontextlost", this.onLost);
    this.canvas.addEventListener("webglcontextrestored", this.onRestored);
    navigator.mediaDevices?.addEventListener?.("devicechange", this.onDevices);
    window.addEventListener("deviceorientation", this.onGyro);
    this.raf = requestAnimationFrame(this.tick);
  }

  private onLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.raf);
  };

  private onRestored = () => {
    this.renderer = new Renderer(this.canvas);
    this.renderer.setDensity(this.settings.density);
    this.renderer.setMantras(this.settings.mantras, this.settings.useOldLatvian1111);
    this.renderer.setGeoVolume(buildGeoVolume(this.weights, 1 + this.settings.geoInteraction * 0.5));
    this.renderer.uploadRoomMap(this.scanner.mapRGBA);
    this.renderer.uploadScanMesh(this.scanner.scanPosRGBA, this.scanner.scanMetaRGBA);
    this.needsReset = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  };

  private onDevices = () => {
    if (this.wantObs && this.source !== "camera") void this.connectOBS();
  };

  private onGyro = (e: DeviceOrientationEvent) => {
    if (!this.settings.orientation.useGyro) {
      this.gyroOffset = { pitch: 0, roll: 0, yaw: 0 };
      return;
    }
    const beta = ((e.beta ?? 90) - 90) * (Math.PI / 180);
    const gamma = (e.gamma ?? 0) * (Math.PI / 180);
    this.gyroOffset.pitch = Math.max(-0.4, Math.min(0.4, beta * 0.6));
    this.gyroOffset.roll = Math.max(-0.32, Math.min(0.32, -gamma * 0.5));
  };

  private resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const scale = this.settings.renderScale * (this.settings.autoFpsGuard ? this.adaptiveScale : 1.0);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5) * scale;
    const cap = Math.min(1, 2560 / Math.max(1, w * dpr));
    this.canvas.width = Math.max(2, Math.round(w * dpr * cap));
    this.canvas.height = Math.max(2, Math.round(h * dpr * cap));
  }

  setProjectorMode(active: boolean) {
    this.projectorMode = active;
  }

  setScanViewMode(mode: ScanViewMode) {
    this.scanViewMode = mode;
    if (mode === "camera") {
      this.userCamActive = false;
      this.pivotDragging = false;
      this.pivotGlow = 0;
    } else if (mode === "orbit3d" && !this.userCamActive) {
      const ori = this.settings.orientation;
      this.userCamTarget = [0, ori.floorY + 5.6, 15.2];
      this.userCamCurr = [...this.userCamTarget];
      this.userLookTarget = [0, ori.floorY + 2.4, -1.5];
      this.userLookCurr = [...this.userLookTarget];
      this.activePivot = [...this.userLookTarget];
      this.userCamActive = true;
    }
  }

  /** Raycasts normalized viewport point (nx, ny) into the 3D scene to find the exact world pivot! */
  private pickPivotAt(nx: number, ny: number): Vec3 {
    const cf = this.lastCamFrame;
    if (!cf) return [0, -0.25, 0];

    const ndcX = nx * 2 - 1;
    const ndcY = 1 - ny * 2;
    const tanY = Math.tan((cf.fov * Math.PI) / 360);
    const tanX = tanY * cf.aspect;
    const dir = norm3([
      cf.forward[0] + cf.right[0] * (ndcX * tanX) + cf.up[0] * (ndcY * tanY),
      cf.forward[1] + cf.right[1] * (ndcX * tanX) + cf.up[1] * (ndcY * tanY),
      cf.forward[2] + cf.right[2] * (ndcX * tanX) + cf.up[2] * (ndcY * tanY),
    ]);

    // 1. Prefer hitting the real scanned 3D room mesh when available
    const meshHit = this.scanner.raycastWorldMesh(cf.eye, dir);
    if (meshHit) return meshHit;

    // 2. Intersect architectural reference planes (floor, dancer focal plane z=0, back wall)
    const floorY = this.settings.orientation.floorY;
    const backZ = -this.settings.orientation.roomDepth * 0.56;
    let bestT = Infinity;

    if (dir[1] < -0.025) {
      const tf = (floorY - cf.eye[1]) / dir[1];
      if (tf > 1.8 && tf < 30.0 && tf < bestT) bestT = tf;
    }
    if (Math.abs(dir[2]) > 0.04) {
      const tz0 = (0 - cf.eye[2]) / dir[2];
      if (tz0 > 1.8 && tz0 < 30.0 && tz0 < bestT) bestT = tz0;
      const tzb = (backZ - cf.eye[2]) / dir[2];
      if (tzb > 1.8 && tzb < 30.0 && tzb < bestT) bestT = tzb;
    }

    const fallbackDist = Math.max(
      4.0,
      Math.min(20.0, Math.hypot(cf.target[0] - cf.eye[0], cf.target[1] - cf.eye[1], cf.target[2] - cf.eye[2])),
    );
    const t = Number.isFinite(bestT) ? bestT : fallbackDist;
    return [cf.eye[0] + dir[0] * t, cf.eye[1] + dir[1] * t, cf.eye[2] + dir[2] * t];
  }

  /** Anchors the orbit pivot to the exact 3D point under the cursor when mouse button is pressed (zero jump!). */
  beginOrbitAt(nx: number, ny: number) {
    if (
      (this.scanner.state === "scanning" || this.scanner.state === "processing") &&
      this.scanViewMode === "camera"
    ) {
      this.scanViewMode = "orbit3d";
    }
    const cf = this.lastCamFrame;
    if (cf && !this.userCamActive) {
      this.userCamTarget = [...cf.eye];
      this.userCamCurr = [...cf.eye];
      const lookDist = Math.hypot(
        cf.target[0] - cf.eye[0],
        cf.target[1] - cf.eye[1],
        cf.target[2] - cf.eye[2],
      );
      if (lookDist < 3.0) {
        // Normalize look distance when transitioning out of 1m AR camera target
        this.userLookTarget = [
          cf.eye[0] + cf.forward[0] * 10.0,
          cf.eye[1] + cf.forward[1] * 10.0,
          cf.eye[2] + cf.forward[2] * 10.0,
        ];
      } else {
        this.userLookTarget = [...cf.target];
      }
      this.userLookCurr = [...this.userLookTarget];
      this.userCamActive = true;
    }
    this.activePivot = this.pickPivotAt(nx, ny);
    this.pivotDragging = true;
    this.pivotGlow = 1.0;
  }

  endOrbit() {
    this.pivotDragging = false;
  }

  /** Intuitive turntable orbit around the clicked 3D pivot point (drag right = scene turns right, drag down = tilt down). */
  orbitBy(dx: number, dy: number) {
    if (!this.userCamActive) this.beginOrbitAt(0.5, 0.5);
    const P = this.activePivot;
    let vCam: Vec3 = [
      this.userCamTarget[0] - P[0],
      this.userCamTarget[1] - P[1],
      this.userCamTarget[2] - P[2],
    ];
    let vLook: Vec3 = [
      this.userLookTarget[0] - P[0],
      this.userLookTarget[1] - P[1],
      this.userLookTarget[2] - P[2],
    ];

    // 1. Horizontal turntable yaw around world Y axis (dragging right -> scene turns right)
    const dYaw = -dx * 0.0055;
    const yAxis: Vec3 = [0, 1, 0];
    vCam = rotateAroundAxis(vCam, yAxis, dYaw);
    vLook = rotateAroundAxis(vLook, yAxis, dYaw);

    // 2. Vertical pitch around camera's local right axis (dragging down -> camera elevates, top tilts toward viewer)
    const fwd = norm3([vLook[0] - vCam[0], vLook[1] - vCam[1], vLook[2] - vCam[2]]);
    const currElev = Math.asin(Math.max(-0.99, Math.min(0.99, -fwd[1])));
    const nextElev = Math.max(-1.24, Math.min(1.32, currElev + dy * 0.0046));
    const dPitch = -(nextElev - currElev);
    const rightAxis = norm3(cross3(fwd, yAxis));
    vCam = rotateAroundAxis(vCam, rightAxis, dPitch);
    vLook = rotateAroundAxis(vLook, rightAxis, dPitch);

    this.userCamTarget = [P[0] + vCam[0], P[1] + vCam[1], P[2] + vCam[2]];
    this.userLookTarget = [P[0] + vLook[0], P[1] + vLook[1], P[2] + vLook[2]];
    this.pivotGlow = 1.0;
  }

  /** Smooth screen-plane panning (Right-drag or Shift+Left-drag). */
  panBy(dx: number, dy: number) {
    if (!this.userCamActive) this.beginOrbitAt(0.5, 0.5);
    const cf = this.lastCamFrame;
    if (!cf) return;
    const dist = Math.max(
      2.5,
      Math.hypot(
        this.userCamTarget[0] - this.activePivot[0],
        this.userCamTarget[1] - this.activePivot[1],
        this.userCamTarget[2] - this.activePivot[2],
      ),
    );
    const scale = dist * 0.0014;
    const sx = -cf.right[0] * dx * scale + cf.up[0] * dy * scale;
    const sy = -cf.right[1] * dx * scale + cf.up[1] * dy * scale;
    const sz = -cf.right[2] * dx * scale + cf.up[2] * dy * scale;
    this.userCamTarget = [this.userCamTarget[0] + sx, this.userCamTarget[1] + sy, this.userCamTarget[2] + sz];
    this.userLookTarget = [this.userLookTarget[0] + sx, this.userLookTarget[1] + sy, this.userLookTarget[2] + sz];
    this.activePivot = [this.activePivot[0] + sx, this.activePivot[1] + sy, this.activePivot[2] + sz];
    this.pivotGlow = 1.0;
  }

  /** Smooth dolly zoom toward/away from the point under the cursor. */
  zoomBy(deltaY: number, nx = 0.5, ny = 0.5) {
    if (
      (this.scanner.state === "scanning" || this.scanner.state === "processing") &&
      this.scanViewMode === "camera"
    ) {
      this.scanViewMode = "orbit3d";
    }
    const cf = this.lastCamFrame;
    if (cf && !this.userCamActive) {
      this.userCamTarget = [...cf.eye];
      this.userCamCurr = [...cf.eye];
      const lookDist = Math.hypot(
        cf.target[0] - cf.eye[0],
        cf.target[1] - cf.eye[1],
        cf.target[2] - cf.eye[2],
      );
      if (lookDist < 3.0) {
        // Normalize look distance when transitioning out of 1m AR camera target
        this.userLookTarget = [
          cf.eye[0] + cf.forward[0] * 10.0,
          cf.eye[1] + cf.forward[1] * 10.0,
          cf.eye[2] + cf.forward[2] * 10.0,
        ];
      } else {
        this.userLookTarget = [...cf.target];
      }
      this.userLookCurr = [...this.userLookTarget];
      this.userCamActive = true;
    }
    const P = this.pivotDragging ? this.activePivot : this.pickPivotAt(nx, ny);
    this.activePivot = P;
    const vx = this.userCamTarget[0] - P[0];
    const vy = this.userCamTarget[1] - P[1];
    const vz = this.userCamTarget[2] - P[2];
    const curD = Math.hypot(vx, vy, vz) || 1;
    const factor = Math.exp(Math.max(-180, Math.min(180, deltaY)) * 0.0012);
    const nextD = Math.max(1.8, Math.min(38.0, curD * factor));
    const ratio = nextD / curD;
    this.userCamTarget = [P[0] + vx * ratio, P[1] + vy * ratio, P[2] + vz * ratio];
    const lx = this.userLookTarget[0] - P[0];
    const ly = this.userLookTarget[1] - P[1];
    const lz = this.userLookTarget[2] - P[2];
    this.userLookTarget = [P[0] + lx * ratio, P[1] + ly * ratio, P[2] + lz * ratio];
    this.pivotGlow = Math.max(this.pivotGlow, 0.7);
  }

  resetOrbit() {
    this.userCamActive = false;
    this.pivotDragging = false;
    this.pivotGlow = 0;
    if (this.scanner.state === "scanning") {
      this.scanViewMode = "camera";
    }
  }

  injectTouch(id: number, nx: number, ny: number, down: boolean) {
    this.touch.inject(id, nx, ny, down);
  }

  getSourceKind(): InputMode {
    return this.source;
  }

  update(next: Settings) {
    const prev = this.settings;
    this.settings = next;
    if (next.mantras !== prev.mantras || next.useOldLatvian1111 !== prev.useOldLatvian1111) {
      this.renderer.setMantras(next.mantras, next.useOldLatvian1111);
    }
    if (next.density !== prev.density) this.renderer.setDensity(next.density);
    if (next.renderScale !== prev.renderScale || next.autoFpsGuard !== prev.autoFpsGuard) {
      if (!next.autoFpsGuard) this.adaptiveScale = 1.0;
      this.resize();
    }
    if (next.mirror !== prev.mirror || next.dewarp !== prev.dewarp) this.needsReset = true;
    if (next.profile !== this.profile) this.setProfile(next.profile);
    if (next.autopilot !== prev.autopilot) this.autoClock = 0;
  }

  private setProfile(i: number) {
    this.profile = i;
    this.from = [...this.weights];
    this.to = oneHot(i);
    this.morph = 0;
    this.autoClock = 0;
  }

  captureBackground() {
    this.needsReset = true;
    this.status = "Tukšā grīda fiksēta";
  }

  /* ── Motion-Driven 3D Room Scanner: One-Toggle Scan -> Unified Mesh -> Align / Live ── */
  toggleRoomScan(durationSec = 120) {
    if (this.scanner.state === "scanning") {
      this.finishRoomScan();
    } else if (this.scanner.state === "aligning") {
      this.confirmRoomAlignment();
    } else if (this.scanner.state !== "processing") {
      this.startRoomScan(durationSec);
    }
  }

  startRoomScan(durationSec: number) {
    this.scanner.startScan(durationSec, this.settings.orientation);
    this.scanViewMode = "camera";
    this.userCamActive = false;
    this.renderer.uploadRoomMap(this.scanner.mapRGBA);
    this.renderer.uploadScanMesh(this.scanner.scanPosRGBA, this.scanner.scanMetaRGBA);
    this.scanner.dirty = false;
    this.scanner.scanMeshDirty = false;
    this.status = `Telpas 3D skenēšana (${durationSec}s)…`;
  }

  /** Stops scanning and immediately activates the scanned 3D geometry in the live Matrix 3D projection! */
  finishRoomScanLive() {
    const rec = this.scanner.finishAndActivateLive(this.settings.orientation);
    this.userCamActive = false;
    this.renderer.uploadRoomMap(this.scanner.mapRGBA);
    this.renderer.uploadScanMesh(this.scanner.scanPosRGBA, this.scanner.scanMetaRGBA);
    this.scanner.dirty = false;
    this.scanner.scanMeshDirty = false;
    this.needsReset = true;
    this.onOrientationCalibrated?.(rec);
    this.status = "3D telpa noskenēta — Matrix kods projicējas uz sienām!";
  }

  /** Stops scanning early (or automatically) and begins visible 3D room processing. */
  finishRoomScan() {
    this.scanner.beginProcessing();
    this.renderer.uploadRoomMap(this.scanner.mapRGBA);
    this.renderer.uploadScanMesh(this.scanner.scanPosRGBA, this.scanner.scanMetaRGBA);
    this.scanner.dirty = false;
    this.scanner.scanMeshDirty = false;
    this.status = "Apstrādā noskenēto 3D telpu…";
  }

  /** Auto-matches camera pitch, yaw & horizon to the scanned room geometry. */
  autoMatchCameraToScan() {
    const f = this.scanner.fitted;
    this.onOrientationCalibrated?.({
      horizonY: +f.horizonY.toFixed(3),
      camPitch: +f.recommendedPitch.toFixed(3),
      camYaw: +f.recommendedYaw.toFixed(3),
    });
  }

  /** Locks calibrated camera orientation & launches pure 100% live projection mode. */
  confirmRoomAlignment() {
    this.scanner.confirmAlignmentAndGoLive(this.settings.orientation);
    this.renderer.uploadRoomMap(this.scanner.mapRGBA);
    this.renderer.uploadScanMesh(this.scanner.scanPosRGBA, this.scanner.scanMetaRGBA);
    this.scanner.dirty = false;
    this.scanner.scanMeshDirty = false;
    this.needsReset = true;
    this.onOrientationCalibrated?.({ showGuide: false });
    this.status = "Kamera saskaņota ar vidi — tiešraide aktīva";
  }

  /** Re-opens Camera-to-Room Alignment mode anytime on an existing room map. */
  openRoomAlignment() {
    this.scanner.enterAlignment();
    this.onOrientationCalibrated?.({ showGuide: true });
    this.status = "Kameras pozīcijas saskaņošana ar 3D vidi";
  }

  cancelRoomScan() {
    this.scanner.cancelScan();
    this.renderer.uploadScanMesh(this.scanner.scanPosRGBA, this.scanner.scanMetaRGBA);
    this.scanner.scanMeshDirty = false;
    this.onOrientationCalibrated?.({ showGuide: false });
    this.status = "Skenēšana apturēta";
  }

  resetRoomMap() {
    this.scanner.initDefaultSyntheticRoom();
    this.renderer.uploadRoomMap(this.scanner.mapRGBA);
    this.renderer.uploadScanMesh(this.scanner.scanPosRGBA, this.scanner.scanMetaRGBA);
    this.scanner.dirty = false;
    this.scanner.scanMeshDirty = false;
    this.status = "Atjaunota pamata telpas karte";
  }

  exportRoomMap(): string {
    return this.scanner.exportJSON(this.settings.orientation);
  }

  importRoomMap(raw: string): boolean {
    const ori = this.scanner.importJSON(raw);
    if (!ori) return false;
    this.renderer.uploadRoomMap(this.scanner.mapRGBA);
    this.renderer.uploadScanMesh(this.scanner.scanPosRGBA, this.scanner.scanMetaRGBA);
    this.scanner.dirty = false;
    this.scanner.scanMeshDirty = false;
    this.onOrientationCalibrated?.(ori);
    this.status = "3D telpas karte ielādēta";
    return true;
  }

  /* ── Universal Input Modes (Demo, Any Camera, Front/Back Mobile, OBS, Browser/Screen, Phone Wi-Fi, Touch, File) ── */
  private stopMedia() {
    this.stream?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    this.stream = null;
    this.video.pause();
    this.video.srcObject = null;
    this.video.removeAttribute("src");
    if (this.fileUrl) {
      URL.revokeObjectURL(this.fileUrl);
      this.fileUrl = null;
    }
  }

  useDemo() {
    this.connectId++;
    this.wantObs = false;
    this.stopMedia();
    this.source = "demo";
    this.label = "Demo dancflors";
    this.status = "Demo dancflors aktīvs";
    this.error = "";
    this.needsReset = true;
    this.analyzer.reset();
  }

  useTouchMode() {
    this.connectId++;
    this.wantObs = false;
    this.stopMedia();
    this.source = "touch";
    this.label = "Skārienvadība / Touch";
    this.status = "Pieskaries ekrānam vai tālrunim";
    this.error = "";
    this.needsReset = true;
    this.analyzer.reset();
  }

  connectPhoneStream() {
    this.connectId++;
    this.wantObs = false;
    this.stopMedia();
    this.source = "phone";
    this.label = "Telefona Wi-Fi kamera";
    this.status = "Gaida telefona kameras straumi…";
    this.error = "";
    this.needsReset = true;
    this.phoneConnectedAtMs = performance.now();
    this.phoneFallbackActive = false;
    this.analyzer.reset();
    this.fetchPhoneFrame(this.phoneSeq + 1);
  }

  notifyPhoneFrame(seq: number, pose?: { hasPose?: boolean; yaw?: number; pitch?: number; roll?: number }) {
    if (pose?.hasPose) {
      this.scanner.setExternalPose(pose.yaw ?? 0, pose.pitch ?? 0, pose.roll ?? 0);
    }
    // Auto-switch from Demo to Phone Wi-Fi the moment a phone starts streaming!
    if (this.source === "demo") {
      this.connectPhoneStream();
    }
    if (this.source !== "phone") {
      return;
    }
    this.fetchPhoneFrame(seq);
  }

  private fetchPhoneFrame(seq: number) {
    const now = performance.now();
    if (this.phoneFetching && now - this.phoneFetchStartMs < 1800) return;
    this.phoneFetching = true;
    this.phoneFetchStartMs = now;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 1600);

    void fetch(`/api/phone-frame?seq=${seq}&t=${Date.now()}`, {
      cache: "no-store",
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (res.status === 204 || !res.ok) return;
        const srvSeq = Number(res.headers.get("X-Frame-Seq") || seq);
        if (srvSeq > 0 && srvSeq === this.phoneSeq && this.phoneLastRecvMs > 0) return;
        const blob = await res.blob();
        if (!blob.size) return;
        if (typeof createImageBitmap === "function") {
          const bmp = await createImageBitmap(blob);
          this.phoneCanvas.width = bmp.width || 480;
          this.phoneCanvas.height = bmp.height || 270;
          this.phoneCtx.drawImage(bmp, 0, 0);
          bmp.close();
        } else {
          const url = URL.createObjectURL(blob);
          await new Promise<void>((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
              this.phoneCanvas.width = img.naturalWidth || 480;
              this.phoneCanvas.height = img.naturalHeight || 270;
              this.phoneCtx.drawImage(img, 0, 0);
              URL.revokeObjectURL(url);
              resolve();
            };
            img.onerror = () => {
              URL.revokeObjectURL(url);
              reject(new Error("img decode error"));
            };
            img.src = url;
          });
        }
        this.phoneFrameReady = true;
        this.phoneSeq = srvSeq || seq;
        this.phoneLastRecvMs = performance.now();
        this.status = "Telefona kamera tiešraidē";
      })
      .catch(() => {
        /* transient Wi-Fi drop — next frame or fallback poll recovers automatically */
      })
      .finally(() => {
        clearTimeout(timer);
        this.phoneFetching = false;
      });
  }

  async loadVideoFile(file: File) {
    const id = ++this.connectId;
    this.wantObs = false;
    this.error = "";
    this.status = "Ielādē video failu…";
    try {
      this.stopMedia();
      const url = URL.createObjectURL(file);
      this.fileUrl = url;
      this.video.src = url;
      this.video.loop = true;
      await this.video.play();
      if (id !== this.connectId) return;
      this.source = "file";
      this.label = file.name;
      this.status = "Video fails aktīvs";
      this.lastVideoTime = -1;
      this.needsReset = true;
      this.analyzer.reset();
    } catch (e) {
      this.error = e instanceof Error ? e.message : "Neizdevās atskaņot video failu.";
      this.useDemo();
    }
  }

  async listDevices(): Promise<MediaDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === "videoinput" && d.deviceId);
  }

  /** Requests camera permission once so the browser reveals every physical & virtual camera name. */
  async unlockAllCameras(): Promise<MediaDeviceInfo[]> {
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const probe = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        probe.getTracks().forEach((t) => t.stop());
      }
    } catch (e) {
      this.error = this.explain(e);
    }
    return this.listDevices();
  }

  private explain(e: unknown) {
    const err = e as DOMException;
    if (err?.name === "NotAllowedError") {
      return "Piekļuve kamerai vai ekrānam liegta. Atļauj piekļuvi pārlūkprogrammā.";
    }
    if (err?.name === "NotReadableError") return "Kamera šobrīd tiek izmantota citā programmā.";
    if (err?.name === "NotFoundError") return "Video ierīce netika atrasta.";
    return err?.message || "Neizdevās pieslēgt video avotu.";
  }

  async connectCamera(deviceId?: string, facingMode?: FacingMode) {
    const id = ++this.connectId;
    this.error = "";
    this.status = "Pieslēdz kameru…";
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Kameras API nav pieejams šajā kontekstā.");
      const videoConstraint: MediaTrackConstraints = {
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 30 },
      };
      if (deviceId) videoConstraint.deviceId = { exact: deviceId };
      else if (facingMode) videoConstraint.facingMode = { ideal: facingMode };

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: videoConstraint,
      });
      if (id !== this.connectId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stopMedia();
      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play();
      const track = stream.getVideoTracks()[0];
      track.onended = () => {
        this.stopMedia();
        this.useDemo();
      };
      this.source = "camera";
      this.label = track.label || (facingMode === "user" ? "Priekšējā kamera" : "Kamera");
      this.status = "Tiešraide";
      this.lastVideoTime = -1;
      this.needsReset = true;
      this.analyzer.reset();
    } catch (e) {
      if (id !== this.connectId) return;
      this.error = this.explain(e);
    }
  }

  async connectScreenCapture() {
    const id = ++this.connectId;
    this.wantObs = false;
    this.error = "";
    this.status = "Izvēlies pārlūka cilni vai ekrānu…";
    try {
      const md = navigator.mediaDevices as MediaDevices & {
        getDisplayMedia?: (c?: DisplayMediaStreamOptions) => Promise<MediaStream>;
      };
      if (!md?.getDisplayMedia) throw new Error("Pārlūka/ekrāna uztveršana nav atbalstīta šajā ierīcē.");
      const stream = await md.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: false,
      });
      if (id !== this.connectId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stopMedia();
      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play();
      const track = stream.getVideoTracks()[0];
      track.onended = () => {
        this.stopMedia();
        this.useDemo();
      };
      this.source = "screen";
      this.label = track.label || "Pārlūks / Ekrāns";
      this.status = "Ekrāna straume";
      this.lastVideoTime = -1;
      this.needsReset = true;
      this.analyzer.reset();
    } catch (e) {
      if (id !== this.connectId) return;
      this.error = this.explain(e);
    }
  }

  async connectIPhoneDirect() {
    this.wantObs = false;
    this.error = "";
    this.status = "Meklē iPhone / USB kameru…";
    try {
      const devices = await this.unlockAllCameras();
      const iphone =
        devices.find((d) => /iphone|continuity|ipad|camo|epoccam|iriun|droidcam/i.test(d.label)) ??
        devices.find((d) => !/facetime|built-in|integrated/i.test(d.label)) ??
        devices[0];
      if (!iphone) {
        throw new Error("Kamera netika atrasta. Pārbaudi USB/Continuity savienojumu vai noskenē Wi-Fi QR kodu.");
      }
      await this.connectCamera(iphone.deviceId);
    } catch (e) {
      this.error = this.explain(e);
    }
  }

  async connectOBS() {
    this.wantObs = true;
    this.error = "";
    this.status = "Meklē OBS Virtual Camera…";
    try {
      const devices = await this.unlockAllCameras();
      const obs =
        devices.find((d) => /obs/i.test(d.label)) ??
        devices.find((d) => /virtual|ndi|camo|continuity/i.test(d.label));
      if (!obs) {
        throw new Error("OBS Virtual Camera nav atrasta. Nospied “Start Virtual Camera” iekš OBS vai izvēlies jebkuru kameru sarakstā.");
      }
      await this.connectCamera(obs.deviceId);
    } catch (e) {
      this.error = this.explain(e);
    }
  }

  private sourceElement(): { el: HTMLCanvasElement | HTMLVideoElement; w: number; h: number } | null {
    if (this.source === "demo") return { el: this.demo.canvas, w: 640, h: 360 };
    if (this.source === "touch") return { el: this.touch.canvas, w: 640, h: 360 };
    if (this.source === "phone") {
      // Never-stop projection guard: if phone drops Wi-Fi or battery dies for >12s, keep ambient demo alive until phone returns!
      if (this.phoneFallbackActive) return { el: this.demo.canvas, w: 640, h: 360 };
      return { el: this.phoneCanvas, w: this.phoneCanvas.width, h: this.phoneCanvas.height };
    }
    if (this.video.readyState < 2 || !this.video.videoWidth) return null;
    return { el: this.video, w: this.video.videoWidth, h: this.video.videoHeight };
  }

  private ingest(dt: number) {
    const s = this.settings;
    this.sinceFrame += dt;
    this.frameClock += dt;
    let fresh = false;

    let demoSweep: { yawDeg: number; pitchDeg: number } | null = null;
    if (this.source === "demo") {
      if (this.needsReset) {
        this.demo.draw(this.time, false, true);
        this.analyzeFrame(1 / 30, true, false);
        this.needsReset = false;
      }
      if (this.frameClock >= 1 / 31) {
        this.frameClock = 0;
        const sweep =
          this.scanner.state === "scanning"
            ? {
                yaw: 28 * Math.sin(this.scanner.elapsedSec * 0.42),
                pitch: 8 * Math.sin(this.scanner.elapsedSec * 0.28 + 0.6),
              }
            : null;
        if (sweep) demoSweep = { yawDeg: sweep.yaw, pitchDeg: -sweep.pitch };
        this.demo.draw(this.time, s.demoStrobe, false, sweep);
        fresh = true;
      }
    } else if (this.source === "touch") {
      if (this.needsReset) {
        this.touch.draw(this.time, dt, true);
        this.analyzeFrame(1 / 30, true, false);
        this.needsReset = false;
      }
      if (this.frameClock >= 1 / 35) {
        this.frameClock = 0;
        this.touch.draw(this.time, 1 / 35, false);
        fresh = true;
      }
    } else if (this.source === "phone") {
      const nowMs = performance.now();
      if (this.phoneFrameReady) {
        this.phoneFrameReady = false;
        if (this.phoneFallbackActive) {
          this.phoneFallbackActive = false;
          this.needsReset = true;
        }
        fresh = true;
      } else {
        const refMs = this.phoneLastRecvMs > 0 ? this.phoneLastRecvMs : this.phoneConnectedAtMs;
        const silentMs = nowMs - refMs;
        if (!this.phoneFetching && silentMs > 400) {
          this.fetchPhoneFrame(this.phoneSeq + 1);
        }
        // Seamless all-night failover: if phone goes silent >12s, keep projection alive until phone reconnects!
        if (silentMs > 12000 && this.scanner.state !== "scanning") {
          if (!this.phoneFallbackActive) {
            this.phoneFallbackActive = true;
            this.status = "Gaida telefonu (rezerves projekcija aktīva)";
          }
          if (this.frameClock >= 1 / 30) {
            this.frameClock = 0;
            this.demo.draw(this.time, false, false, null);
            fresh = true;
          }
        }
      }
    } else if (this.video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = this.video.currentTime;
      fresh = true;
    }

    if (fresh) {
      const frameDt = Math.min(0.2, this.sinceFrame);
      this.sinceFrame = 0;
      const src = this.sourceElement();
      if (src && this.scanner.state === "scanning") {
        const res = this.scanner.ingestFrame(src.el, s.mirror, frameDt, s.orientation, demoSweep);
        if (this.scanner.dirty) {
          this.renderer.uploadRoomMap(this.scanner.mapRGBA);
          this.scanner.dirty = false;
        }
        if (this.scanner.scanMeshDirty) {
          this.renderer.uploadScanMesh(this.scanner.scanPosRGBA, this.scanner.scanMetaRGBA);
          this.scanner.scanMeshDirty = false;
        }
        if (res.autoProcess) {
          this.status = "Apstrādā noskenēto 3D telpu…";
        }
      }
      if (this.analyzeFrame(frameDt, this.needsReset)) this.needsReset = false;
    }
  }

  private analyzeFrame(dt: number, reset: boolean, qc = true) {
    const src = this.sourceElement();
    if (!src) return false;
    const s = this.settings;
    const a = this.analyzer;
    if (qc) a.process(src.el, src.w, src.h, s, dt);
    if (qc && a.strobe && !reset) return true;
    this.renderer.analyze(src.el, {
      gain: a.gain,
      black: a.black,
      gate: a.gate,
      bgUp: 1 - Math.exp(-dt / s.bgMemory),
      bgDown: 1 - Math.exp(-dt / Math.max(0.5, s.bgMemory * 0.05)),
      lumaKey: s.lumaKey,
      dewarp: s.dewarp,
      mirror: s.mirror,
      reset,
    });
    return true;
  }

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    try {
      this.tickInner(now);
    } catch (err) {
      // Never allow a single transient GPU/video hiccup to freeze an 8-hour live projection!
      console.warn("CODE RAIN frame guard recovered:", err);
    }
  };

  private tickInner(now: number) {
    const raw = (now - this.last) / 1000;
    this.last = now;
    const dt = Math.min(0.1, Math.max(0.001, raw));
    const wall = Math.min(1, Math.max(0.001, raw));
    this.time += dt;
    this.fps += (1 / Math.max(0.001, raw) - this.fps) * 0.06;
    const s = this.settings;

    if (s.autoFpsGuard && this.time > 3.0) {
      if (this.fps < 31) {
        this.lowFpsSec += wall;
        this.highFpsSec = 0;
        if (this.lowFpsSec > 2.4 && this.adaptiveScale > 0.65) {
          this.adaptiveScale = Math.max(0.65, +(this.adaptiveScale - 0.07).toFixed(2));
          this.lowFpsSec = 0;
          this.resize();
        }
      } else if (this.fps > 52 && this.adaptiveScale < 1.0) {
        this.highFpsSec += wall;
        this.lowFpsSec = 0;
        if (this.highFpsSec > 6.0) {
          this.adaptiveScale = Math.min(1.0, +(this.adaptiveScale + 0.05).toFixed(2));
          this.highFpsSec = 0;
          this.resize();
        }
      } else {
        this.lowFpsSec = Math.max(0, this.lowFpsSec - wall * 0.5);
        this.highFpsSec = Math.max(0, this.highFpsSec - wall * 0.5);
      }
    }

    this.ingest(dt);
    if (this.scanner.state === "processing") {
      const proc = this.scanner.tickProcessing(wall);
      if (this.scanner.dirty) {
        this.renderer.uploadRoomMap(this.scanner.mapRGBA);
        this.scanner.dirty = false;
      }
      if (this.scanner.scanMeshDirty) {
        this.renderer.uploadScanMesh(this.scanner.scanPosRGBA, this.scanner.scanMetaRGBA);
        this.scanner.scanMeshDirty = false;
      }
      if (proc.enteredAlign) {
        this.status = "Telpa apstrādāta — pieskaņo kameras pozīciju videi";
        if (proc.recommendedOrientation) {
          this.onOrientationCalibrated?.(proc.recommendedOrientation);
        }
      }
    }
    const isScanOrAlign =
      this.scanner.state === "scanning" ||
      this.scanner.state === "processing" ||
      this.scanner.state === "aligning";
    this.crop = isScanOrAlign ? [0, 0, 1, 1] : this.analyzer.update(dt, s);

    // Smoothly damp user pivot-orbit camera and fade pivot marker after drag release
    const camEase = 1 - Math.exp(-dt * 12.0);
    for (let k = 0; k < 3; k++) {
      this.userCamCurr[k] += (this.userCamTarget[k] - this.userCamCurr[k]) * camEase;
      this.userLookCurr[k] += (this.userLookTarget[k] - this.userLookCurr[k]) * camEase;
    }
    if (!this.pivotDragging && this.pivotGlow > 0) {
      this.pivotGlow = Math.max(0, this.pivotGlow - dt * 2.2);
    }

    if (s.autopilot) {
      this.autoClock += wall;
      if (this.autoClock >= s.autopilotSec) {
        const next = (this.profile + 1) % PROFILES.length;
        this.setProfile(next);
        this.settings = { ...this.settings, profile: next };
        this.onProfile(next);
      }
    }
    this.morph = Math.min(1, this.morph + wall / Math.max(0.2, s.morphSec));
    const e = smooth(this.morph);
    this.weights = this.from.map((f, i) => f * (1 - e) + this.to[i] * e);
    const p = blendProfiles(this.weights);
    this.rainT += dt * p.rainSpeed * s.rainSpeed;
    this.echoPhase += dt * (0.14 + 0.24 * this.analyzer.energy);

    // Update 3D sacred geometry density volume whenever profile weights morph
    this.volClock += dt;
    let volMoved = false;
    for (let i = 0; i < GEO_SHAPES; i++) {
      if (Math.abs((this.volW[i] ?? 0) - this.weights[i]) > 0.025) volMoved = true;
    }
    if (volMoved && this.volClock > 0.35) {
      this.volClock = 0;
      this.volW = [...this.weights];
      this.renderer.setGeoVolume(buildGeoVolume(this.weights, 1 + s.geoInteraction * 0.5));
    }

    const pw = Math.min(1, this.time / 1.15);
    const power = 1 - Math.pow(1 - pw, 3);

    const effectiveOrientation: RoomOrientation = {
      ...s.orientation,
      camPitch: s.orientation.camPitch + this.gyroOffset.pitch,
      camRoll: s.orientation.camRoll + this.gyroOffset.roll,
    };

    const scanInfo = this.scanner.getTelemetry();
    const isScanVis =
      !this.projectorMode &&
      (scanInfo.state === "scanning" || scanInfo.state === "processing" || scanInfo.state === "aligning");
    const underlayOpacity =
      !this.projectorMode && scanInfo.state === "aligning"
        ? s.orientation.alignUnderlay
        : 0;

    this.renderer.simulate(dt, this.crop, s.trail, this.analyzer.hotData);
    this.lastCamFrame = this.renderer.render({
      p,
      weights: this.weights,
      time: this.time,
      rainT: this.rainT,
      echoPhase: this.echoPhase,
      energy: this.analyzer.energy,
      power,
      crop: this.crop,
      mantraShare: s.mantraShare,
      kineticWarmth: s.kineticWarmth,
      relief: s.relief,
      lineDensity: s.lineDensity,
      airRain: s.airRain,
      deityParticles: s.deityParticles,
      lightRays: s.lightRays,
      anamorphicFlare: s.anamorphicFlare,
      shadowSoftness: s.shadowSoftness,
      dofStrength: s.dofStrength,
      dofFocusOffset: s.dofFocusOffset,
      dofAutoFocus: s.dofAutoFocus,
      vintageWarmth: s.vintageWarmth,
      saturation: s.saturation,
      crtMicroMask: s.crtMicroMask,
      shadows: s.shadows,
      reflections: s.reflections,
      geometry: s.geometry,
      geoInteraction: s.geoInteraction,
      glow: s.glow,
      scanlines: s.scanlines,
      exposure: s.exposure,
      drift: s.drift,
      cameraOverride: this.userCamActive
        ? {
            eye: [...this.userCamCurr] as Vec3,
            target: [...this.userLookCurr] as Vec3,
            roll: effectiveOrientation.camRoll,
            fov: effectiveOrientation.camFov,
          }
        : null,
      pivotMarker:
        !this.projectorMode && this.pivotGlow > 0.01
          ? { pos: [...this.activePivot] as Vec3, alpha: this.pivotGlow }
          : null,
      orientation: effectiveOrientation,
      roomMapOn:
        s.roomMapEnabled &&
        (scanInfo.state === "mapped" ||
          scanInfo.state === "scanning" ||
          scanInfo.state === "processing" ||
          scanInfo.state === "aligning"),
      roomRenderMode: s.roomRenderMode,
      roomPlaneStrength: s.roomPlaneStrength,
      spatialPlacement: s.spatialPlacement,
      scanActive: scanInfo.state === "scanning" || scanInfo.state === "processing",
      scanSweep: this.scanner.sweepPhase,
      scanInfo,
      scanPose: this.scanner.getLivePose(),
      scanViewMode: this.scanViewMode,
      fittedRoom: this.scanner.fitted,
      showGuide: s.orientation.showGuide && !this.projectorMode,
      allowScanVisuals: !this.projectorMode && (isScanVis || s.orientation.showGuide),
      underlayOpacity,
      dewarp: s.dewarp,
      mirror: s.mirror,
      hot: this.analyzer.hotData,
      hotColor: this.analyzer.hotColor,
    });
  };

  getTelemetry(): Telemetry {
    const a = this.analyzer;
    const src = this.sourceElement();
    return {
      fps: this.fps,
      effectiveScale: this.settings.renderScale * (this.settings.autoFpsGuard ? this.adaptiveScale : 1.0),
      source: this.source,
      label: this.label,
      resolution: src ? `${src.w}×${src.h}` : "…",
      status: this.status,
      error: this.error,
      gain: a.gain,
      gate: a.gate,
      noise: a.noise,
      strobe: a.strobe,
      strobes: a.strobeCount,
      energy: a.energy,
      zoom: a.zoom,
      clusters: a.clusters.length,
      autopilotLeft: Math.max(0, this.settings.autopilotSec - this.autoClock),
      scan: this.scanner.getTelemetry(),
      scanViewMode: this.scanViewMode,
      orbitActive: this.userCamActive,
    };
  }

  drawMonitor(g: CanvasRenderingContext2D) {
    const src = this.sourceElement();
    if (src) {
      this.analyzer.drawMonitor(g, src.el, this.crop, this.settings.mirror);
      if (this.scanner.state === "scanning" || this.settings.orientation.showGuide || this.settings.roomMapEnabled) {
        this.scanner.drawMonitorOverlay(g, this.settings.orientation);
      }
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.connectId++;
    this.resizer.disconnect();
    this.stopMedia();
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
    navigator.mediaDevices?.removeEventListener?.("devicechange", this.onDevices);
    window.removeEventListener("deviceorientation", this.onGyro);
    this.renderer.dispose();
    this.canvas.remove();
  }
}
