// iahp tray: a menu-bar icon. One click shows the usage left for each registered agent.
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { app, Tray, nativeImage } = require("electron");

const here = path.dirname(fileURLToPath(import.meta.url));

app.on("window-all-closed", () => {});

app.whenReady().then(() => {
  const image = nativeImage.createFromPath(path.join(here, "iconTemplate.png"));
  image.setTemplateImage?.(true);
  const tray = new Tray(image);
  tray.setToolTip?.("IAHP");
  app.dock?.hide?.();
});
