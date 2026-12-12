// =================================================================
// ThemeApplicator — Applies look system to the document
// =================================================================
// Sets data-theme / data-ui / data-font / data-faces / data-a11y on
// <html>, font scale, reduced-motion, and syncs ibm.tools.shared.
// =================================================================

"use client";

import { useLayoutEffect } from "react";
import { useLoomStore } from "@/lib/store";
import { useShallow } from "zustand/react/shallow";
import {
  normalizeFaces,
  normalizeFont,
  normalizeTheme,
  normalizeUi,
  writeIbmToolsShared,
} from "@/lib/lookSystem";
import { resolveEffectiveTheme } from "@/lib/resolveEffectiveTheme";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { ensureLookFontLoaded } from "@/lib/fontCatalog";
import { syncCapacitorStatusBar } from "@/lib/capacitorStatusBar";
import { applyThemeChromeColor, themeChromeColor } from "@/lib/themeChromeColor";

/** Themes that use a light `color-scheme` and light status-bar chrome. */
const LIGHT_CHROME_THEMES = new Set(["light", "paper", "glass", "brutal", "nes"]);

export function ThemeApplicator() {
  const {
    appSettings,
    setAppSettings
  } = useLoomStore(
    useShallow((s) => ({
      appSettings: s.appSettings,
      setAppSettings: s.setAppSettings,
    })),
  );
  const { theme, uiChrome, font, faces, fontScale, reducedMotion, colorblindCharts } = appSettings;
  const prefersDark = useMediaQuery("(prefers-color-scheme: dark)");

  // Honor OS preference once when the user hasn't chosen yet (saved false is intentional).
  useLayoutEffect(() => {
    const applyOsReducedMotion = () => {
      try {
        const raw = localStorage.getItem("loom-app-settings");
        if (raw) {
          const parsed = JSON.parse(raw) as { reducedMotion?: boolean };
          if (typeof parsed.reducedMotion === "boolean") return;
        }
      } catch {
        /* ignore */
      }
      if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setAppSettings((prev) => (prev.reducedMotion ? prev : { ...prev, reducedMotion: true }));
      }
    };
    applyOsReducedMotion();
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    mq.addEventListener("change", applyOsReducedMotion);
    return () => mq.removeEventListener("change", applyOsReducedMotion);
  }, [setAppSettings]);

  // useLayoutEffect so data-theme lands before paint — shell + chart stay in sync
  useLayoutEffect(() => {
    const root = document.documentElement;
    const t =
      theme === "system"
        ? resolveEffectiveTheme("system", prefersDark)
        : normalizeTheme(theme);
    const ui = normalizeUi(uiChrome);
    const f = normalizeFont(font);
    const face = normalizeFaces(faces);

    root.setAttribute("data-theme", t);
    root.setAttribute("data-ui", ui);
    root.setAttribute("data-font", f);
    root.setAttribute("data-faces", face);
    if (colorblindCharts) root.setAttribute("data-a11y", "colorblind");
    else root.removeAttribute("data-a11y");

    // Legacy classes for selectors not yet on data-* attributes
    root.classList.remove(
      "dark",
      "light",
      "high-contrast",
      "colorblind",
      "theme-high-contrast",
      "theme-colorblind",
    );
    if (t === "dark" || t === "contrast" || t === "frost" || t === "loom" || t === "tank") {
      root.classList.add("dark");
    } else {
      root.classList.add("light");
    }
    if (t === "contrast") root.classList.add("high-contrast");
    if (colorblindCharts) root.classList.add("colorblind");

    root.style.setProperty("--app-font-scale", String(fontScale));
    root.style.colorScheme = LIGHT_CHROME_THEMES.has(t) ? "light" : "dark";

    if (reducedMotion) root.classList.add("reduced-motion");
    else root.classList.remove("reduced-motion");

    writeIbmToolsShared({ theme: t, ui, font: f, faces: face });
    ensureLookFontLoaded(f, face);
    const chrome = themeChromeColor(t, prefersDark);
    applyThemeChromeColor(chrome);
    syncCapacitorStatusBar(chrome, !LIGHT_CHROME_THEMES.has(t));
  }, [theme, uiChrome, font, faces, fontScale, reducedMotion, colorblindCharts, prefersDark]);

  return null;
}
