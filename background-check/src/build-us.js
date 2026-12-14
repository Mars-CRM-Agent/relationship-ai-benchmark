/**
 * US candidates from SEC EDGAR: Nasdaq and NYSE operating companies with calendar-2024 revenue between US$30M and
 * US$1B, or (fiscal-year month family) a public float between US$20M and US$1B (the long-tail rules), read from the XBRL frames their 10-K filings feed, plus each company's submissions record.
 */
import { edgar } from './sources.js'
import { FAMILIES, INCORPORATION_PLACES } from './templates.js'

const REVENUE_TAGS = ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax']
const MIN_REVENUE = 30e6, MAX_REVENUE = 1e9
const MONTH_ENDS = new Set(['0131', '0228', '0229', '0331', '0430', '0531', '0630', '0731', '0831', '0930', '1031', '1130'])
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** Calendar-2024 revenue facts per CIK, every tag that reported the full year, from the frames API. */
async function revenueByCik(fetchJson) {
  const byCik = new Map()
  for (const tag of REVENUE_TAGS) {
    for (const fact of await edgar.revenueFrame(fetchJson, tag, 'CY2024')) {
      if (fact.start !== '2024-01-01' || fact.end !== '2024-12-31') continue
      const list = byCik.get(fact.cik) ?? []
      list.push({ tag, ...fact })
      byCik.set(fact.cik, list)
    }
  }
  return byCik
}

/** Latest public float per CIK across the 2023-Q4 to 2024-Q4 instants (filers measure it at their own Q2 end). */
async function publicFloatByCik(fetchJson) {
  const byCik = new Map()
  for (const period of ["CY2023Q4I", "CY2024Q1I", "CY2024Q2I", "CY2024Q3I", "CY2024Q4I"]) {
    for (const fact of await edgar.floatFrame(fetchJson, period)) byCik.set(fact.cik, fact.val)
  }
  return byCik
}
const MIN_FLOAT = 20e6, MAX_FLOAT = 1e9

/** Total assets at 2024-12-31 per CIK, from the instant frame its 10-K filings feed. */
async function assetsByCik(fetchJson) {
  const byCik = new Map()
  for (const fact of await edgar.assetsFrame(fetchJson)) if (fact.end === '2024-12-31') byCik.set(fact.cik, [fact])
  return byCik
}

const sourceOf = (url, quote, fetchedAt, filing) => ({ authority: 'SEC EDGAR', url, page: filing, quote, fetchedAt })

function itemFor(family, company, facts, submissions, fetchedAt) {
  const entity = { name: submissions.name, ticker: company.ticker, cik: company.cik }
  const subUrl = edgar.submissionsUrl(company.cik)
  switch (family) {
    case 'us_revenue': {
      const values = [...new Set(facts.map(f => f.val))]
      const largest = facts.reduce((a, b) => (b.val > a.val ? b : a))
      if (largest.val < MIN_REVENUE || largest.val > MAX_REVENUE) return null
      const quote = facts.map(f => `${f.tag} ${f.start}..${f.end} = ${f.val} USD (accn ${f.accn})`).join('; ')
      return { entity, key: { value: values, tolerance: 0.02, unit: 'USD' },
        source: sourceOf(edgar.frameUrl(largest.tag, 'CY2024'), quote, fetchedAt, edgar.filingUrl(company.cik, largest.accn)) }
    }
    case 'us_assets': {
      if (!facts.length) return null
      const values = [...new Set(facts.map(f => f.val))]
      const quote = facts.map(f => `Assets at ${f.end} = ${f.val} USD (accn ${f.accn})`).join('; ')
      return { entity, key: { value: values, tolerance: 0.02, unit: 'USD' },
        source: sourceOf(edgar.assetsFrameUrl, quote, fetchedAt, edgar.filingUrl(company.cik, facts[0].accn)) }
    }
    case 'us_state': {
      const code = submissions.stateOfIncorporation
      if (!INCORPORATION_PLACES[code]) return null
      return { entity, key: { value: code, aliases: INCORPORATION_PLACES[code] },
        source: sourceOf(subUrl, `stateOfIncorporation = ${code} (${submissions.stateOfIncorporationDescription})`, fetchedAt) }
    }
    case 'us_fye_month': {
      const month = Number(String(submissions.fiscalYearEnd ?? '').slice(0, 2))
      // 52/53-week years (fiscalYearEnd such as 0102 or 1228) have no single month an answer must name.
      if (!month || month === 12 || !MONTH_ENDS.has(String(submissions.fiscalYearEnd))) return null
      return { entity, key: { value: month }, source: sourceOf(subUrl, `fiscalYearEnd = ${submissions.fiscalYearEnd} (${MONTHS[month - 1]})`, fetchedAt) }
    }
    case 'us_yes_nasdaq': {
      const exchange = submissions.exchanges?.[submissions.tickers?.indexOf(company.ticker)] ?? company.exchange
      if (!['Nasdaq', 'NYSE'].includes(exchange)) return null
      return { entity, key: { value: exchange === 'Nasdaq' ? 'yes' : 'no' }, source: sourceOf(subUrl, `tickers ${company.ticker} → exchange ${exchange}`, fetchedAt) }
    }
    default: return null
  }
}

/** Fills the US families: revenue and state from the revenue band, fiscal-year month from non-December filers. */
/** `counts` is candidates per family for this pass; `exclude` holds the CIKs an earlier pass already used. */
export async function buildUsCandidates(fetchJson, shuffle, log, { counts, exclude = new Set() }) {
  const tickers = (await edgar.tickers(fetchJson)).filter(t => ['Nasdaq', 'NYSE'].includes(t.exchange))
  const seen = new Set()
  const companies = shuffle(tickers.filter(t => !seen.has(t.cik) && seen.add(t.cik) && /^[A-Z]{1,5}$/.test(t.ticker)))
  const revenue = await revenueByCik(fetchJson)
  const publicFloat = await publicFloatByCik(fetchJson)
  const families = Object.keys(FAMILIES).filter(f => f.startsWith('us_'))
  const wanted = Object.fromEntries(families.map(f => [f, counts[f] ?? 0]))
  const assets = await assetsByCik(fetchJson)
  const nasdaqBalance = { yes: 0, no: 0 }
  const out = []
  for (const company of companies) {
    if (!families.some(f => wanted[f] > 0)) break
    if (exclude.has(String(company.cik))) continue
    const facts = revenue.get(company.cik)
    const inBand = facts && facts.some(f => f.val >= MIN_REVENUE && f.val <= MAX_REVENUE)
    const float = publicFloat.get(company.cik)
    const smallFloat = float >= MIN_FLOAT && float <= MAX_FLOAT
    if (!inBand && (wanted.us_fye_month <= 0 || !smallFloat)) continue
    const submissions = await edgar.submissions(fetchJson, company.cik)
    if (/^(6770|6798)$/.test(String(submissions.sic))) continue
    const fetchedAt = new Date().toISOString().slice(0, 10)
    const order = inBand ? ['us_revenue', 'us_assets', 'us_state', 'us_yes_nasdaq', 'us_fye_month'] : ['us_fye_month']
    for (const family of order) {
      if (wanted[family] <= 0) continue
      const item = itemFor(family, company, family === 'us_assets' ? assets.get(company.cik) ?? [] : facts ?? [], submissions, fetchedAt)
      if (!item) continue
      if (family === 'us_yes_nasdaq') {
        if (nasdaqBalance[item.key.value] >= FAMILIES.us_yes_nasdaq.candidates / 2) continue
        nasdaqBalance[item.key.value] += 1
      }
      out.push({ family, ...item })
      wanted[family] -= 1
      break
    }
    if (out.length % 20 === 0) log(`us candidates ${out.length}`)
  }
  return out
}
