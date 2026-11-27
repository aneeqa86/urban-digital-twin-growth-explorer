/** Tiny DOM helpers (no UI framework: Calcite web components do the heavy lifting). */

type Child = Node | string | null | undefined | false;
export type Props = Record<string, unknown>;

/**
 * Creates an element. Keys in `props` are assigned as properties when the element has them
 * (or will, after custom-element upgrade), `attr:*` keys as attributes, `on:*` keys as listeners.
 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on:")) {
      el.addEventListener(key.slice(3), value as EventListener);
    } else if (key.startsWith("attr:")) {
      el.setAttribute(key.slice(5), value === true ? "" : String(value));
    } else if (key === "class") {
      el.className = String(value);
    } else if (key === "style" && typeof value === "object") {
      Object.assign(el.style, value);
    } else {
      (el as unknown as Record<string, unknown>)[key] = value;
    }
  }
  append(el, ...children);
  return el;
}

export function append(parent: Element, ...children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
}

export function clear(el: Element): void {
  el.replaceChildren();
}

/** Re-runs registered render callbacks when the locale changes (live EN/AR switching). */
export class Localizer {
  private readonly bindings = new Set<() => void>();

  /** Registers `fn`, runs it once now, and again on every locale change. Returns an unbind function. */
  bind(fn: () => void): () => void {
    this.bindings.add(fn);
    fn();
    return () => this.bindings.delete(fn);
  }

  text(el: Element, get: () => string): Element {
    this.bind(() => {
      el.textContent = get();
    });
    return el;
  }

  prop<T extends object>(el: T, name: string, get: () => unknown): T {
    this.bind(() => {
      (el as Record<string, unknown>)[name] = get();
    });
    return el;
  }

  refresh(): void {
    for (const fn of [...this.bindings]) fn();
  }
}

export function downloadText(filename: string, text: string, type = "application/json"): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}
