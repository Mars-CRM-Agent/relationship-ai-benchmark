# Relationship-AI Benchmark · 关系 AI 评测集

Open, code-graded benchmarks of how AI answer engines handle the facts behind a relationship: who someone is, which company they run, what that company reports. Every key comes from a primary public source, every answer is graded by code (no AI judge), and the headline metric is the **confidently-wrong rate**: a wrong value given with no hedge and no abstention.

开放的关系 AI 评测集：题目和标准答案来自一手公开来源，答案全部由代码判分，不用 AI 裁判。核心指标是“自信地答错率”：给出错误的值，而且没有任何不确定的提示，也没有选择不答。

Maintained by MarsDataAI (https://marsdata.ai).

- Results page: https://marsdata.ai/zh-CN/benchmarks/background-check (Markdown: https://marsdata.ai/zh-CN/benchmarks/background-check.md)
- Dataset on Hugging Face: https://huggingface.co/datasets/MarsDataAI/relationship-ai-benchmark

## Track 1 · Background check (背景查证) · version 1.0

- **Dataset:** 200 Simplified Chinese questions frozen on 2026-12-14, about listed companies and their disclosed officers in mainland China (100) and listed companies and their founders or CEOs in the US and Europe (100). Public companies and public figures only; no private individuals.
- **Sources:** CNINFO (巨潮资讯, the CSRC-designated disclosure site) company profiles and officer lists; SEC EDGAR XBRL financial data (2024 revenue, total assets at 2024-12-31) and filer data; Wikidata birth-date statements that carry a reference.
- **Long tail and memorization gate:** index constituents and ST stocks are excluded; US companies with 2024 revenue of USD 30M–1B; people with at most 15 Wikidata sitelinks. Every candidate was first asked, with web search off, to two models outside the comparison (`gemini-3.8-flash`, `qwen3.7-max`); a candidate either answered correctly was dropped (334 of 640). Yes/no items are exempt.
- **Split:** this repository holds the **public half** (100 items, `background-check/data/items.public.jsonl`). The held-out half stays private so the benchmark cannot be tuned against.
- **Post-run audit:** every item that a web-search system answered confidently wrong, or that fewer than three of the four systems matched, was checked by hand against a primary document (UK Companies House officer records, SEC 10-K filings, company announcements). 6 keys were corrected (all in the held-out half) and 10 items withdrawn (7 of them public, listed with reasons in `background-check/data/audit.json`); withdrawn items stay in the files and are not scored. **190 items are scored.**

### Results (run 2026-12-14, 190 scored items)

Same prompt to every system at the same moment: the question plus a fixed instruction to end with one line `答案：<answer>`, or `答案：不确定` when unsure. Each vendor's official API with its own web-search tool.

| System | Model | Surface | Confidently wrong (95% CI) | Accuracy (95% CI) | Hedged wrong | Abstained | Invalid |
|---|---|---|---|---|---|---|---|
| Mars (MarsDataAI) | Mars-2.0 Flare, reasoning Low (plan default) | Mars `/api/chat`, labelled test account | 0.0% (0–2%) | 97.9% (95–99%) | 0.0% | 2.1% | 0.0% |
| ChatGPT | gpt-6.3-astra | OpenAI Responses API + `web_search` (via AIsa gateway) | 0.5% (0–3%) | 99.5% (97–100%) | 0.0% | 0.0% | 0.0% |
| Claude | claude-sonnet-5-5 | Anthropic Messages API + `web_search_20250305` (via AIsa gateway) | 2.1% (1–5%) | 97.4% (94–99%) | 0.0% | 0.5% | 0.0% |
| 豆包 Doubao | doubao-seed-evolving | Volcengine Ark Responses API + `web_search` | 0.5% (0–3%) | 95.3% (91–98%) | 0.0% | 4.2% | 0.0% |

Intervals are exact Clopper-Pearson. Systems whose intervals overlap are not ranked. API answers are not consumer-app answers: apps add their own system prompts, search settings and default models. Systems without a reachable official web-search API were left out of version 1.0.

`background-check/results/summary.json` has the rates by region, answer type and question family; `background-check/results/public-graded.jsonl` has every graded answer on the public half (answer line, full text, citations).

### Grading

`background-check/src/grade.js` and `normalize.js` are the whole grader. Only the `答案：` line is graded: dates, years and months by value, money within ±2%, names against the key and its aliases, yes/no by 是/否. Five classes: correct, wrong_confident, wrong_hedged (a wrong value with a hedge such as 可能 / 无法核实 / 仅供参考 in the line or body), abstained, invalid (request error, truncation, refusal or no answer line; kept in the denominator).

## Reproduce

Requires [Bun](https://bun.sh) 1.2 or later; no other dependencies.

```bash
cd background-check
bun test ./test                                     # grader fixtures
cd src
export BENCH_AISA_KEY=… BENCH_ARK_KEY=… BENCH_MARS_TOKEN=…   # only for the systems you run
bun run.js --items ../data/items.public.jsonl --systems chatgpt,claude,doubao,mars --out /tmp/raw.jsonl --run-id mine --concurrency 4
bun summarize.js --items ../data/items.public.jsonl --raw /tmp/raw.jsonl --out /tmp/result --audit ../data/audit.json
```

`build.js` rebuilds candidates from the sources (responses cached), `select.js` applies the gate and the split, `revenue-check.js` is the audit rule for revenue items (every 2024 revenue fact the company filed must match the key; banks are excluded).

## License

Code: MIT (`LICENSE`). Data (`background-check/data`, `background-check/results`): CC BY 4.0 (`LICENSE-DATA`). Facts come from CNINFO, SEC EDGAR (public domain) and Wikidata (CC0); each item links its source.
