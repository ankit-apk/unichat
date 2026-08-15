import { describe, it, expect, beforeEach, afterEach } from "vitest";
import path from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  getOrCreateApiToken,
  createAuthMiddleware,
  authDisabled,
} from "./auth.js";
import type { Request, Response } from "express";

describe("api auth", () => {
  let dir: string;
  const prevInsecure = process.env.UNICHAT_ALLOW_INSECURE;
  const prevToken = process.env.UNICHAT_API_TOKEN;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "uc-auth-"));
    delete process.env.UNICHAT_ALLOW_INSECURE;
    delete process.env.UNICHAT_API_TOKEN;
  });
  afterEach(() => {
    if (prevInsecure === undefined) delete process.env.UNICHAT_ALLOW_INSECURE;
    else process.env.UNICHAT_ALLOW_INSECURE = prevInsecure;
    if (prevToken === undefined) delete process.env.UNICHAT_API_TOKEN;
    else process.env.UNICHAT_API_TOKEN = prevToken;
    rmSync(dir, { recursive: true, force: true });
  });

  it("creates stable token file", () => {
    const t1 = getOrCreateApiToken(dir);
    const t2 = getOrCreateApiToken(dir);
    expect(t1).toBe(t2);
    expect(t1.length).toBeGreaterThan(10);
  });

  it("rejects missing token on mutating routes", () => {
    const token = getOrCreateApiToken(dir);
    const mw = createAuthMiddleware(token);
    let status = 0;
    let body: unknown;
    const req = {
      method: "POST",
      path: "/api/runs",
      headers: {},
      query: {},
    } as unknown as Request;
    const res = {
      status(c: number) {
        status = c;
        return this;
      },
      json(b: unknown) {
        body = b;
      },
    } as unknown as Response;
    let nextCalled = false;
    mw(req, res, () => {
      nextCalled = true;
    });
    expect(nextCalled).toBe(false);
    expect(status).toBe(401);
    expect((body as { error: string }).error).toMatch(/Unauthorized/i);
  });

  it("allows unauthenticated GET of Flutter static assets", () => {
    const token = getOrCreateApiToken(dir);
    const mw = createAuthMiddleware(token);
    for (const p of [
      "/assets/fonts/MaterialIcons-Regular.otf",
      "/assets/FontManifest.json",
      "/assets/AssetManifest.bin",
      "/canvaskit/canvaskit.wasm",
      "/icons/Icon-192.png",
    ]) {
      const req = {
        method: "GET",
        path: p,
        headers: {},
        query: {},
      } as unknown as Request;
      const res = {} as Response;
      let nextCalled = false;
      mw(req, res, () => {
        nextCalled = true;
      });
      expect(nextCalled).toBe(true);
    }
  });

  it("still requires a token for API GETs", () => {
    const token = getOrCreateApiToken(dir);
    const mw = createAuthMiddleware(token);
    let status = 0;
    const req = {
      method: "GET",
      path: "/api/conversations",
      headers: {},
      query: {},
    } as unknown as Request;
    const res = {
      status(c: number) {
        status = c;
        return this;
      },
      json() {},
    } as unknown as Response;
    let nextCalled = false;
    mw(req, res, () => {
      nextCalled = true;
    });
    expect(nextCalled).toBe(false);
    expect(status).toBe(401);
  });

  it("allows bearer token", () => {
    const token = getOrCreateApiToken(dir);
    const mw = createAuthMiddleware(token);
    const req = {
      method: "POST",
      path: "/api/runs",
      headers: { authorization: `Bearer ${token}` },
      query: {},
    } as unknown as Request;
    const res = {} as Response;
    let nextCalled = false;
    mw(req, res, () => {
      nextCalled = true;
    });
    expect(nextCalled).toBe(true);
  });

  it("authDisabled when UNICHAT_ALLOW_INSECURE", () => {
    process.env.UNICHAT_ALLOW_INSECURE = "1";
    expect(authDisabled()).toBe(true);
  });
});
