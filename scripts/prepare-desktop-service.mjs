#!/usr/bin/env node
// Prepares the self-contained local service bundle for the Electron package:
//   apps/desktop/service/scripts/local-api.mjs
//   apps/desktop/service/packages/core/dist/...
//   apps/desktop/build/web/... (served by the local API; also fallback file UI)
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const serviceDir = join(root, "apps", "desktop", "service");
rmSync(serviceDir, { recursive: true, force: true });
mkdirSync(join(serviceDir, "scripts"), { recursive: true });
mkdirSync(join(serviceDir, "packages", "core"), { recursive: true });

cpSync(join(root, "scripts", "local-api.mjs"), join(serviceDir, "scripts", "local-api.mjs"));
cpSync(join(root, "packages", "core", "dist"), join(serviceDir, "packages", "core", "dist"), { recursive: true });

const webDist = join(root, "apps", "web", "dist");
if (!existsSync(webDist)) throw new Error("apps/web/dist not found; run the web build first");
const desktopWeb = join(serviceDir, "web");
rmSync(desktopWeb, { recursive: true, force: true });
cpSync(webDist, desktopWeb, { recursive: true });
console.log("desktop service bundle ready");
