// Only standalone decimal quantities are rounded. Dotted versions, dates and
// decimals embedded in identifiers are left intact.
const preciseDecimal = /(?<![\p{L}\p{N}_./@-])([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{3,})(?![\p{L}\p{N}_/]|[.,]\d)/gu
const rounded = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })
const roundedGrouped = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const reportNumber = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, useGrouping: false })

export function formatReportText(text: string): string {
  return text.replace(preciseDecimal, (token: string) => {
    const value = Number(token.replace(/,/g, ''))
    const formatter = token.includes(',') ? roundedGrouped : rounded
    return Number.isFinite(value) ? (token.startsWith('+') ? '+' : '') + formatter.format(value) : token
  })
}

export function formatReportValue(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? reportNumber.format(value)
    : formatReportText(String(value))
}
