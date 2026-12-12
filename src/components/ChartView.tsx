// ChartView — thin composer (LOOM-141)
"use client";
import type { ReactNode } from "react";
import { StartHere } from "@/components/StartHere";
import { useChartViewCore } from "@/components/chartView/useChartViewCore";

export type { ChartRenderOpts } from "@/lib/chartRenderTypes";

export function ChartView(): ReactNode {
  const body = useChartViewCore();
  if (body === null) return <StartHere />;
  return body;
}
