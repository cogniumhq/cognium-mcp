/**
 * The one model call, with its retry policy, apart from `review.mjs` so a test can import it.
 *
 * Every side effect comes in as an argument (`fetch`, `sleep`, `onUnreachable`, `fail`, `warn`):
 * `model.test.mjs` drives it with a stubbed `fetch`. A test that re-declared these helpers instead
 * would pass whatever `review.mjs` did.
 */

/** Fetch threw before any HTTP status: `fetch failed`, DNS, a reset connection. */
export const transientFetchError = (err) => {
  const msg = String(err?.message ?? err ?? '');
  return /timeout|ENOTFOUND|ECONNRESET|ETIMEDOUT|ECONNREFUSED|fetch failed|EAI_AGAIN/i.test(msg);
};

/**
 * Our own `AbortSignal.timeout` fired: the model hung for the whole budget. Still an outage, but
 * not retried: four long hangs plus backoff would outlast the job, and a job killed before
 * `onUnreachable` runs leaves a stale CHANGES_REQUESTED behind.
 */
const modelTimedOut = (err) => err?.name === 'TimeoutError' || err?.name === 'AbortError';

export const transientHttpStatus = (status) => status === 429 || (typeof status === 'number' && status >= 500);

/** `MODEL_FETCH_ATTEMPTS`: a positive integer, else 4. `NaN` would skip the loop and the outage notice. */
export const modelAttempts = (raw) => {
  const n = Number(raw);
  return raw !== undefined && raw !== '' && Number.isInteger(n) && n >= 1 ? n : 4;
};

/** `MODEL_FETCH_BACKOFF_MS`: a positive number, else 4000. */
export const modelBackoffMs = (raw) => {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 4000;
};

/**
 * POST the payload to an OpenAI-shaped `/v1/chat/completions` endpoint, retrying a transient
 * failure before declaring an outage. Returns the ok response. Otherwise ends in `onUnreachable`
 * (transient: the outage path dismisses stale bot blocks) or `fail` (anything else, such as a 401
 * from a wrong key); both exit in `review.mjs`.
 */
export const callModel = async ({
  endpoint, key, payload, timeoutMs, attempts, backoffMs,
  fetch, sleep, onUnreachable, fail, warn,
}) => {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      const msg = e?.message ?? e;
      if (modelTimedOut(e)) return await onUnreachable(`\`${endpoint}\`: ${msg}`);
      if (transientFetchError(e) && attempt < attempts) {
        warn(`model fetch failed on attempt ${attempt}/${attempts}: ${msg}`);
        await sleep(backoffMs * attempt);
        continue;
      }
      if (transientFetchError(e)) return await onUnreachable(`\`${endpoint}\`: ${msg}`);
      return fail(`model request failed: ${msg}`);
    }
    if (res.ok) return res;
    const tail = (await res.text()).slice(0, 400);
    if (transientHttpStatus(res.status) && attempt < attempts) {
      warn(`model HTTP ${res.status} on attempt ${attempt}/${attempts}; retrying`);
      await sleep(backoffMs * attempt);
      continue;
    }
    if (transientHttpStatus(res.status)) return await onUnreachable(`\`${endpoint}\` answered ${res.status}: ${tail}`);
    return fail(`${endpoint} answered ${res.status}: ${tail}`);
  }
  return fail('model call exhausted retries');
};

/**
 * The answer of one call, as `{ text, usage }`, from a JSON reply or a stream of events.
 *
 * A stream is asked for because node's fetch gives up when no header has come after 300 s, and a
 * reasoning model can think for longer. A stream that stops before the model said it had finished
 * throws: half a review starts with a whole verdict line, and must not be read as one.
 */
export const readAnswer = async (res) => {
  if (!/text\/event-stream/i.test(res.headers.get('content-type') ?? '')) {
    const body = await res.json();
    return { text: body?.choices?.[0]?.message?.content ?? '', usage: body?.usage };
  }
  const decoder = new TextDecoder();
  let pending = '', text = '', usage, finish;
  const line = (l) => {
    const data = /^data:\s*(.*)$/.exec(l.trimEnd())?.[1];
    if (!data || data === '[DONE]') return;
    const e = JSON.parse(data);
    if (e.error) throw new Error(`the stream carried an error: ${JSON.stringify(e.error).slice(0, 300)}`);
    usage = e.usage ?? usage;
    text += e.choices?.[0]?.delta?.content ?? '';
    finish = e.choices?.[0]?.finish_reason ?? finish;
  };
  for await (const chunk of res.body) {
    pending += decoder.decode(chunk, { stream: true });
    const lines = pending.split('\n');
    pending = lines.pop();
    lines.forEach(line);
  }
  if (pending) line(pending);
  if (finish !== 'stop') throw new Error(`the answer is not complete (finish_reason: ${finish ?? 'none'})`);
  return { text, usage };
};
