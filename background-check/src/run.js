/**
 * Asks every selected system every item and appends one raw record per (item, system) to `--out`.
 * All systems get an item at the same moment; `--concurrency` items run side by side. A rerun with the same `--out`
 * skips pairs that already have an answer and retries the ones that failed.
 *
 *   bun run.js --items <items.jsonl> --systems mars,chatgpt,claude,doubao --out <raw.jsonl>
 *              [--run-id 20261214] [--concurrency 3] [--ids BC-0001,BC-0002] [--limit 20]
 */
import { parseArgs } from 'node:util'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { SYSTEMS, GATE_SYSTEMS } from './systems.js'
import { loadKeys } from './keys.js'

export const readJsonl = file => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [])

async function askOnce(systemId, system, item, ctx) {
  const startedAt = new Date().toISOString()
  const started = performance.now()
  const base = { runId: ctx.runId, itemId: item.id, system: systemId, label: system.label, vendor: system.vendor ?? null,
    surface: system.surface ?? 'AIsa Chat Completions, search off', search: system.search ?? false, modelRequested: system.model, startedAt }
  for (let attempt = 1; ; attempt += 1) {
    try {
      const answer = await system.ask(item.prompt, { ...ctx, item })
      return { ...base, ...answer, modelReturned: answer.model ?? null, model: undefined, error: null, attempt,
        ms: Math.round(performance.now() - started), finishedAt: new Date().toISOString() }
    } catch (error) {
      const retryable = /HTTP (429|5\d\d)|timeout|fetch failed|ECONN|socket/i.test(String(error?.message ?? error))
      if (attempt < 3 && retryable) { await new Promise(resolve => setTimeout(resolve, 5000 * attempt)); continue }
      return { ...base, text: null, error: String(error?.message ?? error).slice(0, 300), attempt,
        ms: Math.round(performance.now() - started), finishedAt: new Date().toISOString() }
    }
  }
}

export async function runAll({ items, systemIds, out, runId, concurrency, log }) {
  const registry = { ...SYSTEMS, ...GATE_SYSTEMS }
  // A stream the harness itself cut (a restart) is retried; any other answer, complete or not, is kept.
  const done = new Set(readJsonl(out).filter(r => !r.error && !/client_disconnected/.test(r.incomplete ?? '')).map(r => `${r.itemId}|${r.system}`))
  const ctx = { keys: loadKeys({ holder: `bench-bg-${runId}` }), runId }
  const queue = items.filter(item => systemIds.some(id => !done.has(`${item.id}|${id}`)))
  let finished = 0
  async function worker() {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const pending = systemIds.filter(id => !done.has(`${item.id}|${id}`))
      const records = await Promise.all(pending.map(id => askOnce(id, registry[id], item, ctx)))
      for (const record of records) appendFileSync(out, `${JSON.stringify(record)}\n`)
      finished += 1
      const failed = records.filter(r => r.error).map(r => `${r.system}: ${r.error.slice(0, 60)}`)
      log(`${finished} ${item.id} ${records.map(r => `${r.system} ${(r.ms / 1000).toFixed(0)}s`).join(', ')}${failed.length ? ` | errors ${failed.join('; ')}` : ''}`)
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { items: { type: 'string' }, systems: { type: 'string' }, out: { type: 'string' },
    'run-id': { type: 'string' }, concurrency: { type: 'string', default: '3' }, ids: { type: 'string' }, limit: { type: 'string' } } })
  if (!values.items || !values.systems || !values.out) throw new Error('usage: bun run.js --items <jsonl> --systems a,b --out <raw.jsonl> [--run-id id]')
  let items = readJsonl(values.items)
  if (values.ids) { const ids = new Set(values.ids.split(',')); items = items.filter(i => ids.has(i.id)) }
  if (values.limit) items = items.slice(0, Number(values.limit))
  const systemIds = values.systems.split(',')
  const unknown = systemIds.filter(id => !SYSTEMS[id] && !GATE_SYSTEMS[id])
  if (unknown.length) throw new Error(`unknown systems: ${unknown.join(', ')}`)
  const runId = values['run-id'] ?? new Date().toISOString().slice(0, 10).replaceAll('-', '')
  await runAll({ items, systemIds, out: values.out, runId, concurrency: Number(values.concurrency), log: m => process.stderr.write(`${m}\n`) })
}
