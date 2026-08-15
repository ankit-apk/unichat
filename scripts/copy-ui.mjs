import { cpSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dest = path.join(root, "dist", "ui");
const flutterWeb = path.join(
  root,
  "apps",
  "unichat_desktop",
  "build",
  "web",
);
const vanilla = path.join(root, "src", "ui");

function hasFlutterWeb() {
  return existsSync(path.join(flutterWeb, "index.html"));
}

function flutterAvailable() {
  const probe = spawnSync("flutter", ["--version"], {
    encoding: "utf8",
    stdio: "pipe",
  });
  return probe.status === 0;
}

if (
  process.env.SKIP_FLUTTER_WEB !== "1" &&
  !hasFlutterWeb() &&
  flutterAvailable()
) {
  console.log("Building Flutter web (default UniChat webapp)…");
  const built = spawnSync(
    "flutter",
    ["build", "web", "--release", "--base-href", "/"],
    {
      cwd: path.join(root, "apps", "unichat_desktop"),
      stdio: "inherit",
      env: process.env,
    },
  );
  if (built.status !== 0) {
    console.warn("Flutter web build failed; falling back if a vanilla UI exists.");
  }
}

mkdirSync(path.dirname(dest), { recursive: true });
if (existsSync(dest)) {
  rmSync(dest, { recursive: true, force: true });
}

if (hasFlutterWeb()) {
  mkdirSync(dest, { recursive: true });
  cpSync(flutterWeb, dest, { recursive: true });
  console.log("Copied Flutter web UI to dist/ui (default webapp)");
} else if (existsSync(path.join(vanilla, "index.html"))) {
  mkdirSync(dest, { recursive: true });
  cpSync(vanilla, dest, { recursive: true });
  console.warn(
    "Flutter web build missing — copied src/ui instead. Run `npm run build:ui` to ship Flutter as the webapp.",
  );
} else {
  console.warn("No web UI found to copy.");
}
