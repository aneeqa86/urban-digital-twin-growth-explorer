import "./styles/app.css";
import { loadConfig } from "./config/index.ts";
import { renderConfigError } from "./ui/configError.ts";

const root = document.getElementById("app");

async function boot(): Promise<void> {
  if (!root) return;
  const result = loadConfig();
  if (!result.ok) {
    renderConfigError(root, result.issues);
    return;
  }
  // The shell and the ArcGIS SDK are code-split so the error screen above stays tiny.
  const { startApp } = await import("./app/startApp.ts");
  await startApp(root, result.config, result.warnings);
}

void boot();
