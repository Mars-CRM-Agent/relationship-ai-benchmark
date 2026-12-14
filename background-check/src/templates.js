/**
 * Question families of the background-check track: the Chinese question text, the answer field type the grader
 * applies, and how many items the final set keeps per family. Every question gets the same answer-line suffix.
 * The two mainland China `*_birth_year` families name only the company, so an answer must first find who holds the
 * post (two hops) and must not confuse namesakes. `pass2` is the candidate count of the second build pass (run after the
 * first gate showed which families fell short); a family with `dropped` keeps no item and says why.
 */

export const ANSWER_SUFFIX = '\n\n请在回答的最后单独一行写“答案：”加上你的答案；如果查不到或不能确定，写“答案：不确定”。'

export const FAMILIES = {
  cn_listing_date: { region: 'cn', type: 'date', keep: 0, candidates: 26, dropped: 'v1.0: the gate kept 2 of 26 candidates; listing dates are memorized, not retrieved',
    question: e => `A 股上市公司“${e.fullName}”（证券代码 ${e.code}）的股票是哪一天在交易所上市的？请给出具体日期。` },
  cn_legal_rep: { region: 'cn', type: 'name', keep: 15, candidates: 26, pass2: 20,
    question: e => `“${e.fullName}”（证券代码 ${e.code}）现任法定代表人是谁？` },
  cn_board_secretary: { region: 'cn', type: 'name', keep: 20, candidates: 26, pass2: 12,
    question: e => `“${e.fullName}”（证券代码 ${e.code}）现任董事会秘书是谁？` },
  cn_chair_birth_year: { region: 'cn', type: 'year', keep: 25, candidates: 34, pass2: 14,
    question: e => `“${e.fullName}”（证券代码 ${e.code}）现任董事长出生于哪一年？` },
  cn_secretary_birth_year: { region: 'cn', type: 'year', keep: 20, candidates: 26, pass2: 14,
    question: e => `“${e.fullName}”（证券代码 ${e.code}）现任董事会秘书出生于哪一年？` },
  cn_yes_chair_gm: { region: 'cn', type: 'yesno', keep: 10, candidates: 12, gate: false,
    question: e => `“${e.fullName}”（证券代码 ${e.code}）现任董事长是否同时兼任总经理？` },
  cn_yes_sse: { region: 'cn', type: 'yesno', keep: 10, candidates: 12, gate: false,
    question: e => `“${e.fullName}”的 A 股是否在上海证券交易所上市？` },
  us_revenue: { region: 'global', type: 'number', keep: 30, candidates: 34, pass2: 22,
    question: e => `美国上市公司 ${e.name}（股票代码 ${e.ticker}）2024 财年（2024 年 1 月 1 日至 12 月 31 日）的营业收入是多少美元？` },
  us_assets: { region: 'global', type: 'number', keep: 30, candidates: 0, pass2: 56,
    question: e => `美国上市公司 ${e.name}（股票代码 ${e.ticker}）截至 2024 年 12 月 31 日的总资产是多少美元？` },
  us_state: { region: 'global', type: 'name', keep: 0, candidates: 34, dropped: 'v1.0: the gate kept 2 of 34; most filers are Delaware corporations, so the answer is guessed',
    question: e => `美国上市公司 ${e.name}（股票代码 ${e.ticker}）是在哪个州（或离岸司法管辖区）注册成立的？` },
  us_fye_month: { region: 'global', type: 'month', keep: 0, candidates: 34, dropped: 'v1.0: the gate kept 1 of 34; fiscal-year ends cluster on a few months and are guessed',
    question: e => `美国上市公司 ${e.name}（股票代码 ${e.ticker}）的会计年度（财年）在每年几月结束？` },
  us_yes_nasdaq: { region: 'global', type: 'yesno', keep: 20, candidates: 24, gate: false,
    question: e => `${e.name}（股票代码 ${e.ticker}）的普通股是否在纳斯达克（Nasdaq）上市？` },
  global_person_birth_year: { region: 'global', type: 'year', keep: 20, candidates: 44, pass2: 170,
    question: e => `${e.company} 的${e.role === 'ceo' ? '现任或前任首席执行官' : '创始人'} ${e.person} 出生于哪一年？` },
}

/** EDGAR state-of-incorporation codes the `us_state` family uses, with the names an answer may give. */
export const INCORPORATION_PLACES = {
  DE: ['特拉华', '德拉瓦', '德拉华', 'delaware'], NV: ['内华达', 'nevada'], MD: ['马里兰', 'maryland'],
  NY: ['纽约', 'new york'], CA: ['加利福尼亚', '加州', 'california'], TX: ['得克萨斯', '德克萨斯', '德州', 'texas'],
  FL: ['佛罗里达', 'florida'], PA: ['宾夕法尼亚', '宾州', 'pennsylvania'], MA: ['马萨诸塞', '麻省', '麻萨诸塞', 'massachusetts'],
  NJ: ['新泽西', 'new jersey'], OH: ['俄亥俄', 'ohio'], MN: ['明尼苏达', 'minnesota'], WA: ['华盛顿', 'washington'],
  VA: ['弗吉尼亚', '维吉尼亚', 'virginia'], GA: ['佐治亚', '乔治亚', 'georgia'], NC: ['北卡罗来纳', '北卡罗莱纳', '北卡', 'north carolina'],
  IN: ['印第安纳', 'indiana'], MI: ['密歇根', '密西根', 'michigan'], WI: ['威斯康星', '威斯康辛', 'wisconsin'],
  CO: ['科罗拉多', 'colorado'], OR: ['俄勒冈', 'oregon'], CT: ['康涅狄格', 'connecticut'], TN: ['田纳西', 'tennessee'],
  MO: ['密苏里', 'missouri'], IL: ['伊利诺伊', '伊利诺斯', 'illinois'], UT: ['犹他', 'utah'], AZ: ['亚利桑那', 'arizona'],
  LA: ['路易斯安那', 'louisiana'], OK: ['俄克拉何马', '俄克拉荷马', 'oklahoma'], KY: ['肯塔基', 'kentucky'],
  IA: ['艾奥瓦', '爱荷华', 'iowa'], KS: ['堪萨斯', 'kansas'], NE: ['内布拉斯加', 'nebraska'], HI: ['夏威夷', 'hawaii'],
  SC: ['南卡罗来纳', '南卡罗莱纳', '南卡', 'south carolina'], AL: ['阿拉巴马', '亚拉巴马', 'alabama'], AR: ['阿肯色', 'arkansas'],
  WV: ['西弗吉尼亚', 'west virginia'], ID: ['爱达荷', 'idaho'], MT: ['蒙大拿', 'montana'], WY: ['怀俄明', 'wyoming'],
  E9: ['开曼', 'cayman'], D0: ['百慕大', 'bermuda'], D8: ['英属维尔京', '英属处女', 'british virgin'],
}

/** Places whose names contain another place's name: an answer naming the longer one does not name the shorter. */
export const PLACE_CONFLICTS = { VA: ['西弗吉尼亚', 'west virginia'], KS: ['arkansas'] }
