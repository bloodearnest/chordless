export function lighthouseBudget(
  samples: (number | undefined)[],
  direction: 'min' | 'max',
  target: number
) {
  if (samples.length !== 3) throw new Error('Expected three Lighthouse runs')
  const values = samples.map(value => {
    if (value === undefined || !Number.isFinite(value))
      throw new Error('Missing Lighthouse measurement')
    return value
  })
  const median = values.toSorted((a, b) => a - b)[1]
  const missed = direction === 'min' ? median < target : median > target
  return { values, median, missed }
}
