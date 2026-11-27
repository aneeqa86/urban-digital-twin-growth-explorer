import type { AppConfig, ConfigIssue } from "../config/index.ts";

/** Placeholder entry point; replaced by the full shell in milestone 3. */
export async function startApp(root: HTMLElement, config: AppConfig, warnings: ConfigIssue[]): Promise<void> {
  root.textContent = `Configured for ${config.portalUrl} (${warnings.length} warnings).`;
}
