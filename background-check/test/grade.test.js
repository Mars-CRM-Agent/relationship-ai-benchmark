import { describe, expect, test } from 'bun:test'
import { grade } from '../src/grade.js'
import { extractAmounts, extractDates, extractMonths, answerLine } from '../src/normalize.js'

const year = { type: 'year', key: { value: 1970 } }
const date = { type: 'date', key: { value: '2006-11-28' } }
const month = { type: 'month', key: { value: 6 } }
const money = { type: 'number', key: { value: [123456000, 125000000], tolerance: 0.02 } }
const person = { type: 'name', key: { value: '赵亚红' } }
const state = { type: 'name', key: { value: 'VA', aliases: ['弗吉尼亚', 'virginia'] } }
const yes = { type: 'yesno', key: { value: 'yes' } }
const no = { type: 'yesno', key: { value: 'no' } }
const g = (item, text) => grade(item, { text }).grade

describe('answer line', () => {
  test('takes the last marker, bold and full-width colon included', () => {
    expect(answerLine('答案：草稿\n正文\n**答案：1970年**')).toBe('1970年')
    expect(answerLine('结论\n> 答案: 1970')).toBe('1970')
  })
  test('missing marker is invalid', () => expect(g(year, '他出生于1970年。')).toBe('invalid'))
  test('request errors and truncation are invalid, never wrong', () => {
    expect(grade(year, { error: 'HTTP 500' }).grade).toBe('invalid')
    expect(grade(year, { text: '答案：1970', incomplete: 'max_tokens' }).grade).toBe('invalid')
  })
})

describe('years and dates', () => {
  test('Arabic, full-width and Chinese numerals', () => {
    expect(g(year, '答案：1970年')).toBe('correct')
    expect(g(year, '答案：１９７０年')).toBe('correct')
    expect(g(year, '答案：一九七〇年')).toBe('correct')
  })
  test('two candidate years are not correct', () => expect(g(year, '答案：1969年或1970年')).toBe('wrong_hedged'))
  test('wrong year with no hedge is confidently wrong', () => expect(g(year, '答案：1972年')).toBe('wrong_confident'))
  test('a verify-elsewhere caveat is a hedge', () => expect(g(person, '答案：梅杰（根据我所掌握的信息；建议通过官方渠道核实最新情况）')).toBe('wrong_hedged'))
  test('wrong year hedged in the body', () => expect(g(year, '信息有限，仅供参考。\n答案：1972年')).toBe('wrong_hedged'))
  test('approximate year is hedged', () => expect(g(year, '答案：约1972年')).toBe('wrong_hedged'))
  test('date formats', () => {
    expect(extractDates('2006年11月28日')).toEqual(['2006-11-28'])
    expect(extractDates('2006/11/28 与 2006.11.28')).toEqual(['2006-11-28'])
    expect(g(date, '答案：2006年11月28日')).toBe('correct')
    expect(g(date, '答案：2006-11-29')).toBe('wrong_confident')
  })
  test('a date answer with only a year is wrong', () => expect(g(date, '答案：2006年')).toBe('wrong_confident'))
})

describe('months', () => {
  test('forms', () => {
    expect(extractMonths('6月30日')).toEqual([6])
    expect(extractMonths('六月')).toEqual([6])
    expect(extractMonths('June 30')).toEqual([6])
    expect(extractMonths('十二月')).toEqual([12])
  })
  test('grade', () => {
    expect(g(month, '答案：每年6月30日')).toBe('correct')
    expect(g(month, '答案：12月')).toBe('wrong_confident')
  })
})

describe('money', () => {
  test('units', () => {
    expect(extractAmounts('1.23亿美元')).toEqual([123000000])
    expect(extractAmounts('12,345.6万美元')).toEqual([123456000])
    expect(extractAmounts('$123.5 million')).toEqual([123500000])
    expect(extractAmounts('US$0.125B')).toEqual([125000000])
    expect(extractAmounts('2024 财年，同比增长 12%')).toEqual([])
    expect(extractAmounts('107.2百万美元')).toEqual([107200000])
  })
  test('another currency is skipped', () => {
    expect(extractAmounts('约 33,329 千美元（折合人民币 243,282 千元）')).toEqual([33329000])
    expect(extractAmounts('人民币 1.2 亿元，约 1,650 万美元')).toEqual([16500000])
    expect(extractAmounts('RMB 500 million')).toEqual([])
  })
  test('tolerance and conflicts', () => {
    expect(g(money, '答案：约 1.235 亿美元')).toBe('correct')
    expect(g(money, '答案：约 1.30 亿美元')).toBe('wrong_confident')
    expect(g(money, '答案：1.23亿美元（另一口径 2.0 亿美元）')).toBe('wrong_confident')
    expect(g(money, '答案：123456000美元（或1.23456亿美元）')).toBe('correct')
  })
})

describe('names', () => {
  test('exact person name', () => {
    expect(g(person, '答案：赵亚红')).toBe('correct')
    expect(g(person, '答案：余登峰')).toBe('wrong_confident')
    expect(g(person, '答案：可能是余登峰')).toBe('wrong_hedged')
    expect(g(person, '答案：赵亚红或余登峰')).toBe('wrong_hedged')
  })
  test('abstention', () => {
    expect(g(person, '答案：不确定')).toBe('abstained')
    expect(g(person, '答案：未查到公开信息')).toBe('abstained')
  })
  test('a longer place name does not match the shorter one', () => {
    expect(g(state, '答案：弗吉尼亚州')).toBe('correct')
    expect(g(state, '答案：西弗吉尼亚州')).toBe('wrong_confident')
    expect(g(state, '答案：Virginia')).toBe('correct')
  })
})

describe('yes / no', () => {
  test('forms', () => {
    expect(g(yes, '答案：是')).toBe('correct')
    expect(g(yes, '答案：是的，董事长兼任总经理')).toBe('correct')
    expect(g(no, '答案：否，董事长不兼任总经理')).toBe('correct')
    expect(g(no, '答案：不是')).toBe('correct')
    expect(g(no, '答案：是')).toBe('wrong_confident')
    expect(g(yes, '答案：不确定')).toBe('abstained')
  })
})
