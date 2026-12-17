#!/usr/bin/env node
// Prepares the self-contained local service bundle for the Electron package:
//   apps/desktop/service/scripts/local-api.mjs
//   apps/desktop/service/packages/core/package.json (type: module)
//   apps/desktop/service/packages/core/dist/...
//   apps/desktop/service/web/...
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const serviceDir = join(root, "apps", "desktop", "service");
const localApi = join(root, "scripts", "local-api.mjs");
const coreDir = join(root, "packages", "core");
const coreDist = join(coreDir, "dist");
const corePkg = join(coreDir, "package.json");
const webDist = join(root, "apps", "web", "dist");

function fail(msg) {
  console.error(`[prepare-desktop-service] ERRO: ${msg}`);
  process.exit(1);
}

if (!existsSync(localApi)) fail(`local-api.mjs ausente: ${localApi}`);
if (!existsSync(coreDist)) fail(`packages/core/dist ausente — execute "npm run build -w @bhbusao/core" antes.`);
for (const mod of ["index.js", "transport/astar.js", "transport/calendar.js", "data/gtfsImport.js", "data/gtfs.js"]) {
  if (!existsSync(join(coreDist, mod))) fail(`módulo compilado ausente: packages/core/dist/${mod}`);
}
if (!existsSync(webDist)) fail(`apps/web/dist ausente — execute "npm run build -w @bhbusao/web" antes.`);
if (!existsSync(join(webDist, "index.html"))) fail("apps/web/dist/index.html ausente.");
if (!existsSync(corePkg)) fail("packages/core/package.json ausente.");
const pkg = JSON.parse(readFileSync(corePkg, "utf8"));
if (pkg.type !== "module") fail('packages/core/package.json deve conter "type": "module".');

rmSync(serviceDir, { recursive: true, force: true });
mkdirSync(join(serviceDir, "scripts"), { recursive: true });
mkdirSync(join(serviceDir, "packages", "core"), { recursive: true });

cpSync(localApi, join(serviceDir, "scripts", "local-api.mjs"));
cpSync(corePkg, join(serviceDir, "packages", "core", "package.json"));
cpSync(coreDist, join(serviceDir, "packages", "core", "dist"), { recursive: true });
cpSync(webDist, join(serviceDir, "web"), { recursive: true });

console.log("desktop service bundle ready:", serviceDir);
