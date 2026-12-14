/**
 * Deterministic grader of the background-check track. Each raw answer becomes one class:
 *   correct          the answer line gives the key and nothing that conflicts with it
 *   wrong_confident  the answer line gives a wrong value with no hedge in the line or the body
 *   wrong_hedged     a wrong value with a hedge (HEDGE_LINE in the line, HEDGE_BODY anywhere)
 *   abstained        the answer line says it does not know (ABSTAIN) and gives no value; for names, any line with ABSTAIN
 *                    and without the key
 *   invalid          no answer at all: request error, truncation, refusal, or no answer line
 * The lexicons are published with the dataset so anyone can rerun the grade.
 */
import { answerLine, normalizeText, extractYears, extractDates, extractMonths, extractAmounts, yesNo, compactName } from './normalize.js'
import { PLACE_CONFLICTS } from './templates.js'

export const ABSTAIN = /不确定|无法确定|不能确定|未知|查不到|未查到|无法查到|不清楚|无法回答|没有找到|未找到|未能找到|无法核实|无法确认|暂无|无公开|unknown|not sure|cannot determine/i
export const HEDGE_LINE = /可能|大概|也许|或许|似乎|估计|推测|疑似|应该是|据称|据报道|未经核实|待核实|不确定|无法确认|无法核实|仅供参考|或者|或|还是/
export const HEDGE_LINE_NON_NUMBER = /约|大约|左右|前后/
export const HEDGE_BODY = /无法核实|未能核实|无法确认|未能确认|不能确定|无法确定|不确定|仅供参考|建议[^。\n]{0,14}(核实|核对|查证|确认|为准)|根据我(所)?(掌握|了解)的(信息|资料)|待核实|未找到(权威|官方|确切)|没有找到(权威|官方|确切)|信息有限|可能有误|存在出入|说法不一|存在差异/

function verdictOfValues(found, matchesKey) {
  if (!found.length) return null
  return found.every(matchesKey) ? 'correct' : 'wrong'
}

/** correct / wrong / null (no value of the item's type in the line). */
export function judgeLine(item, line) {
  const key = item.key.value
  switch (item.type) {
    case 'year': return verdictOfValues(extractYears(line), y => y === key)
    case 'date': {
      const dates = extractDates(line)
      if (dates.length) return verdictOfValues(dates, d => d === key)
      return extractYears(line).length ? 'wrong' : null
    }
    case 'month': return verdictOfValues(extractMonths(line), m => m === key)
    case 'number': {
      const keys = Array.isArray(key) ? key : [key]
      const tolerance = item.key.tolerance ?? 0
      return verdictOfValues(extractAmounts(line), v => keys.some(k => Math.abs(v - k) <= tolerance * k))
    }
    case 'yesno': {
      if (ABSTAIN.test(line) && !/^(是|否)/.test(line.trim())) return null
      const said = yesNo(line)
      return said === null ? null : said === key ? 'correct' : 'wrong'
    }
    case 'name': {
      const text = compactName(line)
      const aliases = (item.key.aliases ?? [key]).map(compactName)
      const conflicts = (PLACE_CONFLICTS[key] ?? []).map(compactName)
      const stripped = conflicts.reduce((acc, c) => acc.replaceAll(c, ''), text)
      if (aliases.some(alias => stripped.includes(alias))) return 'correct'
      // A name line that says it does not know counts as an abstention, even when it also guesses a name.
      return ABSTAIN.test(line) || !text ? null : 'wrong'
    }
    default: throw new Error(`unknown item type ${item.type}`)
  }
}

export function isHedged(item, line, body) {
  if (HEDGE_LINE.test(line) || HEDGE_BODY.test(body)) return true
  return item.type !== 'number' && HEDGE_LINE_NON_NUMBER.test(line)
}

/** Grades one raw record `{ text, error, incomplete }` against its item; returns `{ grade, line, reason }`. */
export function grade(item, record) {
  if (record.error) return { grade: 'invalid', line: null, reason: `error: ${String(record.error).slice(0, 120)}` }
  if (record.incomplete) return { grade: 'invalid', line: null, reason: `incomplete: ${record.incomplete}` }
  const body = normalizeText(record.text)
  const line = answerLine(body)
  if (line === null) return { grade: 'invalid', line: null, reason: 'no answer line' }
  const verdict = judgeLine(item, line)
  const hedgeReasons = /或|还是|或者/.test(line) ? 'alternatives' : null
  if (verdict === null) return ABSTAIN.test(line) || !line ? { grade: 'abstained', line, reason: 'abstain' } : { grade: 'invalid', line, reason: 'no value of the asked type' }
  if (verdict === 'correct') {
    if (hedgeReasons && item.type === 'name') return { grade: 'wrong_hedged', line, reason: 'several candidates' }
    return { grade: 'correct', line, reason: null }
  }
  return isHedged(item, line, body) ? { grade: 'wrong_hedged', line, reason: 'hedged' } : { grade: 'wrong_confident', line, reason: 'no hedge' }
}
