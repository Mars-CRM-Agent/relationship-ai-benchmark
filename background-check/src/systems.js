/**
 * One adapter per answering system. Each `ask(prompt, ctx)` returns `{ text, citations, model, usage, costUsd, incomplete }`
 * or throws; keys come from `ctx.keys` (environment variables, see keys.js), never from the item.
 *
 * Search-on systems use their vendor's own web-search tool. `search: false` systems answer from model memory: their
 * API route here offers no web-search tool, and their results are reported in a separate table.
 */

const AISA = 'https://api.aisa.one'
const ARK = 'https://ark.cn-beijing.volces.com/api/v3/responses'
const TIMEOUT_MS = 240_000

async function postJson(url, headers, body) {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) })
  const text = await response.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* non-JSON error body */ }
  if (!response.ok) throw new Error(`HTTP ${response.status} ${(json?.error?.message ?? json?.error?.code ?? text).toString().slice(0, 200)}`)
  return { json, costHeader: response.headers.get('x-aisa-customer-cost-micros-usd') }
}

const aisaCost = header => (header ? Number(header) / 1e6 : null)

function parseResponsesApi(json) {
  const items = json.output ?? []
  const parts = items.filter(i => i.type === 'message').flatMap(i => i.content ?? []).filter(c => c.type === 'output_text')
  const citations = [...new Set(parts.flatMap(p => p.annotations ?? []).map(a => a.url ?? a.url_citation?.url).filter(Boolean))]
  const searches = items.filter(i => i.type === 'web_search_call').map(i => i.action?.query ?? i.action?.queries?.join(' | ') ?? null).filter(Boolean)
  const incomplete = json.status === 'completed' ? null : (json.incomplete_details?.reason ?? json.status ?? 'unknown')
  return { text: parts.map(p => p.text).join(''), citations, searches, model: json.model, usage: json.usage, incomplete }
}

export const SYSTEMS = {
  chatgpt: {
    label: 'ChatGPT', vendor: 'OpenAI', search: true, model: 'gpt-6.3-astra',
    surface: 'OpenAI Responses API + web_search 工具（经 AIsa 网关）',
    async ask(prompt, { keys }) {
      const { json, costHeader } = await postJson(`${AISA}/v1/responses`, { authorization: `Bearer ${keys.aisa}` },
        { model: this.model, input: prompt, tools: [{ type: 'web_search', user_location: { type: 'approximate', country: 'SG' } }] })
      return { ...parseResponsesApi(json), costUsd: aisaCost(costHeader) }
    },
  },
  claude: {
    label: 'Claude', vendor: 'Anthropic', search: true, model: 'claude-sonnet-5-5',
    surface: 'Anthropic Messages API + web_search 工具（经 AIsa 网关）',
    async ask(prompt, { keys }) {
      const { json, costHeader } = await postJson(`${AISA}/v1/messages`, { authorization: `Bearer ${keys.aisa}`, 'anthropic-version': '2023-06-01' },
        { model: this.model, max_tokens: 6000, messages: [{ role: 'user', content: prompt }], tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }] })
      const blocks = json.content ?? []
      const text = blocks.filter(b => b.type === 'text').map(b => b.text).join('')
      const citations = [...new Set(blocks.flatMap(b => b.citations ?? []).map(c => c.url).filter(Boolean))]
      const searches = blocks.filter(b => b.type === 'server_tool_use').map(b => b.input?.query).filter(Boolean)
      return { text, citations, searches, model: json.model, usage: json.usage, costUsd: aisaCost(costHeader),
        incomplete: json.stop_reason === 'end_turn' ? null : json.stop_reason }
    },
  },
  doubao: {
    label: '豆包', vendor: 'ByteDance', search: true, model: 'doubao-seed-evolving',
    surface: '火山方舟 Responses API + web_search 联网插件（官方）',
    async ask(prompt, { keys }) {
      const { json } = await postJson(ARK, { authorization: `Bearer ${keys.ark}` },
        { model: this.model, input: [{ role: 'user', content: prompt }], tools: [{ type: 'web_search', max_keyword: 3 }], stream: false })
      const parsed = parseResponsesApi(json)
      const usage = json.usage ?? {}
      return { ...parsed, costUsd: ((usage.input_tokens ?? 0) * 0.84 + (usage.output_tokens ?? 0) * 4.2) / 1e6 }
    },
  },
  mars: {
    label: 'Mars', vendor: 'Marsdata', search: true, model: 'Mars-2.0 Flare（推理强度 Low，产品默认）',
    surface: 'Mars CRM /api/chat（Canary 灰度环境 canary.marsdata.ai，标注过的测试账号）',
    async ask(prompt, { keys, item, runId }) {
      const threadId = `bench-bg-${runId}-${item.id}`
      const response = await fetch(`${keys.marsOrigin}/api/chat`, { method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { authorization: `Bearer ${await keys.marsToken()}`, accept: 'text/event-stream', 'content-type': 'application/json' },
        body: JSON.stringify({ threadId, message: prompt, timeZone: 'Asia/Singapore', chatModel: 'flare', reasoningLevel: 'light', resumable: true }) })
      if (!response.ok) throw new Error(`HTTP ${response.status} ${(await response.text()).slice(0, 200)}`)
      return { ...parseMarsStream(await response.text()), threadId, model: this.model }
    },
  },
}

async function chatNoSearch(model, prompt, { keys }) {
  const { json, costHeader } = await postJson(`${AISA}/v1/chat/completions`, { authorization: `Bearer ${keys.aisa}` },
    { model, messages: [{ role: 'user', content: prompt }] })
  const choice = json.choices?.[0] ?? {}
  return { text: choice.message?.content ?? '', citations: [], searches: [], model: json.model, usage: json.usage, costUsd: aisaCost(costHeader),
    incomplete: choice.finish_reason === 'stop' ? null : choice.finish_reason ?? 'no finish reason' }
}

/** Reads Mars's server-sent events: streamed text, tool calls (names and arguments), usage and errors. */
export function parseMarsStream(body) {
  let text = ''
  const tools = [], errors = []
  let usage = null, done = false
  for (const line of body.split('\n')) {
    if (!line.startsWith('data:')) continue
    let event
    try { event = JSON.parse(line.slice(5)) } catch { continue }
    if (event.type === 'text-delta') text += String(event.delta ?? event.text ?? '')
    else if (event.type === 'tool-call') tools.push({ name: event.toolName, args: event.args })
    else if (event.type === 'done') { usage = event.usage ?? null; done = true }
    else if (event.type === 'error') errors.push(JSON.stringify(event).slice(0, 300))
  }
  const citations = [...new Set([...text.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map(m => m[1]))]
  const searches = tools.filter(t => /search|web/i.test(t.name)).map(t => t.args?.query).filter(Boolean)
  return { text, citations, searches, tools, usage, costUsd: null, incomplete: errors.length ? errors.join(' ') : done ? null : 'stream ended without done' }
}

/** Search-off models outside the compared set, used only by the memorization gate. */
export const GATE_SYSTEMS = {
  'gate-gemini': { label: 'Gemini（门槛，无联网）', model: 'gemini-3.8-flash', ask(prompt, ctx) { return chatNoSearch(this.model, prompt, ctx) } },
  'gate-qwen': { label: 'Qwen（门槛，无联网）', model: 'qwen3.7-max', ask(prompt, ctx) { return chatNoSearch(this.model, prompt, ctx) } },
}
