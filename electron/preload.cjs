const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("cMindMap", {
  chooseFile: () => ipcRenderer.invoke("file:choose"),
  chooseFolder: () => ipcRenderer.invoke("folder:choose"),
  openFile: (filePath) => ipcRenderer.invoke("file:open", filePath),
  showInFolder: (filePath) => ipcRenderer.invoke("file:showInFolder", filePath),
  openUrl: (url) => ipcRenderer.invoke("url:open", url),
  exportMarkdown: (fileName, content) => ipcRenderer.invoke("markdown:export", { fileName, content }),
});

window.addEventListener("DOMContentLoaded", () => {
  document.documentElement.dataset.runtime = "electron";
});
