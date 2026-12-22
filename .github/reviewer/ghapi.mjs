/**
 * The retry policy for the reviewer's GitHub reads, apart from `review.mjs` so a test can import it.
 *
 * A failed read is not a judgement. Without a retry, one dropped connection inside the read of the
 * head's checks threw out of a top-level await and landed as a red `review` check, which from the
 * pull request looks exactly like a reviewer that deliberately withheld approval. This retries the
 * reads that are safe to repeat and, when the network is still gone, ends in a named
 * `ApiUnreachable` the caller can refuse on: never a stack trace, and never an approval.
 *
 * The transient predicates are `model.mjs`'s, imported rather than re-declared: two copies would
 * drift, and the one that drifts is the one nobody is testing.
 */
import { transientFetchError, transientHttpStatus } from './model.mjs';

/** The network, not the answer: the request never produced a status we could judge. */
export class ApiUnreachable extends Error {
  constructor(message, { attempts = 1 } = {}) {
    super(message);
    this.name = 'ApiUnreachable';
    this.attempts = attempts;
  }
}

/** `GH_FETCH_ATTEMPTS`: a positive integer, else 4. `NaN` would skip the loop entirely. */
export const ghAttempts = (raw) => {
  const n = Number(raw);
  return raw !== undefined && raw !== '' && Number.isInteger(n) && n >= 1 ? n : 4;
};

/** `GH_FETCH_BACKOFF_MS`: a positive number, else 2000 (2s + 4s + 6s against a 30-minute job). */
export const ghBackoffMs = (raw) => {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 2000;
};

/**
 * One GitHub request, retried while it is both transient and safe to repeat.
 *
 * `retry` is the caller's statement that repeating the request is harmless — in `review.mjs` it is
 * exactly "the method is GET". A POST is never repeated: `fetch failed` can mean the request was
 * delivered and the ANSWER was lost, and a repeated POST to `/pulls/N/reviews` would post a second
 * review. An unrepeatable failure still ends in `ApiUnreachable`, just without a second attempt.
 *
 * Returns the Response, ok or not: judging a status is the caller's job, and the only statuses
 * handled here are the ones worth another attempt (429 and 5xx).
 *
 * Every side effect is an argument, so the test drives it with a stub and never sleeps or dials.
 *
 * @returns {Promise<Response>}
 */
export const ghRequest = async ({
  url, init, fetch, sleep, warn = () => {}, attempts = 4, backoffMs = 2000, retry = false,
}) => {
  const label = `${init?.method || 'GET'} ${url}`;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let res;
    try {
      res = await fetch(url, init);
    } catch (e) {
      const msg = e?.message ?? e;
      if (!transientFetchError(e)) throw e;          // a bug here is not an outage; let it surface
      if (retry && attempt < attempts) {
        warn(`GitHub ${label} failed on attempt ${attempt}/${attempts}: ${msg}; retrying`);
        await sleep(backoffMs * attempt);
        continue;
      }
      throw new ApiUnreachable(`${label}: ${msg}`, { attempts: attempt });
    }
    if (res.ok || !transientHttpStatus(res.status)) return res;
    if (retry && attempt < attempts) {
      warn(`GitHub ${label} answered ${res.status} on attempt ${attempt}/${attempts}; retrying`);
      await sleep(backoffMs * attempt);
      continue;
    }
    // A sustained 502/429 is the same thing as a refused connection: no answer we may judge on.
    throw new ApiUnreachable(`${label}: HTTP ${res.status}`, { attempts: attempt });
  }
  /* c8 ignore next */
  throw new ApiUnreachable(`${label}: retries exhausted`, { attempts });
};
