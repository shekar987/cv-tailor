// Measure the same input three times. Exceptions and assertions always propagate.
export function bestOfThree(run: () => unknown, now = () => performance.now()) {
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const start = now();
    run();
    best = Math.min(best, now() - start);
  }
  return best;
}

export async function bestOfThreeAsync(run: () => unknown, now = () => performance.now()) {
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const start = now();
    await run();
    best = Math.min(best, now() - start);
  }
  return best;
}
