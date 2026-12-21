// =================================================================
// Loom — Multi-channel webhook routing & dry-run formatting (pure TS)
// =================================================================

import {
  SEVERITY_RANK,
  type CloudWebhook,
  type CloudWebhookKind,
  type MetricSpec,
  type Monitor,
  type MonitorSeverity,
} from "./types";

/** Display names for each channel kind (never show the raw id). */
export const WEBHOOK_KIND_LABEL: Record<CloudWebhookKind, string> = {
  ntfy: "ntfy (phone)",
  slack: "Slack",
  discord: "Discord",
  json: "Webhook",
};

/** Guess the channel from a pasted URL. */
export function webhookKindFor(url: string): CloudWebhookKind {
  try {
    const h = new URL(url).hostname;
    if (h === "hooks.slack.com") return "slack";
    if (h === "discord.com" || h === "discordapp.com") return "discord";
    if (h === "ntfy.sh" || h.startsWith("ntfy.")) return "ntfy";
  } catch {
    /* fallthrough */
  }
  return "json";
}

/** Same rules as the Worker's `validateWebhook`: https, and Slack / Discord on their own hosts. */
export function webhookProblem(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "That isn't a URL";
  }
  if (u.protocol !== "https:") return "Use an https:// URL";
  const kind = webhookKindFor(url);
  if (/hooks\.slack|slack\.com/.test(u.hostname) && kind !== "slack") return "Slack webhooks live on hooks.slack.com";
  if (/discord/.test(u.hostname) && kind !== "discord") return "Discord webhooks live on discord.com";
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(u.hostname)) return "Private network addresses can't receive alerts";
  return null;
}

/**
 * Filter webhooks to enabled channels whose `minSeverity` (default `"info"`)
 * is met or exceeded by the alert's severity.
 */
export function filterWebhooksForSeverity(
  webhooks: CloudWebhook[],
  severity: MonitorSeverity,
): CloudWebhook[] {
  const rank = SEVERITY_RANK[severity];
  return webhooks.filter((hook) => {
    if (hook.enabled === false) return false;
    const min = hook.minSeverity ?? "info";
    return rank >= SEVERITY_RANK[min];
  });
}

export interface DryRunSkippedWebhook {
  webhook: CloudWebhook;
  reason: string;
}

export interface DryRunWebhookResult {
  matched: CloudWebhook[];
  skipped: DryRunSkippedWebhook[];
  payload: Record<string, unknown>;
  summary: string;
}

/**
 * Build a deterministic dry-run preview showing which webhook channels would
 * receive an alert for the given monitor and what payload would be sent.
 */
export function formatDryRunWebhookResult(
  monitor: Pick<Monitor, "name" | "severity" | "decision"> & {
    metric?: Partial<MetricSpec>;
    webhooks?: CloudWebhook[];
  },
  webhooks: CloudWebhook[] = monitor.webhooks ?? [],
  opts: { reason?: string; value?: number | null; at?: number } = {},
): DryRunWebhookResult {
  const severity = monitor.severity;
  const reason = opts.reason ?? `Dry-run test alert for "${monitor.name || "Untitled monitor"}"`;
  const at = opts.at ?? Date.now();
  const severityEligible = new Set(filterWebhooksForSeverity(webhooks, severity));
  const matched: CloudWebhook[] = [];
  const skipped: DryRunSkippedWebhook[] = [];

  for (const hook of webhooks) {
    if (hook.enabled === false) {
      skipped.push({ webhook: hook, reason: "Disabled" });
      continue;
    }
    if (!severityEligible.has(hook)) {
      skipped.push({
        webhook: hook,
        reason: `Below minimum severity (${hook.minSeverity ?? "info"})`,
      });
      continue;
    }
    const problem = webhookProblem(hook.url);
    if (problem) {
      skipped.push({ webhook: hook, reason: problem });
      continue;
    }
    matched.push(hook);
  }

  const payload: Record<string, unknown> = {
    dryRun: true,
    monitor: monitor.name || "Untitled monitor",
    severity,
    decision: monitor.decision || "Review alert",
    reason,
    value: opts.value ?? null,
    sourceKind: monitor.metric?.sourceKind ?? "feed",
    source:
      monitor.metric?.sourceKind === "file"
        ? monitor.metric.filePath ?? ""
        : monitor.metric?.sourceKind === "url"
          ? monitor.metric.url ?? ""
          : monitor.metric?.sourceKind === "sql"
            ? monitor.metric.sql ?? ""
            : monitor.metric?.source ?? "",
    at: new Date(at).toISOString(),
  };

  let summary: string;
  if (webhooks.length === 0) {
    summary = "Dry-run: no webhook channels configured.";
  } else if (matched.length === 0) {
    summary = `Dry-run: 0 of ${webhooks.length} channel${webhooks.length === 1 ? "" : "s"} would fire for ${severity}.`;
  } else {
    const names = matched
      .map((h) => h.label?.trim() || WEBHOOK_KIND_LABEL[h.kind])
      .join(", ");
    summary = `Dry-run: ${matched.length} of ${webhooks.length} channel${webhooks.length === 1 ? "" : "s"} would fire for ${severity} (${names}).`;
  }

  return { matched, skipped, payload, summary };
}
