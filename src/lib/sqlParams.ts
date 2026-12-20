// Parse and interpolate {{param:default}} placeholders in saved SQL queries.

export interface SqlParam {
  name: string;
  defaultValue: string;
}

const PARAM_RE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)(?::([^}]*))?\s*\}\}/g;

export function extractSqlParams(sql: string): SqlParam[] {
  const seen = new Map<string, SqlParam>();
  for (const match of sql.matchAll(PARAM_RE)) {
    const name = match[1]!;
    if (!seen.has(name)) {
      seen.set(name, { name, defaultValue: match[2] ?? "" });
    }
  }
  return [...seen.values()];
}

export function interpolateSqlParams(sql: string, values: Record<string, string>): string {
  return sql.replace(PARAM_RE, (_full, name: string, fallback?: string) => {
    const raw = Object.prototype.hasOwnProperty.call(values, name) ? values[name]! : (fallback ?? "");
    return raw;
  });
}
