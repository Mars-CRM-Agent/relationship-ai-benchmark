/**
 * Credentials for the harness, read from the environment only:
 *   BENCH_AISA_KEY     AIsa gateway key (ChatGPT, Claude, gate models)
 *   BENCH_ARK_KEY      Volcengine Ark key (豆包)
 *   BENCH_MARS_TOKEN   Bearer token of a MarsDataAI account (Mars); BENCH_MARS_ORIGIN defaults to https://marsdata.ai
 * Keys are never printed or written to records.
 */
export function loadKeys() {
  const token = process.env.BENCH_MARS_TOKEN ?? null
  return {
    aisa: process.env.BENCH_AISA_KEY ?? null,
    ark: process.env.BENCH_ARK_KEY ?? null,
    marsOrigin: process.env.BENCH_MARS_ORIGIN ?? 'https://marsdata.ai',
    async marsToken() {
      if (!token) throw new Error('set BENCH_MARS_TOKEN to run the mars system')
      return token
    },
  }
}
