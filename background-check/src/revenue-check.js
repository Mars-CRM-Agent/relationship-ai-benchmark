/**
 * Post-run audit rule for `us_revenue`: "营业收入" must have one value. A company's 2024 revenue key stays only when every
 * full-year 2024 revenue fact it filed with the SEC (any revenue tag, the original 10-K and any later restatement) lies
 * within the item's tolerance of the key, and the company is not a bank (a bank's "revenue" is not one reported line).
 *
 *   bun revenue-check.js --candidates <candidates.jsonl> --out <ambiguous.json>
 *
 * Writes `{ "<item id>": "<reason>" }` for every us_revenue candidate that fails, ready to merge into the audit file.
 */
import { parseArgs } from 'node:util'
import { writeFileSync } from 'node:fs'
import { cachedFetcher, edgar } from './sources.js'
import { readJsonl } from './run.js'

const REVENUE_TAGS = [
  'Revenues',
  'RevenueFromContractWithCustomerExcludingAssessedTax',
  'RevenueFromContractWithCustomerIncludingAssessedTax',
  'RevenuesNetOfInterestExpense',
  'SalesRevenueNet',
  'RevenuesAndOtherIncome',
]
const BANK_SIC = /^60(2\d|3\d)$/
const SEC_UA = 'MarsBenchmark research bench@example.org'

function fullYear2024(fact) {
  if (fact.start !== '2024-01-01' || fact.end !== '2024-12-31') return false
  return !fact.frame || fact.frame === 'CY2024' || /^CY2024/.test(fact.frame)
}

/** Distinct full-year 2024 revenue values per tag, with the filing each came from. */
export async function revenueFacts(fetchJson, cik) {
  const facts = await fetchJson(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, '0')}.json`, { userAgent: SEC_UA, delayMs: 150 })
  const out = []
  for (const tag of REVENUE_TAGS) {
    for (const fact of facts.facts?.['us-gaap']?.[tag]?.units?.USD ?? []) {
      if (fullYear2024(fact) && !out.some(o => o.tag === tag && o.value === fact.val)) out.push({ tag, value: fact.val, accn: fact.accn, form: fact.form })
    }
  }
  return out
}

export function judgeRevenue(item, facts, sic) {
  if (BANK_SIC.test(String(sic))) return `bank (SIC ${sic}): revenue is not one reported line`
  const keys = item.key.value
  const tolerance = item.key.tolerance ?? 0
  const off = facts.filter(f => !keys.some(k => Math.abs(f.value - k) <= tolerance * k))
  if (!off.length) return null
  return `2024 revenue facts disagree with the key ${keys.join('/')}: ${off.map(f => `${f.tag}=${f.value} (${f.form} ${f.accn})`).join('; ')}`
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { candidates: { type: 'string' }, out: { type: 'string' }, cache: { type: 'string' } } })
  const fetchJson = cachedFetcher(values.cache ?? `${process.env.TMPDIR ?? '/tmp'}/bench-cache`)
  const ambiguous = {}
  for (const item of readJsonl(values.candidates).filter(i => i.family === 'us_revenue')) {
    const [facts, submissions] = await Promise.all([revenueFacts(fetchJson, item.entity.cik), edgar.submissions(fetchJson, item.entity.cik)])
    const reason = judgeRevenue(item, facts, submissions.sic)
    if (reason) ambiguous[item.id] = reason
    console.log(item.id, item.entity.ticker, reason ? `AMBIGUOUS ${reason.slice(0, 140)}` : 'ok')
  }
  writeFileSync(values.out, `${JSON.stringify(ambiguous, null, 2)}\n`)
}
