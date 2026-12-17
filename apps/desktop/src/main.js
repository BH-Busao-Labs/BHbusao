const { app, BrowserWindow, utilityProcess } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const crypto = require("node:crypto");

const PORT = 20000 + Math.floor(Math.random() * 20000);
const TOKEN = process.env.BHBUSAO_TOKEN || crypto.randomBytes(32).toString("base64url");

let serviceProcess = null;
let mainWindow = null;

function servicePaths() {
  const base = app.isPackaged
    ? path.join(process.resourcesPath, "app.asar.unpacked", "service")
    : path.join(__dirname, "..", "service");
  return {
    entry: path.join(base, "scripts", "local-api.mjs"),
    web: path.join(base, "web"),
  };
}

function locateDatabase() {
  const candidates = [
    process.env.BHBUSAO_DB,
    path.join(app.getPath("userData"), "bhbusao-full.sqlite"),
    path.join(process.resourcesPath || "", "bhbusao-full.sqlite"),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function healthCheck(timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const attempt = () => {
      const req = http.get({ host: "127.0.0.1", port: PORT, path: "/api/health", timeout: 700 }, (res) => {
        res.resume();
        if (res.statusCode === 200) return resolve(true);
        retry();
      });
      req.on("error", retry);
      req.on("timeout", () => { req.destroy(); retry(); });
    };
    const retry = () => {
      if (Date.now() > deadline) return resolve(false);
      setTimeout(attempt, 250);
    };
    attempt();
  });
}

async function startService(dbPath) {
  const { entry, web } = servicePaths();
  if (!fs.existsSync(entry)) return null;
  serviceProcess = utilityProcess.fork(entry, [dbPath, String(PORT), web], {
    env: {
      ...process.env,
      BHBUSAO_TOKEN: TOKEN,
      // node:sqlite is unflagged in modern Node, but keep the flag for older runtimes.
      NODE_OPTIONS: `${process.env.NODE_OPTIONS || ""} --experimental-sqlite`.trim(),
    },
    stdio: "pipe",
  });
  serviceProcess.stderr?.on("data", (d) => console.error("[bhbusao-service]", String(d).trim()));
  serviceProcess.on("exit", (code) => {
    console.error("[bhbusao-service] exited", code);
    serviceProcess = null;
  });
  const ok = await healthCheck();
  if (!ok) {
    try { serviceProcess?.kill(); } catch {}
    serviceProcess = null;
    return null;
  }
  return { url: `http://127.0.0.1:${PORT}/`, token: TOKEN };
}

function createWindow(url) {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    title: "BH Busão",
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  mainWindow.loadURL(url);
  mainWindow.on("closed", () => { mainWindow = null; });
}

function showServiceUnavailable() {
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>BH Busão</title>
<body style="font-family:system-ui;padding:2rem;max-width:720px;margin:auto">
<h1>BH Busão</h1>
<p>A base operacional GTFS (SQLite) ainda não está instalada neste computador.</p>
<p>Coloque o arquivo <code>bhbusao-full.sqlite</code> na pasta de dados do aplicativo e reinicie:</p>
<pre style="background:#eef;padding:1rem;border-radius:8px">${app.getPath("userData")}</pre>
<p>Enquanto isso, o catálogo de linhas e paradas continua disponível offline no aplicativo.</p>
</body></html>`;
  const tmp = path.join(app.getPath("userData"), "service-unavailable.html");
  try { fs.mkdirSync(app.getPath("userData"), { recursive: true }); fs.writeFileSync(tmp, html); } catch {}
  createWindow("file://" + tmp);
}

app.whenReady().then(async () => {
  const dbPath = locateDatabase();
  if (dbPath) {
    const svc = await startService(dbPath);
    if (svc) {
      console.log(`[bhbusao] local service ready at ${svc.url}`);
      createWindow(svc.url);
      return;
    }
  }
  const webIndex = path.join(app.getPath("userData"), "web-fallback-unused");
  void webIndex;
  showServiceUnavailable();
});

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) app.emit("ready"); });
app.on("before-quit", () => {
  try { serviceProcess?.kill(); } catch {}
  serviceProcess = null;
});
