// PLUG-1 (P4): the two ways to start a plugin's process, both returning {postMessage, onMessage, onExit, kill} for host.mjs.
// See also:
//   tray/plugins/host.mjs - takes one of these as `fork`.
//   tray/main.mjs - passes utilityFork(electron.utilityProcess); tray/plugins/host.test.mjs passes nodeFork(child_process.fork).

export const utilityFork = (utilityProcess) => ({ id, modulePath }) => {
  const c = utilityProcess.fork(modulePath, [], { serviceName: `minion-plugin-${id}`, stdio: "inherit" });
  return { postMessage: (m) => c.postMessage(m), onMessage: (fn) => c.on("message", fn), onExit: (fn) => c.on("exit", fn), kill: () => c.kill() };
};

export const nodeFork = (childProcess) => ({ modulePath }) => {
  const c = childProcess.fork(modulePath, [], { stdio: ["ignore", "inherit", "inherit", "ipc"] });
  return { postMessage: (m) => { if (c.connected) c.send(m); }, onMessage: (fn) => c.on("message", fn), onExit: (fn) => c.on("exit", (code, sig) => fn(code ?? sig)), kill: () => c.kill("SIGKILL") };
};
