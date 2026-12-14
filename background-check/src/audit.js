/**
 * Applies the post-run audit (`data/audit.json`): corrected keys replace the frozen key, withdrawn items leave the
 * scored set but stay in the published files. Every rate is computed over `scored`.
 */
import { existsSync, readFileSync } from 'node:fs'

export function loadAudit(file) {
  if (!file || !existsSync(file)) return { corrections: {}, withdrawn: {} }
  return JSON.parse(readFileSync(file, 'utf8'))
}

export function applyAudit(items, audit) {
  const scored = []
  const withdrawn = []
  for (const item of items) {
    if (audit.withdrawn?.[item.id]) { withdrawn.push({ ...item, withdrawnReason: audit.withdrawn[item.id] }); continue }
    const correction = audit.corrections?.[item.id]
    scored.push(correction ? { ...item, key: { ...item.key, ...correction.key }, auditCorrection: correction } : item)
  }
  return { scored, withdrawn }
}
