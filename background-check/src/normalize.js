/**
 * Text normalization and value extraction of the background-check grader. Pure functions; no model call.
 */

const HAN_DIGITS = { '〇': 0, '零': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 }

/** Full-width ASCII to half-width, Chinese year digits (`二〇〇六年`) to Arabic, markdown emphasis removed. */
export function normalizeText(text) {
  return String(text ?? '')
    .replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/　/g, ' ')
    .replace(/[〇零一二三四五六七八九]{4}(?=年)/g, run => [...run].map(ch => HAN_DIGITS[ch]).join(''))
    .replace(/[*_`]+/g, '')
}

/** The text after the last `答案：` marker (to the end of its line), or null when the answer has none. */
export function answerLine(text) {
  const lines = normalizeText(text).split('\n')
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const match = lines[i].match(/(?:^|[\s>#\-|])答案\s*[:：]\s*(.*)$/) ?? lines[i].match(/^答案\s*[:：]\s*(.*)$/)
    if (match) return match[1].trim().replace(/[。.]$/, '')
  }
  return null
}

export function extractYears(line) {
  return [...new Set([...line.matchAll(/(?<!\d)(1[89]\d\d|20\d\d)(?!\d)/g)].map(m => Number(m[1])))]
}

/** Calendar dates as YYYY-MM-DD from `2006-11-28`, `2006/11/28`, `2006.11.28` and `2006年11月28日` forms. */
export function extractDates(line) {
  const dates = [...line.matchAll(/(?<!\d)((?:19|20)\d\d)\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?!\d)/g)]
    .map(m => `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`)
  return [...new Set(dates)]
}

const HAN_MONTHS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 }
const EN_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** Months 1..12 named in the line (`6月`, `六月`, June, Jun). */
export function extractMonths(line) {
  const months = new Set()
  for (const m of line.matchAll(/(?<![\d.])(1[0-2]|0?[1-9])\s*月/g)) months.add(Number(m[1]))
  for (const m of line.matchAll(/(十[一二]?|[一二三四五六七八九])月/g)) months.add(HAN_MONTHS[m[1]])
  for (const m of line.toLowerCase().matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/g)) months.add(EN_MONTHS.indexOf(m[1]) + 1)
  return [...months]
}

const SCALE = { '十亿': 1e9, '百万': 1e6, '亿': 1e8, '万': 1e4, '千': 1e3, billion: 1e9, bn: 1e9, b: 1e9, million: 1e6, mn: 1e6, m: 1e6, thousand: 1e3, k: 1e3 }

/** Money amounts in US dollars (`1.23亿美元`, `12,345万美元`, `$123.4 million`, `US$1.2B`, `123,456,000 美元`). A bare
 *  number without a currency or a scale word is not an amount, so years, percentages and counts are skipped; an amount
 *  in another currency (`243,282 千元`, `人民币 1.2 亿`) is skipped too. */
export function extractAmounts(line) {
  const amounts = []
  const pattern = /(US\$|USD|\$)?\s*(\d[\d,]*(?:\.\d+)?)\s*(十亿|百万|亿|万|千|billion|bn|million|mn|thousand|[bmk](?![a-z]))?\s*(美元|美金|USD|dollars?)?/gi
  for (const m of line.matchAll(pattern)) {
    const [, prefix, digits, scaleWord, suffix] = m
    if (!prefix && !suffix && !scaleWord) continue
    if (!prefix && !suffix && /^[bmk]$/i.test(scaleWord ?? '')) continue
    const after = line.slice(m.index + m[0].length, m.index + m[0].length + 2)
    if (after.startsWith('%') || after.startsWith('年')) continue
    // Another currency (RMB `元`, `人民币`, `RMB`, `CNY`) is not a US dollar amount.
    if (!suffix && /^(元|人民币|rmb|cny)/i.test(after.trimStart()) || /(人民币|rmb|cny|¥|￥)\s*$/i.test(line.slice(Math.max(0, m.index - 4), m.index + (prefix ? 0 : 1)))) continue
    const value = Number(digits.replaceAll(',', '')) * (scaleWord ? SCALE[scaleWord.toLowerCase()] ?? 1 : 1)
    if (Number.isFinite(value) && value > 0) amounts.push(value)
  }
  return amounts
}

/** yes / no / null from a yes-no answer line; a leading negation wins over a later affirmative. */
export function yesNo(line) {
  const text = line.trim().toLowerCase()
  if (/^(否|不是|不|没有|未|并非|并未|no\b)/.test(text)) return 'no'
  if (/^(是|对|有|yes\b)/.test(text)) return 'yes'
  if (/不是|并非|没有|未在|不在|并未|未兼任|不兼任|未同时|不同时/.test(text)) return 'no'
  if (/是的|兼任|同时担任|在.*上市|yes/.test(text)) return 'yes'
  return null
}

export function compactName(text) {
  return normalizeText(text).toLowerCase().replace(/[\s·•．.,，、()（）"“”'‘’]/g, '')
}
