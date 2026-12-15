const ACTIVE_DIALOGS = new Set();
let observer = null;
let refreshQueued = false;

const FALLBACKS = {
  dark: { background: "#17191c", surface: "#202329", field: "#111317", text: "#e5e7eb", muted: "#a5aab3", border: "#454a54", accent: "#c58b45" },
  light: { background: "#f0eee8", surface: "#fffdf8", field: "#ffffff", text: "#242424", muted: "#656565", border: "#c9c4b8", accent: "#8e5c27" }
};

const THEME_VARIABLES = {
  background: ["--navis-window", "--color-background", "--color-bg", "--background-color", "--window-background", "--app-background"],
  surface: ["--navis-surface", "--color-surface", "--surface-color", "--panel-background", "--window-surface"],
  field: ["--navis-field", "--form-field-background", "--input-background", "--color-field-background", "--field-background"],
  text: ["--navis-ink", "--color-text-primary", "--color-text", "--text-color", "--foreground"],
  muted: ["--navis-ink-muted", "--color-text-secondary", "--text-muted", "--color-text-muted"],
  border: ["--navis-line", "--color-border", "--border-color", "--color-border-subtle"],
  accent: ["--navis-accent", "--color-accent", "--accent-color", "--color-warm-1", "--color-warm-2"],
  font: ["--navis-font-text", "--font-primary", "--font-body", "--font-ui"],
  heading: ["--navis-font-stencil", "--font-secondary", "--font-heading", "--font-title"]
};

function getStyle(element) {
  if (!element || typeof getComputedStyle !== "function") return null;
  try { return getComputedStyle(element); }
  catch (_error) { return null; }
}

function usableValue(value) {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  return normalized.length > 0 &&
    !["initial", "inherit", "unset", "revert", "revert-layer", "none"].includes(normalized) &&
    normalized !== "transparent" &&
    normalized !== "rgba(0, 0, 0, 0)" &&
    !normalized.startsWith("url(") &&
    !normalized.includes("gradient(");
}

function readVariable(sources, candidates) {
  for (const source of sources) {
    const style = getStyle(source);
    if (!style) continue;
    for (const name of candidates) {
      const value = style.getPropertyValue(name).trim();
      if (usableValue(value)) return value;
    }
  }
  return null;
}

function readComputed(sources, property) {
  for (const source of sources) {
    const value = getStyle(source)?.[property]?.trim?.();
    if (usableValue(value)) return value;
  }
  return null;
}

function colorLuminance(value) {
  if (!value) return null;
  let channels = null;
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    let source = hex[1];
    if (source.length === 3) source = source.split("").map(part => part + part).join("");
    channels = [0, 2, 4].map(index => parseInt(source.slice(index, index + 2), 16) / 255);
  } else {
    const rgb = value.match(/rgba?\(([^)]+)\)/i);
    if (rgb) {
      const parts = rgb[1].split(/[\s,\/]+/).filter(Boolean).slice(0, 3);
      if (parts.length === 3) {
        channels = parts.map(part => {
          const number = parseFloat(part);
          return part.includes("%") ? number / 100 : number / 255;
        });
      }
    }
  }
  if (!channels || channels.some(channel => !Number.isFinite(channel))) return null;
  const linear = channels.map(channel => {
    const normalized = Math.min(1, Math.max(0, channel));
    return normalized <= 0.04045 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function detectColorScheme(bodyStyle, background, root) {
  const body = document.body;
  const rootClasses = root?.classList;
  if (body?.classList.contains("theme-light") || rootClasses?.contains("theme-light")) return "light";
  if (body?.classList.contains("theme-dark") || rootClasses?.contains("theme-dark")) return "dark";
  const scheme = bodyStyle?.colorScheme || getStyle(document.documentElement)?.colorScheme;
  if (scheme === "light" || scheme === "dark") return scheme;
  const luminance = colorLuminance(background);
  if (luminance !== null) return luminance > 0.52 ? "light" : "dark";
  try {
    if (window.matchMedia?.("(prefers-color-scheme: light)").matches) return "light";
  } catch (_error) {
    // Use the Foundry dark fallback when the browser preference is unavailable.
  }
  return "dark";
}

function findThemeSamples(root) {
  const app = document.querySelector(".application:not(.impmal-cover-application), .window-app:not(.impmal-cover-application)");
  const sidebar = document.querySelector("#sidebar");
  const chat = document.querySelector("#chat");
  const formControl = document.querySelector("input:not([type='hidden']), button");
  return {
    app, sidebar, chat, formControl,
    sources: [document.body, document.documentElement, app, sidebar, chat, root].filter(Boolean)
  };
}

function detectThemeName() {
  const bodyClasses = [...(document.body?.classList ?? [])];
  if (bodyClasses.includes("apex-skin")) return "apex-imperialis";
  const customTheme = bodyClasses.find(name =>
    name !== "game" && name !== "theme-light" && name !== "theme-dark" &&
    (name.includes("theme") || name.includes("skin"))
  );
  return customTheme || "foundry";
}

function themeSnapshot(root) {
  const samples = findThemeSamples(root);
  const bodyStyle = getStyle(document.body);
  const appStyles = [samples.app, samples.sidebar, samples.chat].filter(Boolean);
  const background = readVariable(samples.sources, THEME_VARIABLES.background) ||
    readComputed(appStyles.concat([document.body]), "backgroundColor");
  const mode = detectColorScheme(bodyStyle, background, root);
  const fallback = FALLBACKS[mode];
  const inputStyle = getStyle(samples.formControl);
  const bodyFont = bodyStyle?.fontFamily || "sans-serif";

  return {
    mode,
    name: detectThemeName(),
    background: readVariable(samples.sources, THEME_VARIABLES.background) || background || fallback.background,
    surface: readVariable(samples.sources, THEME_VARIABLES.surface) ||
      readComputed(appStyles, "backgroundColor") || fallback.surface,
    field: readVariable(samples.sources, THEME_VARIABLES.field) ||
      inputStyle?.backgroundColor || fallback.field,
    text: readVariable(samples.sources, THEME_VARIABLES.text) ||
      readComputed([samples.app, document.body, root].filter(Boolean), "color") || fallback.text,
    muted: readVariable(samples.sources, THEME_VARIABLES.muted) || fallback.muted,
    border: readVariable(samples.sources, THEME_VARIABLES.border) ||
      readComputed(appStyles, "borderTopColor") || fallback.border,
    accent: readVariable(samples.sources, THEME_VARIABLES.accent) || fallback.accent,
    font: readVariable(samples.sources, THEME_VARIABLES.font) || bodyFont,
    heading: readVariable(samples.sources, THEME_VARIABLES.heading) || bodyFont
  };
}

function applyTheme(root) {
  if (!root?.style) return;
  const theme = themeSnapshot(root);
  root.dataset.coverTheme = theme.name;
  root.dataset.coverColorScheme = theme.mode;
  root.style.setProperty("--cover-color-scheme", theme.mode);
  root.style.setProperty("--cover-bg", theme.background);
  root.style.setProperty("--cover-surface", theme.surface);
  root.style.setProperty("--cover-field", theme.field);
  root.style.setProperty("--cover-text", theme.text);
  root.style.setProperty("--cover-muted", theme.muted);
  root.style.setProperty("--cover-border", theme.border);
  root.style.setProperty("--cover-accent", theme.accent);
  root.style.setProperty("--cover-font", theme.font);
  root.style.setProperty("--cover-font-heading", theme.heading);
}

function scheduleRefresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  const refresh = () => {
    refreshQueued = false;
    for (const root of [...ACTIVE_DIALOGS]) {
      if (!root.isConnected) ACTIVE_DIALOGS.delete(root);
      else applyTheme(root);
    }
  };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(refresh);
  else setTimeout(refresh, 0);
}

export function initializeThemeAdapter() {
  if (observer) return;
  if (typeof MutationObserver === "function" && document.documentElement && document.body) {
    observer = new MutationObserver(scheduleRefresh);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    observer.observe(document.body, { attributes: true, attributeFilter: ["class", "style"] });
  }
  if (typeof Hooks?.on === "function") Hooks.on("clientSettingChanged", scheduleRefresh);
  console.log("impmal-cover-automation | theme adapter initialized", { theme: detectThemeName() });
}

export function applyThemeToDialog(dialog) {
  const root = dialog?.element ?? dialog;
  if (!(root instanceof HTMLElement)) return;
  ACTIVE_DIALOGS.add(root);
  applyTheme(root);
}

export function releaseThemeDialog(dialog) {
  const root = dialog?.element ?? dialog;
  if (root instanceof HTMLElement) ACTIVE_DIALOGS.delete(root);
}
