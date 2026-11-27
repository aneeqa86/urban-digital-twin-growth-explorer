import type { ConfigIssue } from "../config/index.ts";

/**
 * Startup error screen for missing or invalid env vars. Deliberately plain DOM (no Calcite,
 * no SDK) so it renders even when the configuration needed to load anything else is absent.
 */
export function renderConfigError(root: HTMLElement, issues: ConfigIssue[]): void {
  root.replaceChildren();
  const main = document.createElement("main");
  main.className = "config-error";
  main.setAttribute("role", "alert");

  const h1 = document.createElement("h1");
  h1.textContent = "Configuration needed";
  const intro = document.createElement("p");
  intro.textContent =
    "This deployment is missing environment variables. Add them in .env.local (local) or in Vercel project settings, then rebuild.";

  const list = document.createElement("ul");
  for (const issue of issues) {
    const li = document.createElement("li");
    const code = document.createElement("code");
    code.textContent = issue.variable;
    li.append(code, ` is ${issue.problem}. ${issue.hint}.`);
    list.append(li);
  }

  const help = document.createElement("p");
  help.textContent =
    "Run scripts/publish_content.py to create the content and generate a ready-to-copy .env file. See docs/DEPLOY.md.";

  main.append(h1, intro, list, help);
  root.append(main);
}
