const RFC3339 = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;

// instant reads an RFC 3339 time a backend sent, in ms, or undefined when it is anything else.
export function instant(value: unknown): number | undefined {
  if (typeof value !== "string" || !RFC3339.test(value)) return undefined;
  const at = Date.parse(value);
  // Date.parse rolls February 30 into March. Check the date before applying the offset.
  const date = value.slice(0, 10);
  if (!Number.isFinite(at) || at < 0 || !new Date(date).toISOString().startsWith(date)) return undefined;
  return at;
}
