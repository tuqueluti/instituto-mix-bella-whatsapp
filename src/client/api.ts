type RuntimeResolution = {
  mode: 'server' | 'browser-portable';
  serverBaseUrl: string | null;
  voiceWsUrl: string | null;
};

let runtimeResolutionPromise: Promise<RuntimeResolution> | null = null;
let lastPortableResolutionMs = 0;
let permanentPortableLock = false;

async function probeHealthEndpoint(
  baseUrl: string,
  timeoutMs: number,
): Promise<{ ok: boolean; voiceGatewayPort?: number }> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(`${baseUrl}/api/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (res.ok) {
      const ct = res.headers.get('content-type') ?? '';
      if (ct.includes('application/json')) {
        const json = (await res.json().catch(() => ({}))) as { voiceGatewayPort?: number };
        return { ok: true, voiceGatewayPort: json.voiceGatewayPort };
      }
    }
  } catch {
    // Endpoint not reachable or blocked by Chrome Local Network Access
  }
  return { ok: false };
}

export async function resolveRuntimeBackend(): Promise<RuntimeResolution> {
  if (
    runtimeResolutionPromise &&
    !permanentPortableLock &&
    lastPortableResolutionMs > 0 &&
    Date.now() - lastPortableResolutionMs > 20000
  ) {
    // Periodically re-check local bridge if previously offline (e.g. server started after page opened)
    runtimeResolutionPromise = null;
  }

  if (!runtimeResolutionPromise) {
    runtimeResolutionPromise = (async () => {
      // 1. Same-origin server (e.g. http://localhost:5173 Vite proxy)
      const sameOrigin = await probeHealthEndpoint('', 750);
      if (sameOrigin.ok) {
        lastPortableResolutionMs = 0;
        const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
        return {
          mode: 'server',
          serverBaseUrl: '',
          voiceWsUrl: `${proto}://${window.location.host}/ws/voice`,
        };
      }

      // 2. Local bridge on 127.0.0.1:3080
      const localBridge = await probeHealthEndpoint('http://127.0.0.1:3080', 550);
      if (localBridge.ok) {
        lastPortableResolutionMs = 0;
        const gwPort = localBridge.voiceGatewayPort ?? 3081;
        const canUseWs = window.location.protocol !== 'https:';
        return {
          mode: 'server',
          serverBaseUrl: 'http://127.0.0.1:3080',
          voiceWsUrl: canUseWs ? `ws://127.0.0.1:${gwPort}/ws/voice` : null,
        };
      }

      // 3. Standalone Open-Source Browser Mode (Lock-Free PGlite RAM + Real-Time SpeechRecognition + Whisper-Tiny q8)
      lastPortableResolutionMs = Date.now();
      return {
        mode: 'browser-portable',
        serverBaseUrl: null,
        voiceWsUrl: null,
      };
    })();
  }
  return runtimeResolutionPromise;
}

export function forcePortableFallbackMode(): void {
  permanentPortableLock = true;
  runtimeResolutionPromise = Promise.resolve({
    mode: 'browser-portable',
    serverBaseUrl: null,
    voiceWsUrl: null,
  });
}

export async function detectRuntimeMode(): Promise<'server' | 'browser-portable'> {
  const resolved = await resolveRuntimeBackend();
  return resolved.mode;
}

export async function apiFetch<T = unknown>(
  path: string,
  operatorToken: string,
  options: RequestInit = {},
): Promise<T> {
  const resolved = await resolveRuntimeBackend();
  if (resolved.mode === 'browser-portable' || resolved.serverBaseUrl === null) {
    const { handleBrowserApiRequest } = await import('./browser-runtime.js');
    return handleBrowserApiRequest<T>(path, operatorToken, options);
  }

  const targetUrl = `${resolved.serverBaseUrl}${path}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5500);

  try {
    const res = await fetch(targetUrl, {
      ...options,
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-operator-token': operatorToken,
        ...(options.headers ?? {}),
      },
    });
    clearTimeout(timer);

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data as { error?: string }).error ?? `Erro HTTP ${res.status}`);
    }
    return data as T;
  } catch {
    clearTimeout(timer);
    if (resolved.serverBaseUrl !== '') {
      forcePortableFallbackMode();
    }
    const { handleBrowserApiRequest } = await import('./browser-runtime.js');
    return handleBrowserApiRequest<T>(path, operatorToken, options);
  }
}
