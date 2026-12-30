import os from "node:os";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

function getLocalIPv4(): string[] {
  const ifaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const list of Object.values(ifaces)) {
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === "IPv4" && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

export function lanSyncPlugin(): Plugin {
  const clients = new Set<ServerResponse>();
  let latestState: Record<string, unknown> | null = null;
  let latestTelemetry: Record<string, unknown> | null = null;
  let latestFrameBuf: Buffer | null = null;
  let frameSeq = 0;

  const broadcast = (event: string, data: unknown) => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) {
      try {
        res.write(payload);
      } catch {
        clients.delete(res);
      }
    }
  };

  const attachMiddleware = (middlewares: { use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void }, getPort: () => number) => {
    middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
      const url = (req.url || "").split("?")[0];

      if (url === "/api/lan-info" && req.method === "GET") {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ips: getLocalIPv4(), port: getPort(), clients: clients.size, phoneFrames: frameSeq }));
        return;
      }

      if (url === "/api/events" && req.method === "GET") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        res.write(": connected\n\n");
        if (latestState) res.write(`event: state\ndata: ${JSON.stringify(latestState)}\n\n`);
        if (latestTelemetry) res.write(`event: telemetry\ndata: ${JSON.stringify(latestTelemetry)}\n\n`);
        clients.add(res);
        req.on("close", () => {
          clients.delete(res);
        });
        return;
      }

      if (url === "/api/phone-frame" && req.method === "POST") {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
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
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ ok: true, seq: frameSeq }));
        });
        return;
      }

      if (url === "/api/phone-frame" && req.method === "GET") {
        if (!latestFrameBuf) {
          res.statusCode = 204;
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

      if (url === "/api/command" && req.method === "POST") {
        let body = "";
        req.on("data", (chunk: Buffer) => {
          body += chunk.toString();
        });
        req.on("end", () => {
          try {
            const msg = JSON.parse(body) as { type?: string; payload?: Record<string, unknown> };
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
            res.setHeader("Content-Type", "application/json");
            res.end('{"ok":true}');
          } catch {
            res.statusCode = 400;
            res.end('{"ok":false}');
          }
        });
        return;
      }

      next();
    });
  };

  return {
    name: "lan-sync-plugin",
    configureServer(server) {
      attachMiddleware(server.middlewares, () => server.config.server.port || 5173);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares, () => server.config.preview.port || 4173);
    },
  };
}
