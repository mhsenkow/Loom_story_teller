// =================================================================
// Loom — Always-on monitor sync (app ↔ Worker cron)
// =================================================================
// Monitors marked `cloud` are uploaded with this device's webhook; the
// Worker cron (workers/monitorCron.ts) evaluates them every 5 minutes
// even when Loom is closed. The app pulls their history and alerts back
// while it's open. A random per-device secret is the only identity, and
// the Worker stores just its hash.
// =================================================================

import { apiUrl } from "../openDataCatalog";
import { useLoomStore } from "../store";
import type { Monitor, CheckRecord, MonitorAlert, CloudWebhook, CloudWebhookKind } from "./types";
import type { Moment } from "./moments";
import {
  WEBHOOK_KIND_LABEL,
  filterWebhooksForSeverity,
  formatDryRunWebhookResult,
  webhookKindFor,
  webhookProblem,
  type DryRunSkippedWebhook,
  type DryRunWebhookResult,
} from "./webhooks";

export {
  WEBHOOK_KIND_LABEL,
  filterWebhooksForSeverity,
  formatDryRunWebhookResult,
  webhookKindFor,
  webhookProblem,
  type CloudWebhook,
  type CloudWebhookKind,
  type DryRunSkippedWebhook,
  type DryRunWebhookResult,
};

/** One-off extras sent with an upload. */
export interface CloudUploadExtras {
  push?: { add?: PushSubscriptionJSON; remove?: string };
  /** Title enables the public page; null turns it off. */
  public?: { title: string } | null;
}

export interface CloudState {
  public: { id: string; title: string } | null;
  pushDevices: number;
}

interface PushSubscriptionJSON { endpoint: string; keys: { p256dh: string; auth: string } }

const DEVICE_KEY = "loom-monitor-device";
const WEBHOOK_KEY = "loom-monitor-webhook";

export interface CloudWebhookConfig { kind: CloudWebhookKind; url: string }

/** Cloud cron runs interval monitors at most this often. */
export const CLOUD_MIN_INTERVAL_MINUTES = 15;
export const CLOUD_MAX_MONITORS = 20;

function store(): Storage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function deviceToken(): string | null {
  const ls = store();
  if (!ls) return null;
  let t = ls.getItem(DEVICE_KEY);
  if (!t || !/^[A-Za-z0-9_-]{32,128}$/.test(t)) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    t = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    try { ls.setItem(DEVICE_KEY, t); } catch { return null; }
  }
  return t;
}

export function loadWebhook(): CloudWebhookConfig | null {
  try {
    const raw = store()?.getItem(WEBHOOK_KEY);
    const w = raw ? (JSON.parse(raw) as CloudWebhookConfig) : null;
    return w && typeof w.url === "string" && typeof w.kind === "string" ? w : null;
  } catch {
    return null;
  }
}

export function saveWebhook(w: CloudWebhookConfig | null) {
  try {
    if (w) store()?.setItem(WEBHOOK_KEY, JSON.stringify(w));
    else store()?.removeItem(WEBHOOK_KEY);
  } catch { /* storage unavailable */ }
}

export interface RetryBackoffOptions {
  /** Total attempts including the first try (default 3). */
  maxAttempts?: number;
  /** Initial delay in ms before retry #1 (default 300). */
  baseDelayMs?: number;
  /** Maximum delay cap in ms (default 5000). */
  maxDelayMs?: number;
  /** Fractional jitter added on top of the exponential delay, 0–1 (default 0.2). */
  jitter?: number;
  /** Decide whether an error should trigger another attempt. */
  shouldRetry?: (err: unknown, attempt: number) => boolean;
  /** Injectable sleep for deterministic tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable RNG in [0, 1) for deterministic jitter tests. */
  random?: () => number;
}

export class CloudHttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "CloudHttpError";
    this.status = status;
  }
}

/** Compute exponential backoff delay in ms for 0-indexed retry attempt. */
export function backoffDelayMs(
  attempt: number,
  baseDelayMs = 300,
  maxDelayMs = 5000,
  jitter = 0.2,
  random: () => number = Math.random,
): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const raw = Math.min(maxDelayMs, baseDelayMs * 2 ** safeAttempt);
  const spread = Math.max(0, Math.min(1, jitter));
  if (spread === 0) return raw;
  return Math.min(maxDelayMs, Math.round(raw * (1 + spread * random())));
}

function defaultShouldRetry(err: unknown): boolean {
  if (err instanceof CloudHttpError) {
    return err.status === 429 || err.status >= 500;
  }
  return err instanceof TypeError || (err instanceof Error && /network|fetch|timeout/i.test(err.message));
}

/** Run an async operation with exponential backoff retries on transient failures. */
export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  opts: RetryBackoffOptions = {},
): Promise<T> {
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 3);
  const baseDelayMs = opts.baseDelayMs ?? 300;
  const maxDelayMs = opts.maxDelayMs ?? 5000;
  const jitter = opts.jitter ?? 0.2;
  const shouldRetry = opts.shouldRetry ?? defaultShouldRetry;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = opts.random ?? Math.random;

  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= maxAttempts - 1 || !shouldRetry(err, attempt)) {
        throw err;
      }
      await sleep(backoffDelayMs(attempt, baseDelayMs, maxDelayMs, jitter, random));
    }
  }
  throw lastErr;
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const token = deviceToken();
  if (!token) throw new Error("Storage is unavailable, so always-on monitors can't be linked to this device");
  return retryWithBackoff(async () => {
    const res = await fetch(apiUrl(path), {
      ...init,
      headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    });
    if (!res.ok) {
      const msg = await res.json().then((j: { error?: string }) => j.error).catch(() => null);
      throw new CloudHttpError(res.status, msg || `Always-on service returned ${res.status}`);
    }
    return res;
  });
}

/** Upload all always-on monitors (an empty list removes this device from the cron). */
export async function pushCloudMonitors(monitors: Monitor[], acks: string[], extras: CloudUploadExtras = {}): Promise<CloudState & { monitors: number }> {
  const list = monitors.filter((m) => m.cloud).slice(0, CLOUD_MAX_MONITORS).map(({ nextRunAt: _n, rationale: _r, ...m }) => m);
  const webhook = loadWebhook();
  const st = useLoomStore.getState();
  // Local history goes up with each always-on monitor; the server only uses it for ones it hasn't seen.
  const seedChecks = Object.fromEntries(list.map((m) => [m.id, (st.monitorChecks[m.id] ?? []).slice(-100)]));
  const res = await call("/api/monitors", {
    method: "POST",
    body: JSON.stringify({ monitors: list, webhook, acks, seedChecks, dropMoments: st.monitorDismissedMoments.slice(0, 300), ...extras }),
  });
  const j = (await res.json()) as { monitors?: number; public?: CloudState["public"]; pushDevices?: number };
  const state = { public: j.public ?? null, pushDevices: j.pushDevices ?? 0 };
  cloudState = state;
  return { ...state, monitors: j.monitors ?? 0 };
}

let cloudState: CloudState = { public: null, pushDevices: 0 };
export function lastCloudState(): CloudState {
  return cloudState;
}

export async function pullCloudResults(): Promise<{ checks: Record<string, CheckRecord[]>; alerts: MonitorAlert[]; moments?: Moment[]; updatedAt: number | null; public?: CloudState["public"]; pushDevices?: number }> {
  const res = await call("/api/monitors");
  return res.json();
}

export async function testCloudWebhook(w: CloudWebhookConfig): Promise<boolean> {
  const res = await call("/api/monitors/test-webhook", { method: "POST", body: JSON.stringify({ webhook: w }) });
  const j = (await res.json()) as { ok?: boolean };
  return !!j.ok;
}

/** Signature of what the Worker needs to know — push only when it changes. */
export function cloudSignature(monitors: Monitor[], acks: string[]): string {
  const list = monitors.filter((m) => m.cloud).map(({ nextRunAt: _n, ...m }) => m);
  return JSON.stringify([list, loadWebhook(), [...acks].sort(), useLoomStore.getState().monitorDismissedMoments.slice(0, 50)]);
}

let lastPushed: string | null = null;

/** Push always-on monitors when they (or reviews of their alerts) change. */
export async function syncCloudNow(force = false): Promise<void> {
  const s = useLoomStore.getState();
  const cloudIds = new Set(s.monitors.filter((m) => m.cloud).map((m) => m.id));
  const acks = s.monitorAlerts.filter((a) => cloudIds.has(a.monitorId) && a.acknowledgedAt).map((a) => a.id);
  const sig = cloudSignature(s.monitors, acks);
  // Nothing always-on and nothing ever pushed from this session: stay offline.
  if (!force && (sig === lastPushed || (!cloudIds.size && lastPushed == null))) return;
  const state = await pushCloudMonitors(s.monitors, acks);
  lastPushed = sig;
  void healPushSubscription(state.pushDevices);
}

/** The browser is subscribed but the server forgot it (bundle reset): register it again. */
async function healPushSubscription(serverDevices: number): Promise<void> {
  if (serverDevices > 0) return;
  const sub = await currentPushSubscription();
  const j = sub?.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | undefined;
  if (!j?.endpoint || !j.keys?.p256dh || !j.keys.auth) return;
  await pushCloudMonitors(useLoomStore.getState().monitors, [], { push: { add: { endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } } } }).catch(() => undefined);
}

/** Upload with extras now (push subscription, public page); needs at least one always-on monitor. */
export async function syncCloudWith(extras: CloudUploadExtras): Promise<CloudState & { monitors: number }> {
  const s = useLoomStore.getState();
  const cloudIds = new Set(s.monitors.filter((m) => m.cloud).map((m) => m.id));
  const acks = s.monitorAlerts.filter((a) => cloudIds.has(a.monitorId) && a.acknowledgedAt).map((a) => a.id);
  const out = await pushCloudMonitors(s.monitors, acks, extras);
  lastPushed = cloudSignature(s.monitors, acks);
  return out;
}

// ---- Web Push (browser notifications even when Loom is closed) ----

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Push is possible here: a real browser with a service worker, and the server has keys. */
export async function webPushAvailable(): Promise<boolean> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator) || typeof PushManager === "undefined") return false;
  try {
    const res = await fetch(apiUrl("/api/monitors/push-key"));
    return res.ok;
  } catch {
    return false;
  }
}

export async function currentPushSubscription(): Promise<PushSubscription | null> {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    return (await reg?.pushManager.getSubscription()) ?? null;
  } catch {
    return null;
  }
}

/** Subscribe this browser and register it with the always-on service. */
export async function enableWebPush(): Promise<void> {
  const key = (await (await fetch(apiUrl("/api/monitors/push-key"))).json()) as { publicKey?: string };
  if (!key.publicKey) throw new Error("Browser push isn't set up on the server yet");
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked for this site");
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(key.publicKey) }));
  const j = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  if (!j.endpoint || !j.keys?.p256dh || !j.keys.auth) throw new Error("This browser didn't return a push subscription");
  await syncCloudWith({ push: { add: { endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } } } });
}

export async function disableWebPush(): Promise<void> {
  const sub = await currentPushSubscription();
  if (!sub) return;
  await syncCloudWith({ push: { remove: sub.endpoint } }).catch(() => undefined);
  await sub.unsubscribe();
}

// ---- ntfy: phone push with nothing to sign up for ----

/** A long random topic: anyone who knows it can read it, so it must be unguessable. */
export function newNtfyTopicUrl(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const id = Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 20);
  return `https://ntfy.sh/loom-${id}`;
}

/** This device has (or had) always-on monitors: the next sync must reach the Worker. */
export function markCloudPushed() {
  lastPushed = "";
}
