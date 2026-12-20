// Two consecutive scheduled medians must cross the alert threshold. A deploy,
// manual run or first scheduled run has no previous median and can only warn.
export function lighthouseBudget(
  samples: (number | undefined)[],
  previous: number | undefined,
  direction: 'min' | 'max',
  target: number,
  alert = target
) {
  if (samples.length !== 3) throw new Error('Expected three Lighthouse runs')
  const values = samples.map(value => {
    if (value === undefined || !Number.isFinite(value))
      throw new Error('Missing Lighthouse measurement')
    return value
  })
  const median = values.toSorted((a, b) => a - b)[1]
  const misses = (value: number, limit: number) =>
    direction === 'min' ? value < limit : value > limit
  const repeated =
    previous !== undefined &&
    Number.isFinite(previous) &&
    misses(previous, alert) &&
    misses(median, alert)
  const result = repeated ? 'fail' : misses(median, target) ? 'warn' : 'pass'
  return { values, median, result }
}
