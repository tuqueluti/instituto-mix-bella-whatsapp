type RuntimeResolution = {
  mode: 'server' | 'browser-portable';
  serverBaseUrl: string | null;
  voiceWsUrl: string | null;
};

let runtimeResolutionPromise: Promise<RuntimeResolution> | null = null;

async function probeHealthEndpoint(baseUrl: string, timeoutMs: number): Promise<{ ok: boolean; voiceGatewayPort?: number }> {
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
    // Endpoint not reachable
  }
  return { ok: false };
}

export async function resolveRuntimeBackend(): Promise<RuntimeResolution> {
  if (!runtimeResolutionPromise) {
    runtimeResolutionPromise = (async () => {
      // 1. Same-origin server (e.g. http://localhost:5173 Vite proxy)
      const sameOrigin = await probeHealthEndpoint('', 1100);
      if (sameOrigin.ok) {
        const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
        return {
          mode: 'server',
          serverBaseUrl: '',
          voiceWsUrl: `${proto}://${window.location.host}/ws/voice`,
        };
      }

      // 2. Local bridge on 127.0.0.1:3080 (allows GitHub Pages on Luti's PC to use live Aoede + Gemini 3.5 Flash Lite + STT!)
      // Note: On HTTPS pages (GitHub Pages), ws://127.0.0.1 is blocked as Mixed Content by Chromium, so keep voiceWsUrl null to route call turns cleanly over HTTP CORS!
      const localBridge = await probeHealthEndpoint('http://127.0.0.1:3080', 950);
      if (localBridge.ok) {
        const gwPort = localBridge.voiceGatewayPort ?? 3081;
        const canUseWs = window.location.protocol !== 'https:';
        return {
          mode: 'server',
          serverBaseUrl: 'http://127.0.0.1:3080',
          voiceWsUrl: canUseWs ? `ws://127.0.0.1:${gwPort}/ws/voice` : null,
        };
      }

      // 3. Pure static portable mode (PGlite WASM + pre-mastered Aoede 48kHz pack)
      return {
        mode: 'browser-portable',
        serverBaseUrl: null,
        voiceWsUrl: null,
      };
    })();
  }
  return runtimeResolutionPromise;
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
  const res = await fetch(targetUrl, {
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
