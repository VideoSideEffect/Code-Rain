#!/usr/bin/env node
/**
 * Zero-dependency offline LAN HTTP + HTTPS server for CODE RAIN 3D Projection Console.
 * - HTTP  (port 4173): Projector console on localhost + fast LAN remote/touch sync +
 *   offline Android/Xiaomi HTTP camera route (/cam) + Local Root CA download (/ca.crt).
 * - HTTPS (port 4443): Auto-generated persistent Local Root CA + dynamically signed
 *   server certificate (auto-updates if laptop switches Wi-Fi routers!) so phones can
 *   either trust the local CA once for zero-warning green-padlock HTTPS, OR use plain
 *   HTTP /cam with Chrome's insecure-origin flag on 100% offline routers!
 */
import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, "dist");
const CERT_DIR = path.join(__dirname, ".lan-certs");
const HTTP_PORT = Number(process.env.PORT || 4173);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 4443);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".crt": "application/x-x509-ca-cert",
};

function getLocalIPv4() {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const list of Object.values(ifaces)) {
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === "IPv4" && !iface.internal && !iface.address.startsWith("169.254.")) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

const CA_KEY_PATH = path.join(CERT_DIR, "code-rain-ca.key");
const CA_CERT_PATH = path.join(CERT_DIR, "code-rain-ca.crt");
const SRV_KEY_PATH = path.join(CERT_DIR, "server.key");
const SRV_CERT_PATH = path.join(CERT_DIR, "server.crt");
const IP_STAMP_PATH = path.join(CERT_DIR, "ips-v2.txt");

let currentIpStamp = "";
let currentTlsContext = null;
let hasCaCert = false;

/**
 * Generates a persistent offline Local Root CA (installable once on Android/Xiaomi/iPhone
 * for zero SSL warnings even without internet) and signs a 397-day leaf server certificate
 * covering all current LAN IPv4 addresses. Re-signs automatically if Wi-Fi IP changes!
 */
function ensureLanTlsCert(ips) {
  try {
    fs.mkdirSync(CERT_DIR, { recursive: true });

    // 1. Persistent Local Root CA (created once, kept across router switches)
    if (!fs.existsSync(CA_KEY_PATH) || !fs.existsSync(CA_CERT_PATH)) {
      const caCnf = path.join(CERT_DIR, "ca.cnf");
      fs.writeFileSync(
        caCnf,
        [
          "[req]",
          "distinguished_name=dn",
          "x509_extensions=v3_ca",
          "prompt=no",
          "[dn]",
          "CN=CODE RAIN Local Offline CA",
          "O=CODE RAIN Projection Console",
          "[v3_ca]",
          "basicConstraints=critical,CA:TRUE",
          "keyUsage=critical,keyCertSign,cRLSign",
          "subjectKeyIdentifier=hash",
        ].join("\n"),
      );
      execFileSync("openssl", [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-sha256",
        "-days",
        "3650",
        "-nodes",
        "-keyout",
        CA_KEY_PATH,
        "-out",
        CA_CERT_PATH,
        "-config",
        caCnf,
      ]);
    }
    hasCaCert = fs.existsSync(CA_CERT_PATH);

    // 2. Server leaf certificate signed by our Local Root CA for current LAN IPs
    const stamp = ips.slice().sort().join(",");
    const needsRegen =
      !fs.existsSync(SRV_KEY_PATH) ||
      !fs.existsSync(SRV_CERT_PATH) ||
      !fs.existsSync(IP_STAMP_PATH) ||
      fs.readFileSync(IP_STAMP_PATH, "utf8").trim() !== stamp;

    if (needsRegen) {
      const sanEntries = ["DNS:localhost", "IP:127.0.0.1", ...ips.map((ip) => `IP:${ip}`)].join(",");
      const srvCsr = path.join(CERT_DIR, "server.csr");
      const srvCnf = path.join(CERT_DIR, "server.cnf");
      const extCnf = path.join(CERT_DIR, "server-ext.cnf");

      fs.writeFileSync(
        srvCnf,
        [
          "[req]",
          "distinguished_name=dn",
          "prompt=no",
          "[dn]",
          "CN=CODE RAIN Local Server",
        ].join("\n"),
      );
      fs.writeFileSync(
        extCnf,
        [
          "basicConstraints=CA:FALSE",
          "keyUsage=digitalSignature,keyEncipherment",
          "extendedKeyUsage=serverAuth",
          `subjectAltName=${sanEntries}`,
        ].join("\n"),
      );

      execFileSync("openssl", [
        "req",
        "-new",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        SRV_KEY_PATH,
        "-out",
        srvCsr,
        "-config",
        srvCnf,
      ]);
      execFileSync("openssl", [
        "x509",
        "-req",
        "-in",
        srvCsr,
        "-CA",
        CA_CERT_PATH,
        "-CAkey",
        CA_KEY_PATH,
        "-CAcreateserial",
        "-out",
        SRV_CERT_PATH,
        "-days",
        "397",
        "-sha256",
        "-extfile",
        extCnf,
      ]);
      fs.writeFileSync(IP_STAMP_PATH, stamp);
    }

    currentIpStamp = stamp;
    const key = fs.readFileSync(SRV_KEY_PATH);
    const cert = fs.readFileSync(SRV_CERT_PATH);
    const ca = fs.readFileSync(CA_CERT_PATH);
    currentTlsContext = tls.createSecureContext({ key, cert, ca });
    return { key, cert, ca };
  } catch (err) {
    console.warn("  [warn] Could not generate local HTTPS cert:", err.message);
    return null;
  }
}

function refreshCertIfNetworkChanged() {
  const ips = getLocalIPv4();
  const stamp = ips.slice().sort().join(",");
  if (stamp && stamp !== currentIpStamp) {
    ensureLanTlsCert(ips);
  }
  return ips;
}

const clients = new Set();
let latestState = null;
let latestTelemetry = null;
let latestFrameBuf = null;
let frameSeq = 0;
let httpsEnabled = false;

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) {
    if (res.writableEnded || res.destroyed) {
      clients.delete(res);
      continue;
    }
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

// Keep SSE streams alive through idle Wi-Fi routers & prune dead mobile sockets cleanly
setInterval(() => {
  for (const res of clients) {
    if (res.writableEnded || res.destroyed) {
      clients.delete(res);
      continue;
    }
    try {
      res.write(": ping\n\n");
    } catch {
      clients.delete(res);
    }
  }
}, 10000).unref();

function handleRequest(req, res, isTls = false) {
  req.socket?.setNoDelay?.(true);
  const hostHeader = req.headers.host || "localhost";
  const urlObj = new URL(req.url || "/", `${isTls ? "https" : "http"}://${hostHeader}`);
  const pathname = urlObj.pathname;

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Pose-Valid, X-Pose-Yaw, X-Pose-Pitch, X-Pose-Roll");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  // Serve installable Local Root CA certificate over plain HTTP (works 100% offline!)
  if (pathname === "/ca.crt" && req.method === "GET") {
    if (!fs.existsSync(CA_CERT_PATH)) {
      res.writeHead(404);
      res.end("Local CA certificate not generated");
      return;
    }
    res.writeHead(200, {
      "Content-Type": "application/x-x509-ca-cert",
      "Content-Disposition": 'attachment; filename="code-rain-ca.crt"',
      "Cache-Control": "no-store",
    });
    fs.createReadStream(CA_CERT_PATH).pipe(res);
    return;
  }

  if (pathname === "/api/lan-info" && req.method === "GET") {
    const ips = refreshCertIfNetworkChanged();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ips,
        port: HTTP_PORT,
        httpsPort: httpsEnabled ? HTTPS_PORT : null,
        hasCa: hasCaCert,
        clients: clients.size,
        phoneFrames: frameSeq,
      }),
    );
    return;
  }

  if (pathname === "/api/events" && req.method === "GET") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders?.();
    res.write(": connected\n\n");
    if (latestState) res.write(`event: state\ndata: ${JSON.stringify(latestState)}\n\n`);
    if (latestTelemetry) res.write(`event: telemetry\ndata: ${JSON.stringify(latestTelemetry)}\n\n`);
    clients.add(res);
    const cleanup = () => clients.delete(res);
    req.on("close", cleanup);
    res.on("close", cleanup);
    res.on("error", cleanup);
    return;
  }

  if (pathname === "/api/phone-frame" && req.method === "POST") {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      latestFrameBuf = Buffer.concat(chunks);
      frameSeq++;
      const hasPose = req.headers["x-pose-valid"] === "1";
      const yaw = Number(req.headers["x-pose-yaw"] || 0);
      const pitch = Number(req.headers["x-pose-pitch"] || 0);
      const roll = Number(req.headers["x-pose-roll"] || 0);
      broadcast("phone-frame", {
        seq: frameSeq,
        hasPose,
        yaw: Number.isFinite(yaw) ? yaw : 0,
        pitch: Number.isFinite(pitch) ? pitch : 0,
        roll: Number.isFinite(roll) ? roll : 0,
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, seq: frameSeq }));
    });
    return;
  }

  if (pathname === "/api/phone-frame" && req.method === "GET") {
    if (!latestFrameBuf) {
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": "image/jpeg",
      "Cache-Control": "no-store",
      "X-Frame-Seq": String(frameSeq),
    });
    res.end(latestFrameBuf);
    return;
  }

  if (pathname === "/api/command" && req.method === "POST") {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk.toString();
    });
    req.on("end", () => {
      try {
        const msg = JSON.parse(body);
        if (msg.type === "state" && msg.payload) {
          latestState = msg.payload;
          broadcast("state", msg.payload);
        } else if (msg.type === "telemetry" && msg.payload) {
          latestTelemetry = msg.payload;
          broadcast("telemetry", msg.payload);
        } else if (msg.type === "action" && msg.payload) {
          broadcast("action", msg.payload);
        } else if (msg.type === "touch" && msg.payload) {
          broadcast("touch", msg.payload);
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end('{"ok":true}');
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end('{"ok":false}');
      }
    });
    return;
  }

  const filePath = path.join(DIST, pathname === "/" ? "index.html" : pathname);
  const safePath = filePath.startsWith(DIST) ? filePath : path.join(DIST, "index.html");
  const target = fs.existsSync(safePath) && fs.statSync(safePath).isFile() ? safePath : path.join(DIST, "index.html");
  const ext = path.extname(target);
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  fs.createReadStream(target).pipe(res);
}

const ips = getLocalIPv4();
const tlsOpts = ensureLanTlsCert(ips);

const httpServer = http.createServer((req, res) => handleRequest(req, res, false));
httpServer.listen(HTTP_PORT, "0.0.0.0", () => {
  console.log("\n  CODE RAIN // 3D Koda Projekcijas Konsole (Offline LAN Server)");
  console.log(`  Projector Console       : http://localhost:${HTTP_PORT}/`);
  for (const ip of ips) {
    console.log(`  Offline Camera (Android): http://${ip}:${HTTP_PORT}/cam`);
    console.log(`  Installable Local CA    : http://${ip}:${HTTP_PORT}/ca.crt`);
    console.log(`  Wi-Fi Remote UI         : http://${ip}:${HTTP_PORT}/r`);
  }
});

if (tlsOpts) {
  const httpsServer = https.createServer(
    {
      ...tlsOpts,
      SNICallback: (_servername, cb) => {
        cb(null, currentTlsContext);
      },
    },
    (req, res) => handleRequest(req, res, true),
  );
  httpsServer.listen(HTTPS_PORT, "0.0.0.0", () => {
    httpsEnabled = true;
    for (const ip of ips) {
      console.log(`  HTTPS Camera (CA/iOS)   : https://${ip}:${HTTPS_PORT}/cam`);
    }
    console.log("");
  });
}
