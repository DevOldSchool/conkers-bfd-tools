import { launchOptions } from "../state/viewerState.ts";

type Theme = "dark" | "light";
const themeKey = "studio-theme";

const readTheme = (value: string | null): Theme | null =>
  value === "dark" || value === "light" ? value : null;

function showTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

/** Shows the theme chosen last time. A launch link can override it. */
export function restoreTheme() {
  showTheme(
    readTheme(launchOptions.get("theme")) ??
      readTheme(localStorage.getItem(themeKey)) ??
      "dark",
  );
}

export function switchTheme() {
  const theme =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  showTheme(theme);
  localStorage.setItem(themeKey, theme);
}

/** Keeps this window in step when the theme changes in another one. */
export function followTheme(onChange: () => void) {
  window.addEventListener("storage", (event) => {
    if (event.key !== themeKey) return;
    showTheme(readTheme(event.newValue) ?? "dark");
    onChange();
  });
}
