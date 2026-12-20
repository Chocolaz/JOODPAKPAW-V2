/**
 * Parses an ISO date string ('YYYY-MM-DD') as a LOCAL calendar midnight Date,
 * preventing UTC-offset off-by-one shifts in negative timezones.
 */
export function parseIsoDay(iso: string | null | undefined): Date | null {
  if (!iso || typeof iso !== 'string') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }
  return date
}
