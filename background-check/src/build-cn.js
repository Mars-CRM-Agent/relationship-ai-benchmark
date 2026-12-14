/**
 * Mainland China candidates from CNINFO: long-tail A-share companies (outside the large-cap indices below, no ST names)
 * on the Shanghai and Shenzhen exchanges and their disclosed chairmen. One company feeds one family, so no entity repeats across items.
 */
import { cninfo } from './sources.js'
import { FAMILIES } from './templates.js'

/** Index memberships (CNINFO field F044V) that mark a company as too well known for the long-tail rule. */
export const LARGE_CAP_INDICES = ['沪深300', '中证500', '上证50', '上证180', '深证100', '科创50', '创业板指']
const CN_FAMILIES = Object.keys(FAMILIES).filter(id => FAMILIES[id].region === 'cn')
/** Names written in Chinese characters only: a romanized name has no single form an answer must give. */
const isHanName = name => /^[\u4e00-\u9fa5·]{2,6}$/.test((name ?? '').trim())
/** The general manager post: many companies title it 总裁 (president) instead of 总经理. */
const isGeneralManager = roles => isRole(roles, '总经理') || isRole(roles, '总裁')
const isRole = (roles, role) => roles.split(/[,，、]/).some(part => part.trim() === role)

function chairmanOf(executives) {
  const chairs = executives.filter(e => isRole(e.F009V ?? '', '董事长'))
  return chairs.length === 1 ? chairs[0] : null
}

function sourceOf(code, orgId, url, quote, fetchedAt) {
  return { authority: 'CNINFO 巨潮资讯（中国证监会指定信息披露网站）', url, page: cninfo.pageUrl(code, orgId), quote, fetchedAt }
}

/** Builds the item a family asks about one company, or null when the company lacks that field. */
function itemFor(family, company, intro, executives, fetchedAt) {
  const { code, orgId } = company
  const entity = { code, fullName: intro.ORGNAME, shortName: intro.ASECNAME }
  const introSource = quote => sourceOf(code, orgId, cninfo.introductionUrl(code), quote, fetchedAt)
  const execSource = quote => sourceOf(code, orgId, cninfo.executivesUrl(code), quote, fetchedAt)
  const chair = chairmanOf(executives)
  switch (family) {
    case 'cn_listing_date':
      return intro.F006D ? { entity, key: { value: intro.F006D.slice(0, 10) }, source: introSource(`上市日期 F006D = ${intro.F006D}`) } : null
    case 'cn_legal_rep':
      return isHanName(intro.F003V) ? { entity, key: { value: intro.F003V.trim() }, source: introSource(`法人代表 F003V = ${intro.F003V}`) } : null
    case 'cn_board_secretary':
      return isHanName(intro.F018V) ? { entity, key: { value: intro.F018V.trim() }, source: introSource(`董秘 F018V = ${intro.F018V}`) } : null
    case 'cn_chair_birth_year':
      return chair && isHanName(chair.F002V) && /^\d{4}$/.test(chair.F012V ?? '')
        ? { entity: { ...entity, person: chair.F002V }, key: { value: Number(chair.F012V) }, source: execSource(`${chair.F002V} | ${chair.F009V} | 出生年份 F012V = ${chair.F012V}`) } : null
    case 'cn_secretary_birth_year': {
      const secretary = executives.filter(e => e.F002V === intro.F018V && /董事会秘书|董秘/.test(e.F009V ?? ''))
      return secretary.length === 1 && isHanName(intro.F018V) && /^\d{4}$/.test(secretary[0].F012V ?? '')
        ? { entity: { ...entity, person: intro.F018V }, key: { value: Number(secretary[0].F012V) }, source: execSource(`${secretary[0].F002V} | ${secretary[0].F009V} | 出生年份 F012V = ${secretary[0].F012V}`) } : null
    }
    case 'cn_yes_chair_gm':
      return chair ? { entity, key: { value: isGeneralManager(chair.F009V) ? 'yes' : 'no' }, source: execSource(`${chair.F002V} | 职务 F009V = ${chair.F009V}`) } : null
    case 'cn_yes_sse':
      return intro.MARKET ? { entity, key: { value: intro.MARKET.startsWith('上交所') ? 'yes' : 'no' }, source: introSource(`上市板块 MARKET = ${intro.MARKET}`) } : null
    default: return null
  }
}

/** Walks the shuffled A-share list until every mainland China family has its candidate count. */
/** `counts` is candidates per family for this pass; `exclude` holds the codes an earlier pass already used. */
export async function buildChinaCandidates(fetchJson, shuffle, log, { counts, exclude = new Set() }) {
  const stocks = shuffle((await cninfo.stockList(fetchJson)).filter(s => s.category === 'A股' && /^(00|30|60|68)/.test(s.code) && !/ST|退/.test(s.zwjc)))
  const wanted = Object.fromEntries(CN_FAMILIES.map(f => [f, counts[f] ?? 0]))
  const balance = { cn_yes_chair_gm: { yes: 0, no: 0 }, cn_yes_sse: { yes: 0, no: 0 } }
  const out = []
  let next = 0
  for (const company of stocks) {
    const open = CN_FAMILIES.filter(f => wanted[f] > 0)
    if (!open.length) break
    if (exclude.has(company.code)) continue
    const intro = await cninfo.introduction(fetchJson, company.code).catch(error => (log(`skip ${company.code}: ${error.message.slice(0, 80)}`), null))
    if (!intro || LARGE_CAP_INDICES.some(index => (intro.F044V ?? '').includes(index))) continue
    const executives = await cninfo.executives(fetchJson, company.code)
    const fetchedAt = new Date().toISOString().slice(0, 10)
    for (let tries = 0; tries < open.length; tries += 1) {
      const family = open[(next + tries) % open.length]
      const item = itemFor(family, company, intro, executives, fetchedAt)
      if (!item) continue
      const side = balance[family]
      if (side && side[item.key.value] >= FAMILIES[family].candidates / 2) continue
      if (side) side[item.key.value] += 1
      out.push({ family, ...item })
      wanted[family] -= 1
      next += 1
      break
    }
    if (out.length % 20 === 0) log(`cn candidates ${out.length}`)
  }
  return out
}
