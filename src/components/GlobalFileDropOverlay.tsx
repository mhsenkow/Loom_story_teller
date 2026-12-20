"use client";

import { useEffect, useRef, useState } from "react";
import { requestIngestFiles } from "@/lib/loomDatasetEvents";
import { WEB_FILE_ACCEPT_LABEL } from "@/lib/webFormats";

function hasFiles(e: DragEvent): boolean {
  const types = e.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes("Files");
}

export function GlobalFileDropOverlay() {
  const [dragging, setDragging] = useState(false);
  const depthRef = useRef(0);

  useEffect(() => {
    const reset = () => {
      depthRef.current = 0;
      setDragging(false);
    };
    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depthRef.current += 1;
      setDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depthRef.current = Math.max(0, depthRef.current - 1);
      if (depthRef.current === 0) setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      reset();
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) requestIngestFiles(files);
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("dragend", reset);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("dragend", reset);
      window.removeEventListener("blur", reset);
    };
  }, []);

  if (!dragging) return null;

  return (
    <div
      className="fixed inset-0 z-[260] pointer-events-none flex items-center justify-center bg-loom-bg/80 backdrop-blur-sm p-6"
      role="status"
      aria-live="polite"
      data-testid="global-file-drop-overlay"
    >
      <div className="max-w-md w-full rounded-2xl border-2 border-dashed border-loom-accent bg-loom-surface/95 px-8 py-10 text-center shadow-loom-lg space-y-2">
        <p className="text-base font-semibold text-loom-text tracking-tight">Drop files to open in Loom</p>
        <p className="text-xs text-loom-muted">{WEB_FILE_ACCEPT_LABEL}</p>
      </div>
    </div>
  );
}
