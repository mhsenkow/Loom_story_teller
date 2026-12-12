// =================================================================
// chartCustomColors — bounded custom palette stops for links & looks
// =================================================================
// Shared validation for inspector input, `chartVisualOverrides.customColors`,
// and palette resolution (`chartPalettes`, export).
// =================================================================

/** Max stops in `customColors` (comma-separated hex primitive). */
export const MAX_CUSTOM_COLORS = 16;

/** Normalize user hex input to lowercase `#rrggbb`, or `null` when invalid. */
export function normalizeChartHex(value: string): string | null {
  const hex = value.trim().replace(/^#?/, "#");
  if (/^#[0-9a-f]{6}$/i.test(hex)) return hex.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(hex)) {
    return `#${[...hex.slice(1)].map((c) => c + c).join("")}`.toLowerCase();
  }
  return null;
}

/** Parse a comma-separated hex list; rejects oversize or partially invalid palettes. */
export function parseCustomColors(value?: string | null): string[] | null {
  if (!value || value.length > MAX_CUSTOM_COLORS * 8) return null;
  const parts = value.split(",");
  if (parts.length > MAX_CUSTOM_COLORS) return null;
  const colors = parts.map(normalizeChartHex);
  return colors.every((c): c is string => c !== null) ? colors : null;
}