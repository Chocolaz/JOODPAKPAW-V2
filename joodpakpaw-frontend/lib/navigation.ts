/**
 * Validates that a redirect / back-navigation target is strictly an internal
 * same-origin path (blocks https://evil.com, //evil.com, /\evil.com, javascript:, etc.).
 */
export function sanitizeInternalPath(
  url: string | null | undefined,
  fallback = '/'
): string {
  if (!url || typeof url !== 'string') return fallback
  const trimmed = url.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback
  }
  try {
    const parsed = new URL(trimmed, 'http://localhost')
    if (parsed.origin !== 'http://localhost') return fallback
    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return fallback
  }
}
