// PLUG-1 (docs/specs/minion-plugins.md `exec`, P5): spawn a program without a shell, in its own process group, and hand the host something it can
// listen to and kill. The host has already checked the program against the plugin's consented list; this only runs it.
// See also:
//   tray/plugins/host.mjs - checks the permission and keeps the child on the plugin's dispose list.
//   tray/main.mjs - passes spawnProgram(child_process) as services.spawn.
export const spawnProgram = (cp, { setTimer = setTimeout, clearTimer = clearTimeout } = {}) => (cmd, args, { cwd, env, timeoutMs } = {}) => {
  const c = cp.spawn(cmd, args, { cwd, env: { ...process.env, ...env }, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const outs = new Set(), exits = new Set();
  let done = false;
  const finish = (code, signal) => { if (done) return; done = true; clearTimer(timer); exits.forEach((f) => f(code, signal)); };
  const kill = (sig = "SIGTERM") => { try { process.kill(-c.pid, sig); } catch { try { c.kill(sig); } catch { /* already gone */ } } };
  const timer = timeoutMs ? setTimer(() => { kill("SIGTERM"); setTimer(() => kill("SIGKILL"), 10_000); }, timeoutMs) : null;
  c.stdout.on("data", (d) => outs.forEach((f) => f("stdout", d.toString())));
  c.stderr.on("data", (d) => outs.forEach((f) => f("stderr", d.toString())));
  c.on("error", (e) => finish(-1, e.code ?? "error"));
  c.on("close", (code, signal) => finish(code, signal));
  return { pid: c.pid, onOutput: (f) => outs.add(f), onExit: (f) => exits.add(f), kill };
};
