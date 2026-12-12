"use client";

// Consistent disclosures for a compact, keyboard-accessible visual inspector.
import { useId, type ReactNode } from "react";

export function ChartInspectorSection({
  title,
  open,
  onToggle,
  children,
  sectionId,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  sectionId?: string;
}) {
  const id = useId();
  return (
    <section data-chart-inspector-section={sectionId} className="space-y-2 border-t border-loom-border/60 pt-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={onToggle}
        className="flex w-full items-center justify-between min-h-9 rounded text-2xs font-semibold uppercase tracking-wide text-loom-muted transition-colors hover:text-loom-text focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-loom-accent"
      >
        <span>{title}</span>
        <span aria-hidden>{open ? "−" : "+"}</span>
      </button>
      {open && (
        <div id={id} className="space-y-2.5">
          {children}
        </div>
      )}
    </section>
  );
}
