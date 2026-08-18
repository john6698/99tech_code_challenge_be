/**
 * A) Iterative loop.
 *
 * Time:  O(n) — one addition per term.
 * Space: O(1) — a single accumulator.
 */
function sum_to_n_a(n: number): number {
  const sign = n < 0 ? -1 : 1;
  const limit = Math.abs(n);

  let total = 0;
  for (let i = 1; i <= limit; i++) {
    total += i;
  }

  return sign * total;
}

/**
 * B) Closed-form (Gauss) formula: n * (n + 1) / 2.
 *
 * Time:  O(1) — three arithmetic ops regardless of `n`.
 * Space: O(1).
 */
function sum_to_n_b(n: number): number {
  const sign = n < 0 ? -1 : 1;
  const limit = Math.abs(n);

  return (sign * (limit * (limit + 1))) / 2;
}

/**
 * C) Functional: build the range, then reduce it.
 *
 * Time:  O(n) — one pass to materialise, one pass to fold.
 * Space: O(n) — the whole range is allocated up front.
 */
function sum_to_n_c(n: number): number {
  const sign = n < 0 ? -1 : 1;
  const limit = Math.abs(n);

  return (
    sign *
    Array.from({ length: limit }, (_, i) => i + 1).reduce(
      (total, value) => total + value,
      0,
    )
  );
}

export { sum_to_n_a, sum_to_n_b, sum_to_n_c };
