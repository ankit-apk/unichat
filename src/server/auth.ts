/**
 * Local API protection: shared token + loopback origin checks.
 *
 * Token source (first match):
 * 1. UNICHAT_API_TOKEN env
 * 2. dataRoot/api-token file (auto-created)
 *
 * When UNICHAT_ALLOW_INSECURE=1, auth is disabled (explicit opt-out).
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";

export function getOrCreateApiToken(dataRoot: string): string {
  if (process.env.UNICHAT_API_TOKEN) {
    return process.env.UNICHAT_API_TOKEN;
  }
  mkdirSync(dataRoot, { recursive: true });
  const file = path.join(dataRoot, "api-token");
  if (existsSync(file)) {
    return readFileSync(file, "utf8").trim();
  }
  const token = crypto.randomBytes(24).toString("base64url");
  writeFileSync(file, token, { mode: 0o600 });
  return token;
}

export function authDisabled(): boolean {
  return (
    process.env.UNICHAT_ALLOW_INSECURE === "1" ||
    process.env.UNICHAT_ALLOW_INSECURE === "true"
  );
}

export function createAuthMiddleware(token: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (authDisabled()) {
      next();
      return;
    }
    // Public read-only endpoints. Flutter web loads fonts/wasm/json without
    // Authorization headers; blocking them replaces MaterialIcons with 401 JSON
    // and every Icon() renders as a missing-glyph box.
    const p = req.path;
    if (
      (req.method === "GET" || req.method === "HEAD") &&
      (p === "/api/health" || !p.startsWith("/api"))
    ) {
      next();
      return;
    }
    // UI bootstrap needs settings without header once — only GET /api/settings is open for local UX,
    // but mutating methods always require token.
    if (req.method === "GET" && (p === "/api/settings" || p === "/api/auth/status")) {
      next();
      return;
    }

    const header =
      (req.headers.authorization as string | undefined) ||
      (req.headers["x-unichat-token"] as string | undefined) ||
      "";
    let provided = "";
    if (header.toLowerCase().startsWith("bearer ")) {
      provided = header.slice(7).trim();
    } else if (header) {
      provided = header.trim();
    }
    // Also accept query token for EventSource/fetch simplicity in local UI
    if (!provided && typeof req.query.token === "string") {
      provided = req.query.token;
    }
    // Cookie
    if (!provided && req.headers.cookie) {
      const m = /unichat_token=([^;]+)/.exec(req.headers.cookie);
      if (m) provided = decodeURIComponent(m[1]!);
    }

    if (!provided || !timingSafeEqual(provided, token)) {
      res.status(401).json({
        error: "Unauthorized — set Authorization: Bearer <token> or X-Unichat-Token",
        hint: "Token is in ~/.unichat/api-token or UNICHAT_API_TOKEN",
      });
      return;
    }
    next();
  };
}

function timingSafeEqual(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a);
    const bb = Buffer.from(b);
    if (ba.length !== bb.length) {
      // still compare to avoid length leak timing on equal path only
      return false;
    }
    return crypto.timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

/** Reject non-loopback hosts for Host header when bind is localhost. */
export function createOriginGuard() {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (authDisabled()) {
      next();
      return;
    }
    const host = (req.headers.host || "").split(":")[0]?.toLowerCase() || "";
    const allowedHosts = new Set([
      "127.0.0.1",
      "localhost",
      "[::1]",
      "::1",
    ]);
    // Allow empty host (some clients)
    if (host && !allowedHosts.has(host)) {
      res.status(403).json({
        error: `Forbidden host: ${host}. UniChat binds to loopback only.`,
      });
      return;
    }
    const origin = req.headers.origin;
    if (origin) {
      try {
        const u = new URL(origin);
        if (!allowedHosts.has(u.hostname.toLowerCase())) {
          res.status(403).json({ error: `Forbidden origin: ${origin}` });
          return;
        }
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, PATCH, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Unichat-Token");
        res.setHeader("Access-Control-Allow-Credentials", "true");
        if (req.method === "OPTIONS") {
          res.sendStatus(204);
          return;
        }
      } catch {
        res.status(403).json({ error: "Invalid Origin" });
        return;
      }
    }
    next();
  };
}
