"use client";

// Personal visual presets, available across datasets and saved on this device.
import { useId, useState } from "react";
import { useLoomStore } from "@/lib/store";
import { MAX_CUSTOM_CHART_LOOKS, parseCustomChartLooks, type CustomChartLook } from "@/lib/customChartLooks";
import { getPaletteById } from "@/lib/chartPalettes";
import { copyTextToClipboard } from "@/lib/clipboardText";
import { newLoomId } from "@/lib/loomId";

function lookSwatches(look: CustomChartLook): string[] {
  const custom = look.overrides.customColors
    ?.split(",")
    .map((s) => s.trim())
    .filter((s) => /^#[0-9a-f]{3,8}$/i.test(s));
  if (custom?.length) return custom.slice(0, 4);
  const pal = getPaletteById(look.overrides.colorPalette);
  if (pal?.colors?.length) return pal.colors.slice(0, 4);
  return [];
}

export function ChartLookLibrary() {
  const looks = useLoomStore((s) => s.customChartLooks);
  const save = useLoomStore((s) => s.saveCustomChartLook);
  const apply = useLoomStore((s) => s.applyCustomChartLook);
  const remove = useLoomStore((s) => s.removeCustomChartLook);
  const setToast = useLoomStore((s) => s.setToast);
  const [name, setName] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importJson, setImportJson] = useState("");
  const replaceHintId = useId();
  const replaces = looks.some(
    (look) => look.name.toLowerCase() === name.trim().toLowerCase(),
  );

  const handleCopyLook = async (look: CustomChartLook) => {
    const ok = await copyTextToClipboard(JSON.stringify({ name: look.name, overrides: look.overrides }, null, 2));
    setToast(ok ? `Copied “${look.name}” JSON` : "Couldn’t copy look JSON");
  };

  const handleImport = () => {
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(importJson);
    } catch {
      setToast("Invalid look JSON");
      return;
    }
    const candidate = Array.isArray(parsedRaw)
      ? parsedRaw
      : [{ id: newLoomId("look-"), updatedAt: Date.now(), ...(parsedRaw as object) }];
    const parsed = parseCustomChartLooks(candidate);
    if (!parsed.length) {
      setToast("JSON must include a name and overrides object");
      return;
    }
    const incoming = parsed[0]!;
    const current = useLoomStore.getState().customChartLooks;
    const withoutDup = current.filter((l) => l.name.toLowerCase() !== incoming.name.toLowerCase());
    if (withoutDup.length >= MAX_CUSTOM_CHART_LOOKS) {
      setToast("Look library is full — remove one to import another");
      return;
    }
    useLoomStore.setState({ customChartLooks: [{ ...incoming, id: newLoomId("look-"), updatedAt: Date.now() }, ...withoutDup] });
    setImportJson("");
    setImportOpen(false);
    setToast(`Imported “${incoming.name}” look`);
  };

  return (
    <div className="space-y-2">
      <p className="text-2xs text-loom-muted">
        Save this look to reuse on any chart. Styles only; data and fields stay
        with each chart.
      </p>
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (save(name)) setName("");
        }}
      >
        <input
          aria-label="Look name"
          aria-describedby={replaces ? replaceHintId : undefined}
          placeholder="Name this look…"
          maxLength={64}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="loom-input min-w-0 flex-1 text-xs min-h-9 px-2"
        />
        <button
          type="submit"
          disabled={!name.trim()}
          className="loom-btn-primary min-h-9 px-2 text-2xs disabled:opacity-40"
        >
          {replaces ? "Update look" : "Save look"}
        </button>
      </form>
      {replaces && (
        <p id={replaceHintId} role="status" className="text-2xs text-loom-muted">
          Saving replaces your existing “{name.trim()}” look.
        </p>
      )}
      {!looks.length && (
        <p className="text-2xs text-loom-muted">
          Your favorite looks will appear here.
        </p>
      )}
      {looks.map((look) => {
        const swatches = lookSwatches(look);
        return (
          <div
            key={look.id}
            className="flex items-center gap-1 rounded-md border border-loom-border px-1"
          >
            <button
              type="button"
              onClick={() => apply(look.id)}
              className="flex-1 min-w-0 min-h-9 px-1.5 py-1 text-left text-xs text-loom-text hover:text-loom-accent flex items-center gap-1.5"
              title={`Apply ${look.name} look`}
            >
              {swatches.length > 0 && (
                <span className="inline-flex items-center shrink-0 gap-0.5" aria-hidden>
                  {swatches.map((hex, i) => (
                    <span
                      key={`${hex}-${i}`}
                      className="size-2.5 rounded-sm border border-loom-border/60"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </span>
              )}
              <span className="block truncate flex-1">{look.name}</span>
              {look.overrides.fontFamily && (
                <span className="shrink-0 text-[10px] font-mono text-loom-muted border border-loom-border rounded px-1">
                  {look.overrides.fontFamily}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleCopyLook(look)}
              aria-label={`Copy ${look.name} JSON`}
              title="Copy look JSON"
              className="loom-btn-ghost min-h-9 px-1.5 text-2xs"
            >
              Copy
            </button>
            <button
              type="button"
              onClick={() => save(look.name)}
              aria-label={`Update ${look.name} from current style`}
              title="Replace with the current chart style"
              className="loom-btn-ghost min-h-9 px-1.5 text-2xs"
            >
              Update
            </button>
            <button
              type="button"
              onClick={() => remove(look.id)}
              aria-label={`Remove ${look.name} look`}
              title={`Remove ${look.name}`}
              className="loom-btn-ghost min-h-9 min-w-9 text-loom-muted"
            >
              ×
            </button>
          </div>
        );
      })}
      <div className="flex items-center justify-between gap-2">
        <p className="text-2xs text-loom-muted">
          On this device · {looks.length}/{MAX_CUSTOM_CHART_LOOKS} saved looks
        </p>
        <button
          type="button"
          onClick={() => setImportOpen((v) => !v)}
          className="text-2xs text-loom-accent hover:underline"
        >
          {importOpen ? "Cancel import" : "Import look JSON"}
        </button>
      </div>
      {importOpen && (
        <div className="space-y-1.5 rounded-md border border-loom-border p-2 bg-loom-elevated/30">
          <label htmlFor="loom-import-look-json" className="sr-only">
            Paste look JSON
          </label>
          <textarea
            id="loom-import-look-json"
            value={importJson}
            onChange={(e) => setImportJson(e.target.value)}
            rows={3}
            placeholder='{"name":"Editorial","overrides":{"colorPalette":"tol-bright"}}'
            className="loom-input w-full text-2xs font-mono p-1.5"
          />
          <button
            type="button"
            disabled={!importJson.trim()}
            onClick={handleImport}
            className="loom-btn-primary min-h-8 px-2.5 text-2xs disabled:opacity-40"
          >
            Import look
          </button>
        </div>
      )}
    </div>
  );
}
