/** Exit codes of the cognium 5 contract (contract §4.2). */
export const EXIT = {
  /** Ran; nothing at or above `--severity`. */
  ok: 0,
  /** Findings at or above `--severity`. */
  findings: 1,
  /** Usage or config error. */
  usage: 2,
  /** Analysis incomplete; only with `--fail-on-partial`. */
  partial: 3,
} as const;
