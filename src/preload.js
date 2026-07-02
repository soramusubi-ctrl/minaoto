const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("gardenKeyboard", {
  platform: process.platform
});
