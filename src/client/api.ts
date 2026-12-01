let runtimeModePromise: Promise<'server' | 'browser-portable'> | null = null;

export async function detectRuntimeMode(): Promise<'server' | 'browser-portable'> {
  if (!runtimeModePromise) {
    runtimeModePromise = (async () => {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 1400);
        const res = await fetch('/api/health', { signal: ctrl.signal });
        clearTimeout(timer);
        if (res.ok) {
          const ct = res.headers.get('content-type') ?? '';
          if (ct.includes('application/json')) {
            return 'server';
          }
        }
      } catch {
        // Static hosting (GitHub Pages / Cloudflare / Vercel static): activate in-browser PostgreSQL WASM!
      }
      return 'browser-portable';
    })();
  }
  return runtimeModePromise;
}

export async function apiFetch<T = unknown>(
  path: string,
  operatorToken: string,
  options: RequestInit = {},
): Promise<T> {
  const mode = await detectRuntimeMode();
  if (mode === 'browser-portable') {
    const { handleBrowserApiRequest } = await import('./browser-runtime.js');
    return handleBrowserApiRequest<T>(path, operatorToken, options);
  }

  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'x-operator-token': operatorToken,
      ...(options.headers ?? {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `Erro HTTP ${res.status}`);
  }
  return data as T;
}
