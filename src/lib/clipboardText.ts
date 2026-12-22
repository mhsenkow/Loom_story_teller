// Plain-text clipboard writes with an execCommand fallback. Separate from
// socialExport so panels that only copy text do not pull in the share code.

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* fall through to execCommand */
    }
  }
  return copyTextWithExecCommand(text);
}

/**
 * Start a clipboard write inside a user gesture with a deferred text promise
 * (iOS Safari drops activation after awaited network work — LOOM-413).
 */
export function copyTextPromiseToClipboard(textPromise: Promise<string>): Promise<boolean> {
  if (typeof navigator === "undefined" || typeof ClipboardItem === "undefined") {
    return textPromise.then((t) => copyTextToClipboard(t)).catch(() => false);
  }
  const write = navigator.clipboard?.write;
  if (!write) {
    return textPromise.then((t) => copyTextToClipboard(t)).catch(() => false);
  }
  try {
    const blobPromise = textPromise.then((t) => new Blob([t], { type: "text/plain" }));
    void Promise.resolve(write.call(navigator.clipboard, [new ClipboardItem({ "text/plain": blobPromise })])).catch(
      () => undefined,
    );
    return blobPromise.then(() => true).catch(() =>
      textPromise.then((t) => copyTextToClipboard(t)).catch(() => false),
    );
  } catch {
    return textPromise.then((t) => copyTextToClipboard(t)).catch(() => false);
  }
}

function copyTextWithExecCommand(text: string): boolean {
  if (typeof document === "undefined") return false;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.left = "-9999px";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}
