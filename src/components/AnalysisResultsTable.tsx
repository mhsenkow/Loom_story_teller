// Keep numerical comparisons aligned, readable and independently scrollable on phones.
"use client";

import { useId, type ReactNode } from "react";

const rowActionClass =
  "cursor-pointer hover:bg-loom-elevated/60 focus-visible:bg-loom-elevated/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-loom-accent/40";

export default function AnalysisResultsTable({
  caption,
  columns,
  rows,
  onRowClick,
}: {
  caption: string;
  columns: string[];
  rows: ReactNode[][];
  onRowClick?: (rowIndex: number) => void;
}) {
  const scrollHintId = useId();
  return (
    <div className="loom-analysis-results">
      <p id={scrollHintId} className="text-2xs text-loom-muted mb-2">
        Scroll the table to see every value.
      </p>
      <div
        className="loom-analysis-table-scroll"
        tabIndex={0}
        role="region"
        aria-label={caption}
        aria-describedby={scrollHintId}
      >
        <table className="loom-analysis-table">
          <caption>{caption}</caption>
          <thead>
            <tr>{columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr
                key={i}
                className={onRowClick ? rowActionClass : undefined}
                onClick={onRowClick ? () => onRowClick(i) : undefined}
                onKeyDown={
                  onRowClick
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onRowClick(i);
                        }
                      }
                    : undefined
                }
                tabIndex={onRowClick ? 0 : undefined}
              >
                {row.map((v, j) => (j === 0 ? <th scope="row" key={j}>{v}</th> : <td key={j}>{v}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
