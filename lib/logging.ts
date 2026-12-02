/**
 * Small structured logger. Server-side only by convention (safe to import
 * anywhere - it only wraps console).
 *
 * Never log secrets and never dump whole source documents: callers pass ids,
 * providers, models, operation ids, statuses, timings and error categories.
 */

type Level = "info" | "warn" | "error";

function write(level: Level, event: string, fields: Record<string, unknown> = {}): void {
  const line = `[${new Date().toISOString()}] ${event} ${JSON.stringify(compact(fields))}`;
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

function compact(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    out[key] = typeof value === "string" && value.length > 400 ? `${value.slice(0, 400)}…` : value;
  }
  return out;
}

export const logger = {
  info: (event: string, fields?: Record<string, unknown>) => write("info", event, fields),
  warn: (event: string, fields?: Record<string, unknown>) => write("warn", event, fields),
  error: (event: string, fields?: Record<string, unknown>) => write("error", event, fields),
};
