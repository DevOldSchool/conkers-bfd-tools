// The keys as the current platform writes them.
export const isMac = navigator.platform.startsWith("Mac");
export const primaryKey = isMac ? "⌘ " : "Ctrl+";
export const shiftKey = isMac ? "⇧ " : "Shift+";
export const altKey = isMac ? "⌥ " : "Alt+";
