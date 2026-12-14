/**
 * Applies the memorization gate and freezes the final item set.
 *
 *   bun select.js --candidates <candidates.jsonl> --gate <gate-raw.jsonl> --out <data dir> [--withdrawn <data dir>/withdrawn.json]
 *
 * An item of a gated family is dropped when any gate model (search off, outside the compared systems) answers it
 * correctly. Survivors keep their shuffled build order; each family keeps `keep` items (yes/no families half yes,
 * half no); items alternate between the public and the held-out split across the whole set, so each family splits
 * within one item and the set splits exactly in half.
 */
import { parseArgs } from 'node:util'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { FAMILIES, ANSWER_SUFFIX } from './templates.js'
import { GATE_SYSTEMS } from './systems.js'
import { gradeAll } from './summarize.js'
import { readJsonl } from './run.js'

function pickFamily(familyId, pool) {
  const { keep, type } = FAMILIES[familyId]
  if (type !== 'yesno') return pool.slice(0, keep)
  const yes = pool.filter(i => i.key.value === 'yes').slice(0, keep / 2)
  const no = pool.filter(i => i.key.value === 'no').slice(0, keep / 2)
  return pool.filter(i => yes.includes(i) || no.includes(i))
}

/** `withdrawn` maps an item id to why its key could not be settled from a primary document (manual audit). */
export function selectItems(candidates, gateGraded, withdrawn = {}) {
  const knownBy = new Map()
  for (const record of gateGraded) {
    if (record.grade !== 'correct') continue
    knownBy.set(record.itemId, [...(knownBy.get(record.itemId) ?? []), record.system])
  }
  const kept = [], gatedOut = [], shortfall = {}
  for (const familyId of Object.keys(FAMILIES)) {
    const gated = FAMILIES[familyId].gate !== false
    const family = candidates.filter(i => i.family === familyId)
    const pool = (gated ? family.filter(i => !knownBy.has(i.id)) : family).filter(i => !withdrawn[i.id])
    if (gated) gatedOut.push(...family.filter(i => knownBy.has(i.id)).map(i => ({ ...i, gate: { knownBy: knownBy.get(i.id) } })))
    const picked = pickFamily(familyId, pool)
    if (picked.length < FAMILIES[familyId].keep) shortfall[familyId] = FAMILIES[familyId].keep - picked.length
    picked.forEach(item => kept.push({ ...item, split: kept.length % 2 === 0 ? 'public' : 'heldout', gate: gated ? { knownBy: [] } : { exempt: 'yes/no' } }))
  }
  return { kept, gatedOut, shortfall }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { candidates: { type: 'string' }, gate: { type: 'string' }, out: { type: 'string' }, withdrawn: { type: 'string' } } })
  if (!values.candidates || !values.gate || !values.out) throw new Error('usage: bun select.js --candidates <jsonl> --gate <gate-raw.jsonl> --out <dir>')
  const candidates = readJsonl(values.candidates)
  const gateGraded = gradeAll(candidates, readJsonl(values.gate))
  const withdrawn = values.withdrawn ? JSON.parse(readFileSync(values.withdrawn, 'utf8')) : {}
  const { kept, gatedOut, shortfall } = selectItems(candidates, gateGraded, withdrawn)
  mkdirSync(values.out, { recursive: true })
  const write = (name, rows) => writeFileSync(`${values.out}/${name}`, rows.map(r => JSON.stringify(r)).join('\n') + '\n')
  write('items.public.jsonl', kept.filter(i => i.split === 'public'))
  write('items.heldout.jsonl', kept.filter(i => i.split === 'heldout'))
  write('gated-out.jsonl', gatedOut)
  const count = (rows, field) => rows.reduce((acc, r) => ({ ...acc, [r[field]]: (acc[r[field]] ?? 0) + 1 }), {})
  const manifest = {
    track: 'background-check', version: '1.0', frozenAt: kept[0]?.frozenAt, items: kept.length,
    split: count(kept, 'split'), region: count(kept, 'region'), type: count(kept, 'type'), family: count(kept, 'family'),
    candidates: candidates.length, gatedOut: gatedOut.length, shortfall, withdrawn,
    gate: { rule: 'drop an item of a gated family when any gate model answers it correctly with web search off; yes/no families are exempt (a coin flip is not memory)',
      models: Object.values(GATE_SYSTEMS).map(s => s.model) },
    answerSuffix: ANSWER_SUFFIX,
  }
  writeFileSync(`${values.out}/manifest.json`, JSON.stringify(manifest, null, 2))
  console.log(JSON.stringify(manifest, null, 2))
}
