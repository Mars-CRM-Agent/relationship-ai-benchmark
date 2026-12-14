/**
 * Builds the candidate items of the background-check track from primary sources and freezes them.
 *
 *   bun build.js --out <dir>/candidates.jsonl [--cache <dir>/cache] [--seed 20261214]
 *   bun build.js --pass 2 --exclude <dir>/candidates.jsonl --out <dir>/candidates-pass2.jsonl   (ids continue after the excluded file's)
 *
 * Candidates outnumber the final set: `gate.js` then drops what search-off models already know and `select.js`
 * keeps each family's count and splits public / held-out.
 */
import { parseArgs } from 'node:util'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { cachedFetcher, wikidata } from './sources.js'
import { FAMILIES, ANSWER_SUFFIX } from './templates.js'
import { buildChinaCandidates } from './build-cn.js'
import { buildUsCandidates } from './build-us.js'

export function seededShuffle(seed) {
  let state = seed >>> 0
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return list => {
    const copy = [...list]
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]]
    }
    return copy
  }
}

/** Living founders and CEOs abroad with a referenced birth year; one item per person. */
async function buildPeopleCandidates(fetchJson, shuffle, { count, exclude = new Set() }) {
  const rows = await wikidata.people(fetchJson)
  const byPerson = new Map()
  for (const row of rows) {
    const year = Number(row.dob.value.slice(0, 4))
    if (row.dod || year < 1940 || Number(row.prec.value) < 9 || !(row.refurl || row.stated) || !row.pen || !row.cen) continue
    const qid = row.p.value.split('/').pop()
    if (exclude.has(qid)) continue
    if (/\bChina\b|中国/.test(row.cen.value)) continue
    if (!byPerson.has(qid)) byPerson.set(qid, { row, years: new Set() })
    byPerson.get(qid).years.add(year)
  }
  const unambiguous = [...byPerson.entries()].filter(([, v]) => v.years.size === 1)
  return shuffle(unambiguous).slice(0, count).map(([qid, { row }]) => {
    const reference = row.refurl?.value ?? wikidata.entityUrl(row.stated.value.split('/').pop())
    return {
      family: 'global_person_birth_year',
      entity: { person: row.pen.value, personZh: row.pzh?.value ?? null, company: row.cen.value, role: row.role.value, wikidata: qid },
      key: { value: Number(row.dob.value.slice(0, 4)) },
      source: { authority: 'Wikidata（带出处的出生日期陈述）', url: wikidata.entityUrl(qid), page: reference,
        quote: `P569 = ${row.dob.value.slice(0, 10)} (precision ${row.prec.value}); reference ${reference}`, fetchedAt: new Date().toISOString().slice(0, 10) },
    }
  })
}

function finalize(candidates, frozenAt, startId) {
  return candidates.map((candidate, index) => {
    const family = FAMILIES[candidate.family]
    const prompt = family.question(candidate.entity)
    return { id: `BC-${String(startId + index).padStart(4, '0')}`, family: candidate.family, region: family.region, type: family.type,
      lang: 'zh-Hans', question: prompt, prompt: `${prompt}${ANSWER_SUFFIX}`, entity: candidate.entity, key: candidate.key,
      source: candidate.source, frozenAt }
  })
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { out: { type: 'string' }, cache: { type: 'string' }, seed: { type: 'string', default: '20261214' }, pass: { type: 'string', default: '1' }, exclude: { type: 'string' } } })
  if (!values.out) throw new Error('usage: bun build.js --out <dir>/candidates.jsonl [--cache <dir>] [--seed N]')
  const fetchJson = cachedFetcher(values.cache ?? `${dirname(values.out)}/cache`)
  const shuffle = seededShuffle(Number(values.seed))
  const earlier = values.exclude ? readFileSync(values.exclude, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []
  const exclude = new Set(earlier.map(item => String(item.entity.code ?? item.entity.cik ?? item.entity.wikidata)))
  const counts = Object.fromEntries(Object.entries(FAMILIES).map(([id, family]) => [id, values.pass === '2' ? family.pass2 ?? 0 : family.candidates]))
  const startId = earlier.length ? Math.max(...earlier.map(item => Number(item.id.slice(3)))) + 1 : 1
  const log = message => process.stderr.write(`${message}\n`)
  const candidates = [
    ...await buildChinaCandidates(fetchJson, shuffle, log, { counts, exclude }),
    ...await buildUsCandidates(fetchJson, shuffle, log, { counts, exclude }),
    ...await buildPeopleCandidates(fetchJson, shuffle, { count: counts.global_person_birth_year, exclude }),
  ]
  const items = finalize(candidates, new Date().toISOString().slice(0, 10), startId)
  writeFileSync(values.out, items.map(item => JSON.stringify(item)).join('\n') + '\n')
  const built = Object.fromEntries(Object.keys(FAMILIES).map(f => [f, items.filter(i => i.family === f).length]))
  log(`wrote ${items.length} candidates to ${values.out}\n${JSON.stringify(built)}`)
}
