/**
 * Primary-source fetchers of the background-check dataset: CNINFO (巨潮资讯, the CSRC-designated disclosure site)
 * for mainland China listed companies and their disclosed officers, SEC EDGAR for US listed companies, and
 * Wikidata (through QLever) for referenced birth dates of listed-company founders and CEOs abroad.
 * Every response is cached under `<cacheDir>` so a rebuild reads the same bytes it froze.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const UA = 'MarsBenchmark/1.0 (https://marsdata.ai/benchmarks) bun'
const SEC_UA = 'MarsBenchmark research bench@example.org'
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

export function cachedFetcher(cacheDir) {
  mkdirSync(cacheDir, { recursive: true })
  return async function fetchJson(url, { userAgent = UA, delayMs = 250, accept = 'application/json' } = {}) {
    const file = `${cacheDir}/${createHash('sha1').update(url).digest('hex')}.json`
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')).body
    for (let attempt = 1; ; attempt += 1) {
      const response = await fetch(url, { headers: { 'user-agent': userAgent, accept } })
      const text = await response.text()
      if (response.ok && /^[[{]/.test(text.trim())) {
        const body = JSON.parse(text)
        writeFileSync(file, JSON.stringify({ url, fetchedAt: new Date().toISOString(), body }))
        await sleep(delayMs)
        return body
      }
      if (attempt >= 3) throw new Error(`${url}: HTTP ${response.status} ${text.slice(0, 120)}`)
      await sleep(2000 * attempt)
    }
  }
}

export const cninfo = {
  stockList: fetchJson => fetchJson('https://www.cninfo.com.cn/new/data/szse_stock.json').then(body => body.stockList),
  introduction: async (fetchJson, code) =>
    (await fetchJson(`https://www.cninfo.com.cn/data20/companyOverview/getCompanyIntroduction?scode=${code}`)).data?.records?.[0]?.basicInformation?.[0] ?? null,
  executives: async (fetchJson, code) =>
    (await fetchJson(`https://www.cninfo.com.cn/data20/companyOverview/getCompanyExecutives?scode=${code}`)).data?.records ?? [],
  introductionUrl: code => `https://www.cninfo.com.cn/data20/companyOverview/getCompanyIntroduction?scode=${code}`,
  executivesUrl: code => `https://www.cninfo.com.cn/data20/companyOverview/getCompanyExecutives?scode=${code}`,
  pageUrl: (code, orgId) => `https://www.cninfo.com.cn/new/disclosure/stock?stockCode=${code}&orgId=${orgId}#companyProfile`,
}

const cik10 = cik => String(cik).padStart(10, '0')
export const edgar = {
  tickers: async fetchJson => (await fetchJson('https://www.sec.gov/files/company_tickers_exchange.json', { userAgent: SEC_UA, delayMs: 150 })).data
    .map(([cik, name, ticker, exchange]) => ({ cik, name, ticker, exchange })),
  revenueFrame: async (fetchJson, tag, period) => (await fetchJson(`https://data.sec.gov/api/xbrl/frames/us-gaap/${tag}/USD/${period}.json`, { userAgent: SEC_UA, delayMs: 150 })).data,
  floatFrame: async (fetchJson, period) => (await fetchJson(`https://data.sec.gov/api/xbrl/frames/dei/EntityPublicFloat/USD/${period}.json`, { userAgent: SEC_UA, delayMs: 150 })).data,
  assetsFrame: async fetchJson => (await fetchJson('https://data.sec.gov/api/xbrl/frames/us-gaap/Assets/USD/CY2024Q4I.json', { userAgent: SEC_UA, delayMs: 150 })).data,
  assetsFrameUrl: 'https://data.sec.gov/api/xbrl/frames/us-gaap/Assets/USD/CY2024Q4I.json',
  frameUrl: (tag, period) => `https://data.sec.gov/api/xbrl/frames/us-gaap/${tag}/USD/${period}.json`,
  submissions: (fetchJson, cik) => fetchJson(`https://data.sec.gov/submissions/CIK${cik10(cik)}.json`, { userAgent: SEC_UA, delayMs: 150 }),
  submissionsUrl: cik => `https://data.sec.gov/submissions/CIK${cik10(cik)}.json`,
  filingUrl: (cik, accession) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replaceAll('-', '')}/`,
}

const WIKIDATA_PREFIXES = `PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX p: <http://www.wikidata.org/prop/> PREFIX psv: <http://www.wikidata.org/prop/statement/value/>
PREFIX pr: <http://www.wikidata.org/prop/reference/> PREFIX prov: <http://www.w3.org/ns/prov#>
PREFIX wikibase: <http://wikiba.se/ontology#> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>`

/** Living founders and CEOs of companies listed on NYSE, Nasdaq, LSE, HKEX, SGX or Euronext, with at most 15 sitelinks
 *  and a birth date whose statement carries a reference URL or a "stated in" source (Wikipedia imports excluded). */
export const WIKIDATA_PEOPLE_QUERY = `${WIKIDATA_PREFIXES}
SELECT ?p ?c ?ex ?role ?dob ?prec ?links ?refurl ?stated ?pen ?pzh ?cen ?czh ?dod WHERE {
  VALUES ?ex { wd:Q13677 wd:Q82059 wd:Q171240 wd:Q496672 wd:Q1406044 wd:Q217475 }
  ?c wdt:P414 ?ex .
  { ?c wdt:P169 ?p . BIND("ceo" AS ?role) } UNION { ?c wdt:P112 ?p . BIND("founder" AS ?role) }
  ?p wdt:P31 wd:Q5 . ?p wikibase:sitelinks ?links . FILTER(?links <= 15)
  ?p p:P569 ?st . ?st psv:P569 ?tv . ?tv wikibase:timeValue ?dob . ?tv wikibase:timePrecision ?prec .
  ?st prov:wasDerivedFrom ?ref .
  OPTIONAL { ?ref pr:P854 ?refurl } OPTIONAL { ?ref pr:P248 ?stated }
  OPTIONAL { ?p rdfs:label ?pen . FILTER(LANG(?pen) = "en") } OPTIONAL { ?p rdfs:label ?pzh . FILTER(LANG(?pzh) = "zh") }
  OPTIONAL { ?c rdfs:label ?cen . FILTER(LANG(?cen) = "en") } OPTIONAL { ?c rdfs:label ?czh . FILTER(LANG(?czh) = "zh") }
  OPTIONAL { ?p wdt:P570 ?dod }
}`

export const wikidata = {
  people: async fetchJson => (await fetchJson(`https://qlever.dev/api/wikidata?query=${encodeURIComponent(WIKIDATA_PEOPLE_QUERY)}`, { delayMs: 0, accept: 'application/sparql-results+json' })).results.bindings,
  entityUrl: qid => `https://www.wikidata.org/wiki/${qid}`,
}
