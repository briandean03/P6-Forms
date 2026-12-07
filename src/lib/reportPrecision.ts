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

const quantityDecimal = /(?<![\p{L}\p{N}_./@-])([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d+)(?![\p{L}\p{N}_/]|[.,]\d)/gu
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0, useGrouping: false })
const wholeGrouped = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

export function formatReportNarrative(text: string): string {
  return formatReportText(text.replace(quantityDecimal, (token: string, _value: string, index: number) => {
    const before = text.slice(0, index)
    const after = text.slice(index + token.length)
    if (/[$€£¥]\s*$|\b(?:AED|USD|EUR|GBP|SAR|QAR|OMR|KWD|BHD|INR)\s*$/i.test(before)
      || /^\s*(?:%|pp\b|percent\b|percentage points?\b|AED\b|USD\b|EUR\b|GBP\b|SAR\b|QAR\b|OMR\b|KWD\b|BHD\b|INR\b)/i.test(after)) return token
    const value = Number(token.replace(/,/g, ''))
    const formatter = token.includes(',') ? wholeGrouped : whole
    return Number.isFinite(value) ? (token.startsWith('+') ? '+' : '') + formatter.format(value) : token
  }))
}
