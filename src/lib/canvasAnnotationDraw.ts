// Canvas counterpart of on-stage notes, included in PNG captures without editor handles.
import {
  wrapAnnotationLines,
  type CanvasAnnotation,
} from "./canvasArrangement";
import { chartFont, chartTypeRamp } from "./chartType";

export function drawCanvasAnnotations(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  notes: CanvasAnnotation[],
  theme: { bg: string; border: string; text: string; accent?: string; warn?: string },
  frame: { width: number; height: number },
  typography?: { fontFamily?: string; axisFontSize?: number },
) {
  const cssW = frame.width;
  const cssH = frame.height;
  ctx.save();
  ctx.scale(w / cssW, h / cssH);
  for (const a of notes) {
    const stroke =
      a.tone === "accent"
        ? (theme.accent ?? theme.border)
        : a.tone === "warn"
          ? (theme.warn ?? "#d97706")
          : theme.border;
    const cx = a.x * cssW;
    const cy = a.y * cssH;
    if (a.arrowTo) {
      const tx = a.arrowTo.x * cssW;
      const ty = a.arrowTo.y * cssH;
      const angle = Math.atan2(ty - cy, tx - cx);
      ctx.save();
      ctx.strokeStyle = stroke;
      ctx.fillStyle = stroke;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      const head = 7;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - head * Math.cos(angle - Math.PI / 6), ty - head * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(tx - head * Math.cos(angle + Math.PI / 6), ty - head * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    const fs = Math.max(11, a.fontSize ?? chartTypeRamp(typography?.axisFontSize).mark);
    const width = (a.width ?? 0.25) * cssW;
    ctx.font = chartFont(fs, typography?.fontFamily);
    const lines = wrapAnnotationLines(
      a.text,
      Math.max(1, width - 14),
      (text) => ctx.measureText(text).width,
    );
    const height = lines.length * fs * 1.4 + 10;
    const x = cx - width / 2,
      y = cy - height / 2;
    ctx.fillStyle = theme.bg;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = a.tone && a.tone !== "neutral" ? 1.5 : 1;
    ctx.fillRect(x, y, width, height);
    ctx.strokeRect(x, y, width, height);
    ctx.fillStyle = theme.text;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    lines.forEach((line, i) => ctx.fillText(line, x + 7, y + 5 + i * fs * 1.4));
  }
  ctx.restore();
}
