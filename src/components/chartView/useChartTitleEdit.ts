// Inline chart title edit state and keyboard handlers (LOOM-141).
import { useCallback, useState, type KeyboardEvent } from "react";
import type { ChartRecommendation } from "@/lib/recommendations";

export function useChartTitleEdit(
  activeChart: ChartRecommendation | null,
  displayTitle: string,
  setChartTitleOverride: (id: string, title: string | null) => void,
) {
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleEditValue, setTitleEditValue] = useState("");

  const handleTitleStartEdit = useCallback(() => {
    if (!activeChart) return;
    setTitleEditValue(displayTitle);
    setTitleEditing(true);
  }, [activeChart, displayTitle]);

  const handleTitleSave = useCallback(() => {
    if (!activeChart) return;
    const v = titleEditValue.trim();
    setChartTitleOverride(activeChart.id, v || null);
    setTitleEditing(false);
  }, [activeChart, titleEditValue, setChartTitleOverride]);

  const handleTitleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleTitleSave();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setTitleEditValue(displayTitle);
        setTitleEditing(false);
      }
    },
    [handleTitleSave, displayTitle],
  );

  return {
    titleEditing,
    setTitleEditing,
    titleEditValue,
    setTitleEditValue,
    handleTitleStartEdit,
    handleTitleSave,
    handleTitleKeyDown,
  };
}