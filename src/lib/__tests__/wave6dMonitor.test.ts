import { describe, expect, it, vi } from "vitest";
import { buildMetricQueryResult } from "../metrics";
import {
  CloudHttpError,
  backoffDelayMs,
  filterWebhooksForSeverity,
  formatDryRunWebhookResult,
  retryWithBackoff,
} from "../monitoring/cloudSync";
import { isAlertSnoozed, SNOOZE_PRESETS, type CloudWebhook, type CheckRecord, type Monitor, type MonitorAlert } from "../monitoring/types";
import { computeHealthSummary } from "../../components/monitor/HealthScorecard";
import { useLoomStore } from "../store";

function makeMonitor(patch: Partial<Monitor> = {}): Monitor {
  return {
    id: "m1",
    name: "Test monitor",
    decision: "Notify on-call",
    metric: { source: "usgs", agg: "max", column: "magnitude", timeColumn: "ts" },
    rule: { kind: "threshold", above: 5 },
    confirmChecks: 1,
    severity: "warning",
    schedule: { kind: "interval", minutes: 15 },
    notify: { inApp: true, system: false, cooldownMinutes: 60 },
    expected: [],
    enabled: true,
    createdAt: 0,
    ...patch,
  };
}

function makeAlert(patch: Partial<MonitorAlert> = {}): MonitorAlert {
  return {
    id: "a1",
    monitorId: "m1",
    openedAt: 1_000,
    lastAt: 2_000,
    peakValue: 6.2,
    reason: "6.2 is above 5",
    severity: "warning",
    ...patch,
  };
}

describe("3.05 buildMetricQueryResult", () => {
  const baseDef = {
    name: "Disasters per million",
    inputs: [
      {
        alias: "a",
        column: null,
        agg: "count" as const,
        columns: ["state"],
        rows: [["CA"], ["CA"], ["NY"], ["TX"]],
        grainColumns: { state: "state" as const },
      },
      {
        alias: "b",
        column: "population",
        agg: "sum" as const,
        columns: ["state_abbr", "population"],
        rows: [
          ["CA", 40_000_000],
          ["NY", 20_000_000],
        ],
        grainColumns: { state: "state_abbr" as const },
      },
    ],
    grain: ["state" as const],
    expression: "a / b * 1000000",
  };

  it("outputs grain, input aggregates, evaluated formula, and SQL in formula mode", () => {
    const out = buildMetricQueryResult(baseDef, "formula", {
      a: "fema",
      b: "usafacts_states",
    });
    expect(out.result.columns).toEqual(["state", "a_value", "b_value", "metric"]);
    expect(out.result.total_rows).toBe(2);
    expect(out.metricResult.diagnostics.matched).toBe(2);
    expect(out.metricResult.diagnostics.unmatched).toBe(1); // TX only in a
    const caRow = out.result.rows.find((r) => r[0] === "06");
    expect(caRow).toBeDefined();
    expect(caRow![1]).toBe(2);
    expect(caRow![2]).toBe(40_000_000);
    expect(caRow![3]).toBeCloseTo(0.05);
    expect(out.sql).toContain('"fema_disasters"');
    expect(out.sql).toContain('"usafacts_states"');
  });

  it("outputs diff and ratio in compare mode and handles zero denominators", () => {
    const out = buildMetricQueryResult(
      {
        ...baseDef,
        inputs: [
          {
            alias: "a",
            column: "val",
            agg: "sum",
            columns: ["state", "val"],
            rows: [["CA", 10], ["NY", 5]],
            grainColumns: { state: "state" },
          },
          {
            alias: "b",
            column: "val",
            agg: "sum",
            columns: ["state", "val"],
            rows: [["CA", 4], ["NY", 0]],
            grainColumns: { state: "state" },
          },
        ],
      },
      "compare",
    );
    expect(out.result.columns).toEqual(["state", "a_value", "b_value", "diff", "ratio"]);
    const caRow = out.result.rows.find((r) => r[0] === "06");
    expect(caRow?.slice(1)).toEqual([10, 4, 6, 2.5]);
    const nyRow = out.result.rows.find((r) => r[0] === "36");
    expect(nyRow?.slice(1)).toEqual([5, 0, 5, null]);
  });
});

describe("3.18 monitor sources & multi-channel webhooks", () => {
  const hooks: CloudWebhook[] = [
    { id: "w1", kind: "ntfy", url: "https://ntfy.sh/loom-abc", label: "Phone", minSeverity: "info", enabled: true },
    { id: "w2", kind: "slack", url: "https://hooks.slack.com/services/T/B/X", label: "Ops Slack", minSeverity: "warning", enabled: true },
    { id: "w3", kind: "discord", url: "https://discord.com/api/webhooks/1/2", label: "Pager", minSeverity: "critical", enabled: true },
    { id: "w4", kind: "json", url: "https://example.com/hook", label: "Disabled hook", minSeverity: "info", enabled: false },
    { id: "w5", kind: "json", url: "http://example.com/insecure", label: "Insecure", minSeverity: "info", enabled: true },
  ];

  it("filters enabled webhooks by minimum severity rank", () => {
    expect(filterWebhooksForSeverity(hooks, "info").map((h) => h.id)).toEqual(["w1", "w5"]);
    expect(filterWebhooksForSeverity(hooks, "warning").map((h) => h.id)).toEqual(["w1", "w2", "w5"]);
    expect(filterWebhooksForSeverity(hooks, "critical").map((h) => h.id)).toEqual(["w1", "w2", "w3", "w5"]);
  });

  it("formats dry-run results with matched/skipped reasons and non-feed source fields", () => {
    const mon = makeMonitor({
      name: "SQL latency",
      severity: "warning",
      metric: {
        source: "usgs",
        sourceKind: "sql",
        sql: "SELECT max(ms) AS val FROM reqs",
        agg: "latest",
        column: "val",
      },
      webhooks: hooks,
    });
    const res = formatDryRunWebhookResult(mon, hooks, { value: 420, at: Date.parse("2026-12-21T12:00:00Z") });
    expect(res.matched.map((h) => h.id)).toEqual(["w1", "w2"]);
    expect(res.skipped).toHaveLength(3);
    expect(res.skipped.find((s) => s.webhook.id === "w3")?.reason).toMatch(/critical/i);
    expect(res.skipped.find((s) => s.webhook.id === "w4")?.reason).toMatch(/disabled/i);
    expect(res.skipped.find((s) => s.webhook.id === "w5")?.reason).toMatch(/https/i);
    expect(res.payload).toMatchObject({
      dryRun: true,
      monitor: "SQL latency",
      severity: "warning",
      sourceKind: "sql",
      source: "SELECT max(ms) AS val FROM reqs",
      value: 420,
    });
    expect(res.summary).toContain("2 of 5 channels");
  });

  it("handles empty webhook list gracefully", () => {
    const res = formatDryRunWebhookResult(makeMonitor(), []);
    expect(res.matched).toEqual([]);
    expect(res.skipped).toEqual([]);
    expect(res.summary).toMatch(/no webhook channels/i);
  });
});

describe("3.19 triage actions, snooze, scorecard & retry backoff", () => {
  it("recognizes active vs expired snooze timestamps", () => {
    const now = 10_000;
    expect(SNOOZE_PRESETS.map((p) => p.label)).toEqual(["1h", "6h", "24h"]);
    expect(isAlertSnoozed(makeAlert({ snoozedUntil: undefined }), now)).toBe(false);
    expect(isAlertSnoozed(makeAlert({ snoozedUntil: now - 1 }), now)).toBe(false);
    expect(isAlertSnoozed(makeAlert({ snoozedUntil: now + 3_600_000 }), now)).toBe(true);
  });

  it("supports bulk acknowledge, snooze, unsnooze, dismiss, and undo in monitorSlice", () => {
    const st = useLoomStore.getState();
    st.hydrateMonitors({
      monitors: [makeMonitor()],
      checks: {},
      alerts: [
        makeAlert({ id: "a1", openedAt: 100 }),
        makeAlert({ id: "a2", openedAt: 200, severity: "critical" }),
        makeAlert({ id: "a3", openedAt: 300, severity: "info" }),
      ],
    });

    st.acknowledgeAlerts(["a1"], 5_000);
    expect(useLoomStore.getState().monitorAlerts.find((a) => a.id === "a1")?.acknowledgedAt).toBe(5_000);

    st.snoozeAlerts(["a2"], SNOOZE_PRESETS[0].ms, 5_000);
    expect(useLoomStore.getState().monitorAlerts.find((a) => a.id === "a2")?.snoozedUntil).toBe(5_000 + 3_600_000);

    st.unsnoozeAlerts(["a2"]);
    expect(useLoomStore.getState().monitorAlerts.find((a) => a.id === "a2")?.snoozedUntil).toBeUndefined();

    st.dismissAlerts(["a1", "a3"], 6_000);
    expect(useLoomStore.getState().monitorAlerts.map((a) => a.id)).toEqual(["a2"]);
    expect(useLoomStore.getState().monitorDismissUndo?.alerts).toHaveLength(2);

    st.undoDismissAlerts();
    expect(useLoomStore.getState().monitorAlerts.map((a) => a.id)).toEqual(["a3", "a2", "a1"]);
    expect(useLoomStore.getState().monitorDismissUndo).toBeNull();

    st.dismissAlerts(["a3"], 7_000);
    st.clearDismissUndo();
    expect(useLoomStore.getState().monitorDismissUndo).toBeNull();
  });

  it("computes compound health summary across monitors, checks, and snoozed alerts", () => {
    const now = 10_000;
    const monitors = [
      makeMonitor({ id: "m1", enabled: true }),
      makeMonitor({ id: "m2", enabled: true, cloud: true }),
      makeMonitor({ id: "m3", enabled: false }),
    ];
    const checks: Record<string, CheckRecord[]> = {
      m1: [{ monitorId: "m1", at: now - 100, value: 1, status: "ok", reason: "ok" }],
      m2: [{ monitorId: "m2", at: now - 100, value: 9, status: "firing", reason: "high" }],
    };
    const alerts = [
      makeAlert({ id: "a1", monitorId: "m2", severity: "critical" }),
      makeAlert({ id: "a2", monitorId: "m1", severity: "warning", snoozedUntil: now + 60_000 }),
    ];
    const summary = computeHealthSummary(monitors, checks, alerts, now);
    expect(summary).toMatchObject({
      total: 3,
      enabled: 2,
      paused: 1,
      alwaysOn: 1,
      ok: 1,
      firing: 1,
      activeAlerts: 1,
      snoozedAlerts: 1,
      criticalAlerts: 1,
      unackedAlerts: 1,
      status: "critical",
    });
    expect(summary.healthScore).toBe(57); // 100 - 25 - 15 - 3
  });

  it("computes capped exponential backoff delays and retries transient failures only", async () => {
    expect(backoffDelayMs(0, 100, 500, 0)).toBe(100);
    expect(backoffDelayMs(1, 100, 500, 0)).toBe(200);
    expect(backoffDelayMs(3, 100, 500, 0)).toBe(500);
    expect(backoffDelayMs(0, 100, 500, 0.2, () => 0.5)).toBe(110);

    const delays: number[] = [];
    const sleep = vi.fn(async (ms: number) => { delays.push(ms); });
    let calls = 0;
    const result = await retryWithBackoff(
      async () => {
        calls++;
        if (calls < 3) throw new CloudHttpError(503, "boom");
        return "ok";
      },
      { maxAttempts: 3, baseDelayMs: 50, maxDelayMs: 500, jitter: 0, sleep },
    );
    expect(result).toBe("ok");
    expect(calls).toBe(3);
    expect(delays).toEqual([50, 100]);

    const nonRetryableCalls = vi.fn(async () => {
      throw new CloudHttpError(400, "bad request");
    });
    await expect(
      retryWithBackoff(nonRetryableCalls, { maxAttempts: 3, sleep }),
    ).rejects.toThrow("bad request");
    expect(nonRetryableCalls).toHaveBeenCalledTimes(1);
  });
});
