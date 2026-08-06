import { describe, it, expect } from "vitest";
import path from "node:path";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolveSandbox, sandboxStatus } from "./spawn.js";

describe("sandbox resolve", () => {
  it("reports platform capabilities", () => {
    const s = sandboxStatus();
    expect(s.platform).toBeTruthy();
    expect(typeof s.seatbelt).toBe("boolean");
    expect(typeof s.bwrap).toBe("boolean");
  });

  it("wraps command with seatbelt on darwin when available", () => {
    const iso = mkdtempSync(path.join(tmpdir(), "uc-sb-"));
    mkdirSync(path.join(iso, "src"), { recursive: true });
    writeFileSync(path.join(iso, "src", "a.txt"), "x");
    const r = resolveSandbox({
      command: "echo",
      args: ["hi"],
      cwd: iso,
      isolationPath: iso,
      mode: "editor",
      dataRoot: path.join(iso, "data"),
      disableSandbox: false,
    });
    if (process.platform === "darwin" && sandboxStatus().seatbelt) {
      expect(r.info.enabled).toBe(true);
      expect(r.info.backend).toBe("seatbelt");
      expect(r.command).toBe("sandbox-exec");
      expect(r.args[0]).toBe("-f");
    } else {
      expect(["env-only", "bwrap", "seatbelt", "disabled"]).toContain(
        r.info.backend,
      );
    }
  });

  it("honors disableSandbox", () => {
    const iso = mkdtempSync(path.join(tmpdir(), "uc-sb2-"));
    const r = resolveSandbox({
      command: "echo",
      args: ["hi"],
      cwd: iso,
      isolationPath: iso,
      mode: "reviewer",
      disableSandbox: true,
    });
    expect(r.info.backend).toBe("disabled");
    expect(r.command).toBe("echo");
  });

  it("reviewer profile allows agent cache writes, not only tmp", () => {
    const iso = mkdtempSync(path.join(tmpdir(), "uc-sb3-"));
    const data = path.join(iso, "data");
    mkdirSync(data, { recursive: true });
    const r = resolveSandbox({
      command: "true",
      args: [],
      cwd: iso,
      isolationPath: iso,
      mode: "reviewer",
      dataRoot: data,
      disableSandbox: false,
    });
    if (process.platform === "darwin" && r.info.backend === "seatbelt" && r.info.profilePath) {
      const profile = readFileSync(r.info.profilePath, "utf8");
      // Must allow agent tmp under isolation + cache writes — not tmp-only
      expect(profile).toContain(".unichat-tmp");
      expect(profile).toMatch(/file-write\*/);
      // Isolation project root itself is not blanket-writable (only .unichat-tmp)
      expect(profile.includes(`(subpath "${iso}")`)).toBe(false);
    }
  });
});
