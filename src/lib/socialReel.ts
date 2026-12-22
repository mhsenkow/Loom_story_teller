// Short chart reels via MediaRecorder (Canvas only). Split from socialExport so
// the recorder only loads when someone exports a reel.

/**
 * Recorder formats, best first. MP4 (H.264 baseline) plays inline in iMessage,
 * Instagram, LinkedIn and X; WebM is the fallback for browsers that can't
 * record MP4 (Firefox, older Chrome).
 */
export const REEL_MIME_CANDIDATES = [
  "video/mp4;codecs=avc1.42E01E",
  "video/mp4",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
] as const;

/** First supported recorder format (an explicit preference is tried first). */
export function pickReelMime(
  isSupported: (mime: string) => boolean,
  preferred?: string,
): string | null {
  for (const m of [preferred, ...REEL_MIME_CANDIDATES]) {
    if (!m) continue;
    try {
      if (isSupported(m)) return m;
    } catch {
      /* some engines throw on unknown codecs strings */
    }
  }
  return null;
}

/** File extension for a recorder mime type. */
export function reelExtension(mime: string): "mp4" | "webm" {
  return /mp4/i.test(mime) ? "mp4" : "webm";
}

export type RecordedReel = { blob: Blob; mimeType: string; extension: "mp4" | "webm" };

function recorderSupport(): ((m: string) => boolean) | null {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return null;
  return (m) => MediaRecorder.isTypeSupported(m);
}

/** Default time the finished chart stays on screen before a reel ends. */
export const REEL_HOLD_LAST_FRAME_MS = 2500;

/**
 * Record a short vertical (or preset-sized) clip from a canvas stream.
 * Caller must keep painting frames while recording.
 */
export async function recordCanvasVideo(
  canvas: HTMLCanvasElement,
  opts: {
    durationMs?: number;
    fps?: number;
    mimeType?: string;
    holdLastFrameMs?: number;
  } = {},
): Promise<Blob | null> {
  return (await recordCanvasVideoDetailed(canvas, opts))?.blob ?? null;
}

/** recordCanvasVideo plus the chosen format (mp4 first, WebM fallback). */
export async function recordCanvasVideoDetailed(
  canvas: HTMLCanvasElement,
  opts: {
    durationMs?: number;
    fps?: number;
    mimeType?: string;
    holdLastFrameMs?: number;
  } = {},
): Promise<RecordedReel | null> {
  const fps = opts.fps ?? 30;
  // The caller animates; keep recording at least long enough to hold the end frame.
  const durationMs = Math.max(opts.durationMs ?? 6000, opts.holdLastFrameMs ?? REEL_HOLD_LAST_FRAME_MS);
  const support = recorderSupport();
  const mimeType = support ? pickReelMime(support, opts.mimeType) : null;
  if (!mimeType || typeof canvas.captureStream !== "function") return null;

  const stream = canvas.captureStream(fps);
  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });

  return new Promise((resolve) => {
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onerror = () => resolve(null);
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      if (chunks.length === 0) {
        resolve(null);
        return;
      }
      resolve({ blob: new Blob(chunks, { type: mimeType }), mimeType, extension: reelExtension(mimeType) });
    };
    recorder.start(200);
    setTimeout(() => {
      if (recorder.state !== "inactive") recorder.stop();
    }, durationMs);
  });
}

/**
 * Composite multiple stage layers (WebGPU, Canvas 2D, axes overlay) onto an
 * offscreen canvas and record a short animated reel with an ease-out reveal.
 */
export async function recordCompositeReel(
  canvases: HTMLCanvasElement[],
  opts: {
    durationMs?: number;
    fps?: number;
    bgColor?: string;
    animateReveal?: boolean;
    mimeType?: string;
    holdLastFrameMs?: number;
  } = {},
): Promise<Blob | null> {
  return (await recordCompositeReelDetailed(canvases, opts))?.blob ?? null;
}

/** recordCompositeReel plus the chosen format; MP4 is tried before WebM. */
export async function recordCompositeReelDetailed(
  canvases: HTMLCanvasElement[],
  opts: {
    durationMs?: number;
    fps?: number;
    bgColor?: string;
    animateReveal?: boolean;
    mimeType?: string;
    /** How long the finished frame holds before the clip ends (default 2500 ms). */
    holdLastFrameMs?: number;
  } = {},
): Promise<RecordedReel | null> {
  if (typeof document === "undefined" || typeof MediaRecorder === "undefined") return null;
  const layers = canvases.filter((c) => c && c.width > 0 && c.height > 0);
  if (!layers.length) return null;

  const width = layers[0]!.width;
  const height = layers[0]!.height;
  const off = document.createElement("canvas");
  off.width = width;
  off.height = height;
  const ctx = off.getContext("2d");
  if (!ctx || typeof off.captureStream !== "function") return null;

  const requested = opts.durationMs ?? 6000;
  const fps = opts.fps ?? 30;
  const animateReveal = opts.animateReveal !== false;
  const support = recorderSupport();
  const mimeType = support ? pickReelMime(support, opts.mimeType) : null;
  if (!mimeType) return null;
  const hold = Math.max(0, opts.holdLastFrameMs ?? REEL_HOLD_LAST_FRAME_MS);

  const stream = off.captureStream(fps);
  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
  const revealMs = Math.min(1500, requested * 0.3);
  // The finished chart always holds on screen for `hold` ms before the clip ends.
  const durationMs = Math.max(requested, (animateReveal ? revealMs : 0) + hold);
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  let rafId = 0;

  const paint = (now: number) => {
    const elapsed = Math.max(0, now - t0);
    ctx.clearRect(0, 0, width, height);
    if (opts.bgColor) {
      ctx.fillStyle = opts.bgColor;
      ctx.fillRect(0, 0, width, height);
    }
    const progress = animateReveal ? Math.min(1, elapsed / Math.max(1, revealMs)) : 1;
    const ease = 1 - Math.pow(1 - progress, 3);
    ctx.save();
    if (ease < 1) {
      ctx.beginPath();
      ctx.rect(0, 0, width * ease, height);
      ctx.clip();
    }
    for (const layer of layers) {
      ctx.drawImage(layer, 0, 0, width, height);
    }
    ctx.restore();
    if (elapsed < durationMs && recorder.state !== "inactive") {
      rafId = requestAnimationFrame(paint);
    }
  };

  return new Promise((resolve) => {
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onerror = () => {
      cancelAnimationFrame(rafId);
      resolve(null);
    };
    recorder.onstop = () => {
      cancelAnimationFrame(rafId);
      stream.getTracks().forEach((t) => t.stop());
      if (chunks.length === 0) {
        resolve(null);
        return;
      }
      resolve({ blob: new Blob(chunks, { type: mimeType }), mimeType, extension: reelExtension(mimeType) });
    };
    // Start first: paint() only reschedules itself while the recorder is active.
    recorder.start(200);
    paint(t0);
    setTimeout(() => {
      if (recorder.state !== "inactive") recorder.stop();
    }, durationMs);
  });
}
