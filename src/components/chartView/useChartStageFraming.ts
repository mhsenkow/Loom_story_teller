// Stage aspect, device preset, and compact ideas rail layout (LOOM-141).
import { useMemo, useState } from "react";
import { useLoomStore, type AppSettings } from "@/lib/store";
import { useIsMobile, useMediaQuery, useShellMode } from "@/lib/useMediaQuery";

export function useChartStageFraming(appSettings: AppSettings) {
  const isMobile = useIsMobile();
  const shellMode = useShellMode();
  const shortPhone = useMediaQuery("(max-width: 767px) and (max-height: 740px)");
  const narrowWorkspace = useMediaQuery("(min-width: 768px) and (max-width: 1439px)");
  const compactIdeas = shellMode === "tablet" || narrowWorkspace || shortPhone;

  const [hostSize, setHostSize] = useState({ w: 800, h: 500 });
  const socialExportTarget = useLoomStore((s) => s.socialExportTarget);

  const devicePreset = appSettings.chartDevice ?? "auto";
  const hostIsNarrow = hostSize.w > 0 && hostSize.w < 768 && !socialExportTarget;
  const forceFillStage =
    !socialExportTarget &&
    devicePreset === "auto" &&
    (isMobile || hostIsNarrow || (shellMode === "tablet" && hostSize.w > 0 && hostSize.w < 900));

  const chartAspect = useMemo(() => {
    if (forceFillStage) return "free";
    return appSettings.chartAspect ?? "free";
  }, [appSettings.chartAspect, forceFillStage]);

  const chartDevice = socialExportTarget ? "desktop" : devicePreset;

  return {
    isMobile,
    shellMode,
    compactIdeas,
    hostSize,
    setHostSize,
    socialExportTarget,
    chartAspect,
    chartDevice,
  };
}