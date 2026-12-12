// =================================================================
// capacitorStatusBar — Android/iOS system bar tint from Loom theme
// =================================================================

import { isCapacitor } from "./tauri";

type StatusBarPlugin = {
  setBackgroundColor?: (opts: { color: string }) => Promise<void>;
  setStyle?: (opts: { style: "DARK" | "LIGHT" }) => Promise<void>;
};

/** Best-effort sync when @capacitor/status-bar is registered in the native shell. */
export function syncCapacitorStatusBar(backgroundColor: string, lightContent: boolean): void {
  if (typeof window === "undefined" || !isCapacitor()) return;
  const plugins = (
    window as Window & {
      Capacitor?: { Plugins?: { StatusBar?: StatusBarPlugin } };
    }
  ).Capacitor?.Plugins;
  const bar = plugins?.StatusBar;
  if (!bar?.setBackgroundColor || !bar.setStyle) return;
  void bar.setBackgroundColor({ color: backgroundColor }).catch(() => undefined);
  void bar.setStyle({ style: lightContent ? "DARK" : "LIGHT" }).catch(() => undefined);
}