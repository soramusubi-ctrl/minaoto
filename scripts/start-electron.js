const { spawn } = require("node:child_process");
const path = require("node:path");

const electronPath = require("electron");
const appPath = path.resolve(__dirname, "..");
const passthroughArgs = process.argv.slice(2);
const args = passthroughArgs.length > 0 ? passthroughArgs : [appPath];

const child = spawn(electronPath, args, {
  stdio: "inherit",
  windowsHide: false
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exit(code ?? 0);
});

child.on("error", (error) => {
  console.error(error);
  process.exit(1);
});
