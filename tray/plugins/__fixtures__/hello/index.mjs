// Test fixture (PLUG-1): exercises every contribution once. Not discovered in production (the host skips folders starting with "_").
export default async function (minion) {
  const greet = async () => (await minion.prefs.get()).greeting;
  minion.handle("greet", greet);
  minion.handle("echo", (...args) => args); // a page call's arguments arrive as they were passed
  minion.commands.register("hello.greet", async () => { minion.ui.setGlance({ rows: [{ label: "greeted", value: await greet(), level: "ok" }] }); });
  minion.hub.onRecord("hello.ping", (rec) => minion.store.set("last", rec.p));
  minion.hub.answer("hello.ping", async () => [{ src: "plugin:hello", kind: "hello.ping", subj: "x", t: new Date().toISOString(), p: (await minion.store.get("last")) ?? {} }]);
  minion.handle("slow", () => new Promise(() => {})); // never answers: the page call must time out, not wait
  minion.handle("hang", () => { for (;;); }); // a busy loop: the heartbeat must notice
  minion.handle("crash", () => { setTimeout(() => process.exit(3), 0); });
  minion.on("start", async () => {
    minion.ui.setMenu([{ command: "hello.greet", title: "Say hello" }]);
    minion.ui.setGlance({ rows: [{ label: "hello", value: await greet() }] });
  });
}
