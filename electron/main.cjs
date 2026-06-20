const { app, BrowserWindow, dialog, ipcMain, screen, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");

const appIconPath = path.join(__dirname, "../assets/app-icon.ico");
const stateServerPath = path.join(__dirname, "../server/state-server.cjs");
const stateServerHost = process.env.C_MIND_MAP_STATE_HOST || "127.0.0.1";
const stateServerPort = Number(process.env.C_MIND_MAP_STATE_PORT || 5174);
const fallbackMarkdownFileName = "構造化テキスト.md";
let stateServerProcess = null;

const sanitizeMarkdownFileName = (fileName) => {
  if (typeof fileName !== "string") {
    return fallbackMarkdownFileName;
  }

  const normalized = fileName
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  const safeName = normalized.length > 0 ? normalized : fallbackMarkdownFileName;
  return safeName.toLowerCase().endsWith(".md") ? safeName : `${safeName}.md`;
};

const calculateInitialWindowBounds = () => {
  const { width: workAreaWidth, height: workAreaHeight } = screen.getPrimaryDisplay().workAreaSize;
  const targetRatio = 16 / 9;
  let height = Math.round(workAreaHeight * 0.75);
  let width = Math.round(height * targetRatio);

  if (width > workAreaWidth) {
    width = Math.round(workAreaWidth * 0.9);
    height = Math.round(width / targetRatio);
  }

  return { width, height };
};

const createWindow = () => {
  const { width, height } = calculateInitialWindowBounds();
  const mainWindow = new BrowserWindow({
    width,
    height,
    center: true,
    minWidth: 960,
    minHeight: 540,
    title: "C Mind Map",
    icon: appIconPath,
    backgroundColor: "#f4f1ea",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });
  mainWindow.setAspectRatio(16 / 9);

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
  }
};

const checkStateServerHealth = () =>
  new Promise((resolve) => {
    const request = http.get(
      {
        host: stateServerHost,
        port: stateServerPort,
        path: "/health",
        timeout: 750,
      },
      (response) => {
        response.resume();
        resolve(response.statusCode === 200);
      },
    );

    request.on("timeout", () => {
      request.destroy();
      resolve(false);
    });
    request.on("error", () => resolve(false));
  });

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const waitForStateServer = async () => {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (await checkStateServerHealth()) {
      return true;
    }
    await sleep(100);
  }
  return false;
};

const ensureStateServer = async () => {
  if (await checkStateServerHealth()) {
    return;
  }

  if (stateServerProcess) {
    await waitForStateServer();
    return;
  }

  stateServerProcess = spawn(process.execPath, ["--no-warnings", stateServerPath], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    stdio: "ignore",
    windowsHide: true,
  });
  stateServerProcess.on("exit", () => {
    stateServerProcess = null;
  });
  stateServerProcess.unref();

  await waitForStateServer();
};

app.setAppUserModelId("com.local.c-mind-map");

ipcMain.handle("file:choose", async (event) => {
  const parentWindow = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(parentWindow ?? undefined, {
    properties: ["openFile", "multiSelections"],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return [];
  }

  return result.filePaths.map((filePath) => ({
    path: filePath,
    name: path.basename(filePath),
  }));
});

ipcMain.handle("folder:choose", async (event) => {
  const parentWindow = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(parentWindow ?? undefined, {
    properties: ["openDirectory", "multiSelections"],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return [];
  }

  return result.filePaths.map((folderPath) => ({
    path: folderPath,
    name: path.basename(folderPath),
  }));
});

ipcMain.handle("file:open", async (_event, filePath) => {
  if (typeof filePath !== "string" || filePath.length === 0) {
    return { ok: false, error: "Invalid file path." };
  }

  const error = await shell.openPath(filePath);
  return error ? { ok: false, error } : { ok: true };
});

ipcMain.handle("file:showInFolder", async (_event, filePath) => {
  if (typeof filePath !== "string" || filePath.length === 0) {
    return { ok: false, error: "Invalid file path." };
  }

  shell.showItemInFolder(filePath);
  return { ok: true };
});

ipcMain.handle("url:open", async (_event, url) => {
  if (typeof url !== "string" || url.length === 0) {
    return { ok: false, error: "Invalid URL." };
  }

  try {
    await shell.openExternal(url);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "URL open failed." };
  }
});

ipcMain.handle("markdown:export", async (event, payload) => {
  if (!payload || typeof payload !== "object") {
    return { ok: false, error: "Invalid export payload." };
  }

  const { fileName, content } = payload;
  if (typeof content !== "string" || content.length === 0) {
    return { ok: false, error: "Markdown content is empty." };
  }

  const parentWindow = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(parentWindow ?? undefined, {
    properties: ["openDirectory"],
    title: "Markdownの出力先フォルダーを選択",
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { ok: false, canceled: true };
  }

  const safeFileName = sanitizeMarkdownFileName(fileName);
  const outputPath = path.join(result.filePaths[0], safeFileName);
  await fs.writeFile(outputPath, content, "utf8");
  return { ok: true, path: outputPath, name: safeFileName };
});

app.whenReady().then(async () => {
  await ensureStateServer();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
