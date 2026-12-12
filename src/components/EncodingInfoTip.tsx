// Compact “i” control: tap or click to show encoding help without long inline copy.

"use client";

import { useEffect, useId, useRef, useState } from "react";

export function EncodingInfoTip({
  text,
  label = "More about this control",
}: {
  text: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDoc, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDoc, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <span ref={rootRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        className="grid size-5 place-items-center rounded border border-transparent text-[10px] font-semibold leading-none text-loom-muted outline-none transition-colors hover:border-loom-border/80 hover:bg-loom-elevated hover:text-loom-text focus-visible:ring-2 focus-visible:ring-loom-accent/60"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls={open ? tipId : undefined}
        aria-describedby={open ? tipId : undefined}
        title={open ? undefined : text}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        i
      </button>
      {open ? (
        <span
          id={tipId}
          role="tooltip"
          className="absolute left-0 top-full z-30 mt-1 w-[min(16rem,calc(100vw-2rem))] rounded-md border border-loom-border bg-loom-surface px-2.5 py-2 text-2xs leading-snug text-loom-muted shadow-loom-md"
        >
          {text}
        </span>
      ) : null}
    </span>
  );
}