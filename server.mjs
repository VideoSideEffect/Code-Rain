#!/usr/bin/env node
/**
 * Zero-dependency offline LAN HTTP + HTTPS server for CODE RAIN 3D Projection Console.
 * - HTTP  (port 4173): Projector console on localhost + fast LAN remote/touch sync.
 * - HTTPS (port 4443): Auto-generated offline self-signed TLS certificate so ANY
 *   iPhone or Android phone on the same Wi-Fi can stream its live camera directly
 *   into the app at https://<local-ip>:4443/?camera without internet!
 */
import http from "node:http";
import https from "node:https";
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

/** Generates a local self-signed TLS cert with SANs for current LAN IPs (100% offline via macOS openssl). */
function ensureLanTlsCert(ips) {
  try {
    fs.mkdirSync(CERT_DIR, { recursive: true });
    const keyPath = path.join(CERT_DIR, "lan.key");
    const certPath = path.join(CERT_DIR, "lan.crt");
    const ipStampPath = path.join(CERT_DIR, "ips.txt");
    const stamp = ips.join(",");

    const needsRegen =
      !fs.existsSync(keyPath) ||
      !fs.existsSync(certPath) ||
      !fs.existsSync(ipStampPath) ||
      fs.readFileSync(ipStampPath, "utf8").trim() !== stamp;

    if (needsRegen) {
      const sanEntries = ["DNS:localhost", "IP:127.0.0.1", ...ips.map((ip) => `IP:${ip}`)].join(",");
      const cnfPath = path.join(CERT_DIR, "openssl.cnf");
      fs.writeFileSync(
        cnfPath,
        [
          "[req]",
          "distinguished_name=dn",
          "x509_extensions=v3_req",
          "prompt=no",
          "[dn]",
          "CN=CODE RAIN Local Projection LAN",
          "[v3_req]",
          `subjectAltName=${sanEntries}`,
        ].join("\n"),
      );
      execFileSync("openssl", [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-sha256",
        "-days",
        "365",
        "-nodes",
        "-keyout",
        keyPath,
        "-out",
        certPath,
        "-config",
        cnfPath,
      ]);
      fs.writeFileSync(ipStampPath, stamp);
    }
    return { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
  } catch (err) {
    console.warn("  [warn] Could not generate local HTTPS cert (phone camera over LAN requires HTTPS):", err.message);
    return null;
  }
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
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

function handleRequest(req, res, isTls = false) {
  const hostHeader = req.headers.host || "localhost";
  const hostName = hostHeader.split(":")[0];
  const urlObj = new URL(req.url || "/", `${isTls ? "https" : "http"}://${hostHeader}`);
  const pathname = urlObj.pathname;

  // Auto-upgrade plain HTTP /cam or /?camera requests from LAN phones straight to HTTPS (required for mobile camera API!)
  if (
    !isTls &&
    httpsEnabled &&
    hostName !== "localhost" &&
    hostName !== "127.0.0.1" &&
    (pathname === "/cam" || urlObj.searchParams.has("camera"))
  ) {
    res.writeHead(302, { Location: `https://${hostName}:${HTTPS_PORT}/cam` });
    res.end();
    return;
  }

  if (pathname === "/api/lan-info" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ips: getLocalIPv4(),
        port: HTTP_PORT,
        httpsPort: httpsEnabled ? HTTPS_PORT : null,
        clients: clients.size,
        phoneFrames: frameSeq,
      }),
    );
    return;
  }

  if (pathname === "/api/events" && req.method === "GET") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    res.write(": connected\n\n");
    if (latestState) res.write(`event: state\ndata: ${JSON.stringify(latestState)}\n\n`);
    if (latestTelemetry) res.write(`event: telemetry\ndata: ${JSON.stringify(latestTelemetry)}\n\n`);
    clients.add(res);
    req.on("close", () => clients.delete(res));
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
  console.log(`  Projector Console  : http://localhost:${HTTP_PORT}/`);
  for (const ip of ips) {
    console.log(`  Wi-Fi Remote UI    : http://${ip}:${HTTP_PORT}/r`);
  }
});

if (tlsOpts) {
  const httpsServer = https.createServer(tlsOpts, (req, res) => handleRequest(req, res, true));
  httpsServer.listen(HTTPS_PORT, "0.0.0.0", () => {
    httpsEnabled = true;
    for (const ip of ips) {
      console.log(`  Phone Camera (QR)  : https://${ip}:${HTTPS_PORT}/cam`);
    }
    console.log("");
  });
}
