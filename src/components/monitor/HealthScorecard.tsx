"use client";

// Compact compound health scorecard header for MonitorView.

import { isAlertSnoozed, type CheckRecord, type Monitor, type MonitorAlert } from "@/lib/monitoring/types";

export interface MonitorHealthSummary {
  total: number;
  enabled: number;
  paused: number;
  alwaysOn: number;
  ok: number;
  warning: number;
  firing: number;
  activeAlerts: number;
  snoozedAlerts: number;
  criticalAlerts: number;
  unackedAlerts: number;
  /** Compound 0–100 score reflecting live checks and unacknowledged alerts. */
  healthScore: number;
  status: "empty" | "healthy" | "degraded" | "critical";
}

export function computeHealthSummary(
  monitors: Monitor[],
  checks: Record<string, CheckRecord[]>,
  alerts: MonitorAlert[],
  now = Date.now(),
): MonitorHealthSummary {
  const total = monitors.length;
  let enabled = 0;
  let paused = 0;
  let alwaysOn = 0;
  let ok = 0;
  let warning = 0;
  let firing = 0;

  for (const m of monitors) {
    if (m.cloud) alwaysOn++;
    if (!m.enabled) {
      paused++;
      continue;
    }
    enabled++;
    const last = checks[m.id]?.at(-1);
    if (!last) continue;
    if (last.status === "firing") firing++;
    else if (last.status === "breach" || last.status === "error") warning++;
    else if (last.status === "ok" || last.status === "expected") ok++;
  }

  let activeAlerts = 0;
  let snoozedAlerts = 0;
  let criticalAlerts = 0;
  let unackedAlerts = 0;

  for (const a of alerts) {
    if (a.outcome) continue;
    if (isAlertSnoozed(a, now)) {
      snoozedAlerts++;
      continue;
    }
    activeAlerts++;
    if (a.severity === "critical") criticalAlerts++;
    if (!a.acknowledgedAt) unackedAlerts++;
  }

  if (total === 0) {
    return {
      total,
      enabled,
      paused,
      alwaysOn,
      ok,
      warning,
      firing,
      activeAlerts,
      snoozedAlerts,
      criticalAlerts,
      unackedAlerts,
      healthScore: 100,
      status: "empty",
    };
  }

  const penalty = firing * 25 + warning * 10 + criticalAlerts * 15 + unackedAlerts * 3;
  const healthScore = Math.max(0, Math.min(100, 100 - penalty));
  const status: MonitorHealthSummary["status"] =
    firing > 0 || criticalAlerts > 0
      ? "critical"
      : warning > 0 || activeAlerts > 0
        ? "degraded"
        : "healthy";

  return {
    total,
    enabled,
    paused,
    alwaysOn,
    ok,
    warning,
    firing,
    activeAlerts,
    snoozedAlerts,
    criticalAlerts,
    unackedAlerts,
    healthScore,
    status,
  };
}

const STATUS_BADGE: Record<MonitorHealthSummary["status"], { label: string; dot: string; tone: string }> = {
  empty: { label: "No checks yet", dot: "bg-loom-muted", tone: "text-loom-muted" },
  healthy: { label: "Healthy", dot: "bg-loom-success", tone: "text-loom-success" },
  degraded: { label: "Needs attention", dot: "bg-loom-warning", tone: "text-loom-warning-text" },
  critical: { label: "Action needed", dot: "bg-loom-error", tone: "text-loom-error" },
};

export function HealthScorecard({
  monitors,
  checks,
  alerts,
  now,
}: {
  monitors: Monitor[];
  checks: Record<string, CheckRecord[]>;
  alerts: MonitorAlert[];
  now?: number;
}) {
  const summary = computeHealthSummary(monitors, checks, alerts, now);
  if (summary.status === "empty") return null;
  const badge = STATUS_BADGE[summary.status];

  return (
    <section
      aria-label="Monitor health scorecard"
      className="loom-card rounded-md border border-loom-border bg-loom-surface/70 px-3 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-2"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${badge.dot}`} aria-hidden />
        <div>
          <p className="text-2xs uppercase tracking-wide text-loom-label">Health</p>
          <p className={`text-sm font-semibold leading-tight ${badge.tone}`}>
            {summary.healthScore}% · {badge.label}
          </p>
        </div>
      </div>

      <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs ml-auto">
        <div>
          <dt className="text-2xs text-loom-label">Monitors</dt>
          <dd className="font-mono text-loom-text">
            {summary.enabled} active
            {summary.paused > 0 ? ` · ${summary.paused} paused` : ""}
            {summary.alwaysOn > 0 ? ` · ${summary.alwaysOn} cloud` : ""}
          </dd>
        </div>
        <div>
          <dt className="text-2xs text-loom-label">Checks</dt>
          <dd className="font-mono text-loom-text">
            <span className="text-loom-success">{summary.ok} ok</span>
            {summary.warning > 0 && <span className="text-loom-warning-text"> · {summary.warning} warn</span>}
            {summary.firing > 0 && <span className="text-loom-error"> · {summary.firing} firing</span>}
          </dd>
        </div>
        <div>
          <dt className="text-2xs text-loom-label">Inbox</dt>
          <dd className="font-mono text-loom-text">
            {summary.activeAlerts} open
            {summary.snoozedAlerts > 0 ? ` · ${summary.snoozedAlerts} snoozed` : ""}
            {summary.criticalAlerts > 0 ? <span className="text-loom-error"> · {summary.criticalAlerts} crit</span> : null}
          </dd>
        </div>
      </dl>
    </section>
  );
}
