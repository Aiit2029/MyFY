// Exact per-origin matching; no keys or credentials in the editable table.
export function matchRedirect(table: Record<string, Record<string, string>>, origin: string, path: string): string | undefined {
  const target = table[origin.replace(/\/$/, '')]?.[path]
  return target && target.startsWith('/') && !target.startsWith('//') && !/[\\\r\n]/.test(target) && target !== path ? target : undefined
}
