const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  const webIndex = path.join(__dirname, "..", "build", "web", "index.html");
  if (fs.existsSync(webIndex)) {
    win.loadFile(webIndex);
  } else {
    win.loadURL("http://localhost:5173");
  }
}

app.whenReady().then(createWindow);
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
