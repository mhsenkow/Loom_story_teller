// =================================================================
// chartSpecColors — live palette → portable Vega-Lite specs (export)
// =================================================================
// Recursively replaces encoding color ranges/schemes and default mark
// colors so SVG export matches the on-screen palette.
// =================================================================

type Spec = Record<string, unknown>;

const isRecord = (v: unknown): v is Spec =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** Clone `spec` and inject categorical `colors` / continuous `stops` without mutating the source. */
export function applyChartSpecColors(
  spec: Spec,
  colors: string[],
  stops: string[],
): Spec {
  const next = { ...spec };
  if (isRecord(spec.encoding)) {
    const encoding = { ...spec.encoding };
    if (isRecord(encoding.color)) {
      const color = { ...encoding.color };
      if (
        color.field != null ||
        color.aggregate != null ||
        color.datum != null
      ) {
        const scale = isRecord(color.scale) ? { ...color.scale } : {};
        delete scale.scheme;
        delete scale.reverse;
        if (color.scale !== null) {
          color.scale = {
            ...scale,
            range:
              color.type === "quantitative"
                ? stops.length === 1
                  ? [stops[0], stops[0]]
                  : stops
                : colors,
          };
        }
      } else if ("value" in color) {
        color.value = colors[0];
      }
      encoding.color = color;
    }
    next.encoding = encoding;
  }
  const encoding = isRecord(next.encoding) ? next.encoding : {};
  const mark =
    typeof spec.mark === "string"
      ? { type: spec.mark }
      : isRecord(spec.mark)
        ? spec.mark
        : null;
  if (
    mark &&
    !encoding.color &&
    [
      "bar",
      "arc",
      "point",
      "circle",
      "square",
      "line",
      "area",
      "rect",
      "trail",
    ].includes(String(mark.type))
  ) {
    next.mark = { ...mark, color: colors[0] };
  }
  for (const key of ["layer", "concat", "hconcat", "vconcat"]) {
    if (Array.isArray(spec[key])) {
      next[key] = spec[key].map((child: unknown) =>
        isRecord(child) ? applyChartSpecColors(child, colors, stops) : child,
      );
    }
  }
  if (isRecord(spec.spec)) {
    next.spec = applyChartSpecColors(spec.spec, colors, stops);
  }
  return next;
}