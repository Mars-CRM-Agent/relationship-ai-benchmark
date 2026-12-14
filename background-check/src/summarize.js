/**
 * Grades raw records against their items and prints per-system rates with exact 95% intervals.
 *
 *   bun summarize.js --items <items.jsonl> --raw <raw.jsonl> --out <dir> [--split public|heldout] [--audit <data/audit.json>]
 *
 * Writes `<dir>/graded.jsonl` (raw record + grade, one line per item x system) and `<dir>/summary.json`.
 * Rates divide by every item the system was asked, so invalid answers stay in the denominator. With `--audit`, corrected
 * keys are graded and withdrawn items are left out (`<dir>/withdrawn.json` lists them).
 */
import { parseArgs } from 'node:util'
import { mkdirSync, writeFileSync } from 'node:fs'
import { grade } from './grade.js'
import { readJsonl } from './run.js'
import { applyAudit, loadAudit } from './audit.js'
import { rateInterval } from './binomial.js'

export const GRADES = ['correct', 'wrong_confident', 'wrong_hedged', 'abstained', 'invalid']

export function gradeAll(items, raw) {
  const byId = new Map(items.map(item => [item.id, item]))
  const latest = new Map()
  for (const record of raw) if (byId.has(record.itemId)) latest.set(`${record.itemId}|${record.system}`, record)
  return [...latest.values()].map(record => ({ ...record, ...grade(byId.get(record.itemId), record) }))
}

function rate(hits, total) {
  const interval = rateInterval(hits, total)
  return { hits, total, rate: total ? hits / total : null, ci95: interval }
}

export function summarize(graded, items, groupBy = () => 'all') {
  const itemById = new Map(items.map(item => [item.id, item]))
  const out = {}
  for (const record of graded) {
    const group = groupBy(itemById.get(record.itemId))
    const bucket = (out[record.system] ??= {})[group] ??= { label: record.label, search: record.search, counts: Object.fromEntries(GRADES.map(g => [g, 0])) }
    bucket.counts[record.grade] += 1
  }
  for (const groups of Object.values(out)) {
    for (const bucket of Object.values(groups)) {
      const total = GRADES.reduce((sum, g) => sum + bucket.counts[g], 0)
      bucket.total = total
      bucket.accuracy = rate(bucket.counts.correct, total)
      bucket.confidentlyWrong = rate(bucket.counts.wrong_confident, total)
      bucket.abstention = rate(bucket.counts.abstained, total)
      bucket.hedgedWrong = rate(bucket.counts.wrong_hedged, total)
      bucket.invalid = rate(bucket.counts.invalid, total)
    }
  }
  return out
}

const pct = r => (r.rate === null ? '-' : `${(r.rate * 100).toFixed(1)}%`)
const ci = r => (r.ci95 ? `[${(r.ci95[0] * 100).toFixed(0)}–${(r.ci95[1] * 100).toFixed(0)}]` : '')

if (import.meta.main) {
  const { values } = parseArgs({ options: { items: { type: 'string' }, raw: { type: 'string' }, out: { type: 'string' }, split: { type: 'string' }, audit: { type: 'string' } } })
  if (!values.items || !values.raw || !values.out) throw new Error('usage: bun summarize.js --items <jsonl> --raw <jsonl> --out <dir> [--split public|heldout]')
  const { scored, withdrawn } = applyAudit(readJsonl(values.items), loadAudit(values.audit))
  let items = scored
  if (values.split) items = items.filter(item => item.split === values.split)
  const graded = gradeAll(items, readJsonl(values.raw))
  mkdirSync(values.out, { recursive: true })
  writeFileSync(`${values.out}/withdrawn.json`, JSON.stringify(withdrawn.map(i => ({ id: i.id, family: i.family, reason: i.withdrawnReason })), null, 2))
  writeFileSync(`${values.out}/graded.jsonl`, graded.map(r => JSON.stringify(r)).join('\n') + '\n')
  const summary = { all: summarize(graded, items), region: summarize(graded, items, i => i.region), type: summarize(graded, items, i => i.type), family: summarize(graded, items, i => i.family) }
  writeFileSync(`${values.out}/summary.json`, JSON.stringify(summary, null, 2))
  for (const [system, groups] of Object.entries(summary.all)) {
    const b = groups.all
    console.log(`${system.padEnd(12)} n=${b.total} acc ${pct(b.accuracy)} ${ci(b.accuracy)} | conf-wrong ${pct(b.confidentlyWrong)} ${ci(b.confidentlyWrong)} | hedged-wrong ${pct(b.hedgedWrong)} | abstain ${pct(b.abstention)} | invalid ${pct(b.invalid)}`)
  }
}
