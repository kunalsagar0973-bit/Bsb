export interface SafeJsonResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
}

/**
 * Fetches JSON with a bounded timeout and content-type guard so HTML 502/503 proxy
 * pages or cold-start database hangs never throw syntax errors or spin indefinitely.
 */
export async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs = 8_000,
): Promise<SafeJsonResult<T>> {
  const controller = new AbortController();
  const externalSignal = init.signal;
  const onExternalAbort = () => controller.abort();

  if (externalSignal) {
    if (externalSignal.aborted) {
      return { ok: false, status: 0, data: null, error: 'Request aborted.' };
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return {
        ok: false,
        status: res.status,
        data: null,
        error: `Unexpected non-JSON response (HTTP ${res.status}).`,
      };
    }
    const parsed = (await res.json()) as T & { error?: string };
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data: parsed,
        error: typeof parsed?.error === 'string' ? parsed.error : `Request failed (HTTP ${res.status}).`,
      };
    }
    return { ok: true, status: res.status, data: parsed };
  } catch (err) {
    if (externalSignal?.aborted) {
      return { ok: false, status: 0, data: null, error: 'aborted' };
    }
    if ((err as Error)?.name === 'AbortError') {
      return { ok: false, status: 0, data: null, error: 'Request timed out while contacting the server.' };
    }
    return {
      ok: false,
      status: 0,
      data: null,
      error: err instanceof Error ? err.message : 'Network error.',
    };
  } finally {
    window.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}
