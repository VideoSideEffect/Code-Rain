#!/usr/bin/env node
/**
 * Zero-dependency offline LAN HTTP + HTTPS server for CODE RAIN 3D Projection Console.
 * Works identically on Windows 10/11, macOS, and Linux — NO internet and NO OpenSSL needed!
 * - Pure Node.js `node:crypto` generates a persistent Local Root CA (code-rain-ca.crt)
 *   and dynamically signs a 397-day TLS server certificate for every LAN IPv4 address.
 * - Automatically prioritizes real Wi-Fi / Ethernet LAN adapters (e.g. 192.168.0.46)
 *   over virtual adapters (WSL / Hyper-V / VirtualBox / Docker) for accurate QR pairing.
 * - All-night hardened against dropped mobile sockets, malformed packets & network switches.
 */
import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, "dist");
const CERT_DIR = path.join(__dirname, ".lan-certs");
const HTTP_PORT = Number(process.env.PORT || 4173);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 4443);

// Never let a dropped mobile Wi-Fi socket crash the all-night projection server
process.on("uncaughtException", (err) => {
  console.warn("  [guard] Recovered from uncaught error:", err?.message || err);
});
process.on("unhandledRejection", (err) => {
  console.warn("  [guard] Recovered from unhandled rejection:", err?.message || err);
});

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".crt": "application/x-x509-ca-cert",
};

const VIRTUAL_IFACE_RE = /vethernet|wsl|hyper-v|virtualbox|vbox|vmware|docker|tailscale|zerotier|hamachi|utun|tun|tap|bridge|loopback/i;

/** Returns LAN IPv4 addresses sorted so real Wi-Fi/Ethernet (192.168.0.x etc.) always come FIRST! */
function getLocalIPv4() {
  const ifaces = os.networkInterfaces();
  const candidates = [];
  for (const [name, list] of Object.entries(ifaces)) {
    if (!list) continue;
    for (const iface of list) {
      if (iface.family !== "IPv4" || iface.internal || iface.address.startsWith("169.254.")) continue;
      let score = 0;
      if (VIRTUAL_IFACE_RE.test(name)) score -= 100;
      if (iface.address.startsWith("192.168.56.")) score -= 80; // VirtualBox host-only
      if (/wi-fi|wifi|wlan|ethernet|en0|en1/i.test(name)) score += 40;
      if (iface.address.startsWith("192.168.0.") || iface.address.startsWith("192.168.1.")) score += 30;
      else if (iface.address.startsWith("192.168.")) score += 20;
      else if (iface.address.startsWith("10.")) score += 10;
      candidates.push({ ip: iface.address, name, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const seen = new Set();
  const out = [];
  for (const c of candidates) {
    if (!seen.has(c.ip)) {
      seen.add(c.ip);
      out.push(c.ip);
    }
  }
  return out;
}

/* ───────────────────────── Pure Node.js RFC 5280 X.509v3 Certificate Builder (No OpenSSL!) ───────────────────────── */

function derLen(n) {
  if (n < 128) return Buffer.from([n]);
  const bytes = [];
  let v = n;
  while (v > 0) {
    bytes.unshift(v & 0xff);
    v >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTlv(tag, body) {
  return Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
}

function derSeq(...items) {
  return derTlv(0x30, Buffer.concat(items));
}

function derSet(...items) {
  return derTlv(0x31, Buffer.concat(items));
}

function derInt(buf) {
  let i = 0;
  while (i < buf.length - 1 && buf[i] === 0 && (buf[i + 1] & 0x80) === 0) i++;
  let trimmed = buf.subarray(i);
  if (trimmed[0] & 0x80) trimmed = Buffer.concat([Buffer.from([0x00]), trimmed]);
  return derTlv(0x02, trimmed);
}

function derOid(dotted) {
  const parts = dotted.split(".").map(Number);
  const out = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let v = parts[i];
    const tmp = [v & 0x7f];
    v >>= 7;
    while (v > 0) {
      tmp.unshift((v & 0x7f) | 0x80);
      v >>= 7;
    }
    out.push(...tmp);
  }
  return derTlv(0x06, Buffer.from(out));
}

function derUtf8(str) {
  return derTlv(0x0c, Buffer.from(str, "utf8"));
}

function derOctet(buf) {
  return derTlv(0x04, buf);
}

function derBitStr(buf, unusedBits = 0) {
  return derTlv(0x03, Buffer.concat([Buffer.from([unusedBits]), buf]));
}

function derTime(date) {
  const p = (n) => String(n).padStart(2, "0");
  const y = date.getUTCFullYear();
  const body =
    p(date.getUTCMonth() + 1) +
    p(date.getUTCDate()) +
    p(date.getUTCHours()) +
    p(date.getUTCMinutes()) +
    p(date.getUTCSeconds()) +
    "Z";
  if (y >= 1950 && y < 2050) {
    return derTlv(0x17, Buffer.from(String(y).slice(-2) + body, "ascii"));
  }
  return derTlv(0x18, Buffer.from(String(y) + body, "ascii"));
}

function derName(cn, org) {
  const rdns = [derSet(derSeq(derOid("2.5.4.3"), derUtf8(cn)))];
  if (org) rdns.push(derSet(derSeq(derOid("2.5.4.10"), derUtf8(org))));
  return derSeq(...rdns);
}

function derExt(oid, valueDer, critical = false) {
  const parts = [derOid(oid)];
  if (critical) parts.push(Buffer.from([0x01, 0x01, 0xff]));
  parts.push(derOctet(valueDer));
  return derSeq(...parts);
}

const SHA256_RSA_ALG = derSeq(derOid("1.2.840.113549.1.1.11"), Buffer.from([0x05, 0x00]));

function toPem(label, der) {
  const b64 = der.toString("base64").match(/.{1,64}/g).join("\n");
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----\n`;
}

function buildSignedCert({ subjectCn, subjectOrg, issuerCn, issuerOrg, publicKey, signerPrivateKey, days, isCa, dnsNames = [], ipAddrs = [] }) {
  const serial = crypto.randomBytes(16);
  serial[0] &= 0x7f;
  serial[0] |= 0x01;

  const now = new Date(Date.now() - 3600_000); // 1h back for clock skew safety on offline phones
  const exp = new Date(Date.now() + days * 86400_000);
  const spkiDer = publicKey.export({ type: "spki", format: "der" });
  const skiHash = crypto.createHash("sha1").update(spkiDer).digest();

  const exts = [];
  if (isCa) {
    exts.push(derExt("2.5.29.19", derSeq(Buffer.from([0x01, 0x01, 0xff])), true)); // basicConstraints CA:TRUE
    exts.push(derExt("2.5.29.15", derBitStr(Buffer.from([0x06]), 1), true)); // keyCertSign + cRLSign
    exts.push(derExt("2.5.29.14", derOctet(skiHash), false)); // subjectKeyIdentifier
  } else {
    exts.push(derExt("2.5.29.19", derSeq(), false)); // basicConstraints CA:FALSE
    exts.push(derExt("2.5.29.15", derBitStr(Buffer.from([0xa0]), 5), true)); // digitalSignature + keyEncipherment
    exts.push(derExt("2.5.29.37", derSeq(derOid("1.3.6.1.5.5.7.3.1")), false)); // extendedKeyUsage serverAuth
    const sanItems = [];
    for (const d of dnsNames) sanItems.push(derTlv(0x82, Buffer.from(d, "ascii")));
    for (const ip of ipAddrs) {
      const oct = ip.split(".").map(Number);
      if (oct.length === 4 && oct.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
        sanItems.push(derTlv(0x87, Buffer.from(oct)));
      }
    }
    if (sanItems.length) exts.push(derExt("2.5.29.17", derSeq(...sanItems), false));
  }

  const tbs = derSeq(
    derTlv(0xa0, derInt(Buffer.from([0x02]))), // version v3
    derInt(serial),
    SHA256_RSA_ALG,
    derName(issuerCn, issuerOrg),
    derSeq(derTime(now), derTime(exp)),
    derName(subjectCn, subjectOrg),
    spkiDer,
    derTlv(0xa3, derSeq(...exts)),
  );

  const sig = crypto.createSign("sha256").update(tbs).sign(signerPrivateKey);
  return toPem("CERTIFICATE", derSeq(tbs, SHA256_RSA_ALG, derBitStr(sig, 0)));
}

const CA_KEY_PATH = path.join(CERT_DIR, "code-rain-ca.key");
const CA_CERT_PATH = path.join(CERT_DIR, "code-rain-ca.crt");
const SRV_KEY_PATH = path.join(CERT_DIR, "server.key");
const SRV_CERT_PATH = path.join(CERT_DIR, "server.crt");
const IP_STAMP_PATH = path.join(CERT_DIR, "ips-v3.txt");

let currentIpStamp = "";
let currentTlsContext = null;
let hasCaCert = false;

function ensureLanTlsCert(ips) {
  try {
    fs.mkdirSync(CERT_DIR, { recursive: true });

    let caPrivKey;
    if (!fs.existsSync(CA_KEY_PATH) || !fs.existsSync(CA_CERT_PATH)) {
      const caPair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
      caPrivKey = caPair.privateKey;
      const caCertPem = buildSignedCert({
        subjectCn: "CODE RAIN Local Offline CA",
        subjectOrg: "CODE RAIN Projection Console",
        issuerCn: "CODE RAIN Local Offline CA",
        issuerOrg: "CODE RAIN Projection Console",
        publicKey: caPair.publicKey,
        signerPrivateKey: caPair.privateKey,
        days: 3650,
        isCa: true,
      });
      fs.writeFileSync(CA_KEY_PATH, caPrivKey.export({ type: "pkcs8", format: "pem" }));
      fs.writeFileSync(CA_CERT_PATH, caCertPem);
    } else {
      caPrivKey = crypto.createPrivateKey(fs.readFileSync(CA_KEY_PATH));
    }
    hasCaCert = fs.existsSync(CA_CERT_PATH);

    const stamp = ips.slice().sort().join(",");
    const needsRegen =
      !fs.existsSync(SRV_KEY_PATH) ||
      !fs.existsSync(SRV_CERT_PATH) ||
      !fs.existsSync(IP_STAMP_PATH) ||
      fs.readFileSync(IP_STAMP_PATH, "utf8").trim() !== stamp;

    if (needsRegen) {
      const srvPair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
      const srvCertPem = buildSignedCert({
        subjectCn: "CODE RAIN Local Server",
        subjectOrg: "CODE RAIN Projection Console",
        issuerCn: "CODE RAIN Local Offline CA",
        issuerOrg: "CODE RAIN Projection Console",
        publicKey: srvPair.publicKey,
        signerPrivateKey: caPrivKey,
        days: 397,
        isCa: false,
        dnsNames: ["localhost"],
        ipAddrs: ["127.0.0.1", ...ips],
      });
      fs.writeFileSync(SRV_KEY_PATH, srvPair.privateKey.export({ type: "pkcs8", format: "pem" }));
      fs.writeFileSync(SRV_CERT_PATH, srvCertPem);
      fs.writeFileSync(IP_STAMP_PATH, stamp);
    }

    currentIpStamp = stamp;
    const key = fs.readFileSync(SRV_KEY_PATH);
    const cert = fs.readFileSync(SRV_CERT_PATH);
    const ca = fs.readFileSync(CA_CERT_PATH);
    currentTlsContext = tls.createSecureContext({ key, cert, ca });
    return { key, cert, ca };
  } catch (err) {
    console.warn("  [warn] Could not generate local HTTPS cert:", err?.message || err);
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

// Keep SSE streams alive through idle offline routers & prune dead mobile sockets cleanly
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

const MAX_FRAME_BYTES = 3 * 1024 * 1024;
const MAX_CMD_BYTES = 512 * 1024;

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
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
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
    let total = 0;
    let aborted = false;
    req.on("error", () => {
      aborted = true;
    });
    req.on("data", (c) => {
      total += c.length;
      if (total > MAX_FRAME_BYTES) {
        aborted = true;
        res.writeHead(413);
        res.end();
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (aborted || !chunks.length) return;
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
    let aborted = false;
    req.on("error", () => {
      aborted = true;
    });
    req.on("data", (chunk) => {
      body += chunk.toString();
      if (body.length > MAX_CMD_BYTES) {
        aborted = true;
        res.writeHead(413);
        res.end();
        req.destroy();
      }
    });
    req.on("end", () => {
      if (aborted) return;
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
httpServer.on("clientError", (_err, sock) => {
  try {
    sock.end("HTTP/1.1 400 Bad Request\r\n\r\n");
  } catch {
    /* ignore */
  }
});
httpServer.listen(HTTP_PORT, "0.0.0.0", () => {
  console.log("\n  CODE RAIN // 3D Koda Projekcijas Konsole (100% Offline LAN Server)");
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
  httpsServer.on("clientError", (_err, sock) => {
    try {
      sock.destroy();
    } catch {
      /* ignore */
    }
  });
  httpsServer.listen(HTTPS_PORT, "0.0.0.0", () => {
    httpsEnabled = true;
    for (const ip of ips) {
      console.log(`  HTTPS Camera (CA/iOS)   : https://${ip}:${HTTPS_PORT}/cam`);
    }
    console.log("");
  });
}
