// Supplied by Web Test Runner. The query string takes precedence for a single replay.
declare const __MODEL_SEED__: string | null

export function modelParams(seed: number, runs = 40) {
  const page = new URLSearchParams(window.location.search)
  return {
    numRuns: Number(page.get('runs') ?? runs),
    seed: Number(page.get('seed') ?? __MODEL_SEED__ ?? seed),
  }
}
