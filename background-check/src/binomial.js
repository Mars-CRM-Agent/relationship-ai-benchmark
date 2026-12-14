/**
 * Exact (Clopper-Pearson) 95% interval of a rate from its hit count and denominator; unlike the normal approximation
 * it stays valid on a denominator of a few votes.
 */

/** P(X <= k) for X ~ Binomial(n, p), summed in log space so large denominators do not underflow. */
function cdf(k, n, p) {
  if (k < 0) return 0
  if (k >= n) return 1
  if (p <= 0) return 1
  if (p >= 1) return 0
  const lp = Math.log(p), lq = Math.log(1 - p)
  let logTerm = n * lq, sum = Math.exp(logTerm)
  for (let i = 1; i <= k; i += 1) {
    logTerm += Math.log((n - i + 1) / i) + lp - lq
    sum += Math.exp(logTerm)
  }
  return Math.min(1, sum)
}

/** The p in [0, 1] where `f(p)` (monotone decreasing in p) crosses `target`, by bisection. */
function solve(f, target) {
  let lo = 0, hi = 1
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2
    if (f(mid) > target) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/** Two-sided 95% interval [lower, upper] of hits/total; null without a denominator. */
export function rateInterval(hits, total, alpha = 0.05) {
  if (!total) return null
  const k = Math.max(0, Math.min(total, Math.round(hits))), tail = alpha / 2
  // Lower: the p where P(X >= k) = tail, i.e. P(X <= k - 1) = 1 - tail.
  const lower = k === 0 ? 0 : solve(p => cdf(k - 1, total, p), 1 - tail)
  // Upper: the p where P(X <= k) = tail.
  const upper = k === total ? 1 : solve(p => cdf(k, total, p), tail)
  return [lower, upper]
}
