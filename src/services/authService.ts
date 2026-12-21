export const ADMIN_TOKEN_KEY = 'masjid_admin_token';

// Keep auth token strictly in memory (HttpOnly cookies handle reload persistence).
let inMemoryAdminToken = '';

export interface LoginDiagnosticEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'success' | 'warn' | 'error';
  stage: string;
  message: string;
  meta?: Record<string, string | number | boolean | null | undefined>;
}

export interface AuthUrlInfo {
  baseUrl: string;
  source: 'APP_URL' | 'window.location.origin' | 'relative';
  rawConfiguredUrl: string;
  pageOrigin: string;
  pageProtocol: string;
  mixedContentUpgraded: boolean;
  isSameOrigin: boolean;
}

export interface SessionStatus {
  authenticated: boolean;
  username?: string;
  email?: string;
  role?: string;
  needsSetup?: boolean;
  persistentStorage?: boolean;
  storageDialect?: 'postgres' | 'sqlite';
  sessionSecretConfigured?: boolean;
  envAdminConfigured?: boolean;
}

export interface LoginResult {
  ok: boolean;
  status: number;
  username?: string;
  email?: string;
  role?: string;
  token?: string;
  persistentStorage?: boolean;
  error?: string;
}

export function clearLegacyStoredTokens(): void {
  try {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // Ignore storage access restrictions
  }
}

export function getStoredAdminToken(): string {
  return inMemoryAdminToken;
}

export function setStoredAdminToken(token: string): boolean {
  inMemoryAdminToken = token || '';
  clearLegacyStoredTokens();
  return true;
}

export function getAuthUrlInfo(): AuthUrlInfo {
  const pageOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const pageProtocol = typeof window !== 'undefined' ? window.location.protocol : 'https:';
  const rawConfiguredUrl = (
    import.meta.env.VITE_APP_URL ||
    import.meta.env.APP_URL ||
    ''
  ).trim();

  if (pageOrigin) {
    return {
      baseUrl: pageOrigin.replace(/\/+$/, ''),
      source: 'window.location.origin',
      rawConfiguredUrl,
      pageOrigin,
      pageProtocol,
      mixedContentUpgraded: false,
      isSameOrigin: true,
    };
  }

  if (rawConfiguredUrl && rawConfiguredUrl !== 'MY_APP_URL') {
    try {
      const hasProtocol = /^https?:\/\//i.test(rawConfiguredUrl);
      const withProtocol = hasProtocol
        ? rawConfiguredUrl
        : `${pageProtocol === 'http:' && /^(localhost|127\.0\.0\.1)/i.test(rawConfiguredUrl) ? 'http://' : 'https://'}${rawConfiguredUrl}`;
      const parsed = new URL(withProtocol);
      let mixedContentUpgraded = false;

      if (
        pageProtocol === 'https:' &&
        parsed.protocol === 'http:' &&
        parsed.hostname !== 'localhost' &&
        parsed.hostname !== '127.0.0.1'
      ) {
        parsed.protocol = 'https:';
        mixedContentUpgraded = true;
      }

      const cleanPath = parsed.pathname.replace(/\/+$/, '');
      const baseUrl = `${parsed.origin}${cleanPath === '/' ? '' : cleanPath}`;

      return {
        baseUrl,
        source: 'APP_URL',
        rawConfiguredUrl,
        pageOrigin,
        pageProtocol,
        mixedContentUpgraded,
        isSameOrigin: !pageOrigin || parsed.origin === pageOrigin,
      };
    } catch {
      // Fall through to relative if APP_URL is malformed
    }
  }

  return {
    baseUrl: '',
    source: 'relative',
    rawConfiguredUrl,
    pageOrigin,
    pageProtocol,
    mixedContentUpgraded: false,
    isSameOrigin: true,
  };
}

export function resolveAuthApiUrl(endpointPath: string): string {
  const normalizedPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  const { baseUrl } = getAuthUrlInfo();
  if (!baseUrl) return normalizedPath;
  return `${baseUrl}${normalizedPath}`;
}

export function createDiagnosticEntry(
  level: LoginDiagnosticEntry['level'],
  stage: string,
  message: string,
  meta?: LoginDiagnosticEntry['meta'],
): LoginDiagnosticEntry {
  const entry: LoginDiagnosticEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    level,
    stage,
    message,
    meta,
  };

  const consolePayload = meta ? { stage, message, ...meta } : { stage, message };
  if (level === 'error') {
    console.error('[AdminAuth]', consolePayload);
  } else if (level === 'warn') {
    console.warn('[AdminAuth]', consolePayload);
  } else {
    console.info('[AdminAuth]', consolePayload);
  }

  return entry;
}

export async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const url = /^https?:\/\//i.test(path) ? path : resolveAuthApiUrl(path);
  const token = getStoredAdminToken();
  const headers = new Headers(init.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  return fetch(url, {
    ...init,
    headers,
    credentials: 'include',
    cache: 'no-store',
  });
}

export async function checkAdminSession(
  onLog?: (entry: LoginDiagnosticEntry) => void,
): Promise<SessionStatus> {
  clearLegacyStoredTokens();
  const urlInfo = getAuthUrlInfo();
  const targetUrl = resolveAuthApiUrl('/api/admin/session');
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

  onLog?.(
    createDiagnosticEntry('info', 'SESSION_CHECK', 'Checking existing administrator session', {
      targetUrl,
      urlSource: urlInfo.source,
      pageOrigin: urlInfo.pageOrigin,
      hasMemoryToken: Boolean(getStoredAdminToken()),
    }),
  );

  try {
    const res = await adminFetch(targetUrl);
    const durationMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs,
    );
    const data = (await res.json()) as SessionStatus;
    onLog?.(
      createDiagnosticEntry(
        data.authenticated ? 'success' : 'info',
        'SESSION_RESULT',
        data.authenticated
          ? `Active session verified (${data.username || 'admin'})`
          : 'No active administrator session',
        {
          status: res.status,
          durationMs,
          authenticated: Boolean(data.authenticated),
          persistentStorage: data.persistentStorage,
          storageDialect: data.storageDialect,
        },
      ),
    );
    return data;
  } catch (err) {
    const durationMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs,
    );
    onLog?.(
      createDiagnosticEntry('warn', 'SESSION_ERROR', 'Unable to verify existing session', {
        targetUrl,
        durationMs,
        error: (err as Error).message || 'Unknown error',
        online: typeof navigator !== 'undefined' ? navigator.onLine : true,
      }),
    );
    return { authenticated: false };
  }
}

export async function loginAdmin(params: {
  username: string;
  password: string;
  onLog?: (entry: LoginDiagnosticEntry) => void;
}): Promise<LoginResult> {
  const { username, password, onLog } = params;
  const cleanIdentifier = username.trim();
  const urlInfo = getAuthUrlInfo();
  const targetUrl = resolveAuthApiUrl('/api/admin/login');
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

  onLog?.(
    createDiagnosticEntry('info', 'URL_RESOLVED', 'Resolved absolute authentication endpoint', {
      targetUrl,
      urlSource: urlInfo.source,
      pageOrigin: urlInfo.pageOrigin,
      isSameOrigin: urlInfo.isSameOrigin,
    }),
  );

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    onLog?.(
      createDiagnosticEntry('error', 'OFFLINE', 'Browser reports device is offline', {
        online: false,
      }),
    );
    return {
      ok: false,
      status: 0,
      error: 'Your device appears to be offline. Please check your internet connection and retry.',
    };
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 15000);

  onLog?.(
    createDiagnosticEntry('info', 'REQUEST_START', 'Sending POST login request', {
      method: 'POST',
      targetUrl,
      credentials: 'include',
      identifier: cleanIdentifier,
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    }),
  );

  try {
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
      body: JSON.stringify({ username: cleanIdentifier, password }),
    });

    const durationMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs,
    );
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();

    onLog?.(
      createDiagnosticEntry(
        res.ok ? 'info' : 'warn',
        'RESPONSE_RECEIVED',
        `Received HTTP ${res.status} ${res.statusText || ''}`.trim(),
        {
          status: res.status,
          contentType: contentType || '(none)',
          bodyBytes: text.length,
          durationMs,
        },
      ),
    );

    let json: Record<string, unknown> = {};
    try {
      json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      onLog?.(
        createDiagnosticEntry(
          'error',
          'PARSE_ERROR',
          'Response was not valid JSON (possible gateway or proxy HTML page)',
          {
            status: res.status,
            contentType,
            snippet: text.slice(0, 140),
          },
        ),
      );
      return {
        ok: false,
        status: res.status,
        error: `Server returned status ${res.status} (${contentType || 'non-JSON response'}).`,
      };
    }

    if (!res.ok) {
      const serverErr =
        typeof json.error === 'string' && json.error
          ? json.error
          : `Authentication failed (Status ${res.status})`;
      const logLevel: LoginDiagnosticEntry['level'] =
        res.status >= 400 && res.status < 500 ? 'warn' : 'error';
      onLog?.(
        createDiagnosticEntry(logLevel, 'AUTH_REJECTED', serverErr, {
          status: res.status,
          durationMs,
        }),
      );
      return {
        ok: false,
        status: res.status,
        error: serverErr,
      };
    }

    const token = typeof json.token === 'string' ? json.token : '';
    const resolvedUsername =
      typeof json.username === 'string' && json.username ? json.username : cleanIdentifier;
    const resolvedEmail = typeof json.email === 'string' ? json.email : '';
    const role = typeof json.role === 'string' ? json.role : 'administrator';
    const persistentStorage = Boolean(json.persistentStorage);

    if (token) {
      setStoredAdminToken(token);
    }

    onLog?.(
      createDiagnosticEntry('success', 'LOGIN_SUCCESS', 'Administrator authenticated successfully', {
        username: resolvedUsername,
        role,
        hasToken: Boolean(token),
        persistentStorage,
        durationMs,
      }),
    );

    return {
      ok: true,
      status: res.status,
      username: resolvedUsername,
      email: resolvedEmail,
      role,
      token,
      persistentStorage,
    };
  } catch (err) {
    const durationMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs,
    );
    const errorObj = err as Error;
    const isAbort = errorObj?.name === 'AbortError';
    const message = isAbort
      ? 'Login request timed out after 15 seconds on current connection'
      : errorObj?.message || 'Fetch network failure';

    onLog?.(
      createDiagnosticEntry('error', isAbort ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR', message, {
        targetUrl,
        errorName: errorObj?.name || 'Error',
        durationMs,
        online: typeof navigator !== 'undefined' ? navigator.onLine : true,
        isSameOrigin: urlInfo.isSameOrigin,
        pageProtocol: urlInfo.pageProtocol,
      }),
    );

    return {
      ok: false,
      status: 0,
      error: isAbort
        ? 'Connection timed out while signing in. Please check your mobile data or Wi-Fi and try again.'
        : `Network error while connecting to ${urlInfo.baseUrl || '/api/admin/login'} (${message}).`,
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function setupInitialAdmin(params: {
  username: string;
  email: string;
  password: string;
  onLog?: (entry: LoginDiagnosticEntry) => void;
}): Promise<LoginResult> {
  const { username, email, password, onLog } = params;
  const targetUrl = resolveAuthApiUrl('/api/admin/setup');

  try {
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'include',
      cache: 'no-store',
      body: JSON.stringify({
        username: username.trim(),
        email: email.trim(),
        password,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const serverErr =
        typeof json.error === 'string' && json.error
          ? json.error
          : `Setup failed (Status ${res.status})`;
      const logLevel: LoginDiagnosticEntry['level'] =
        res.status >= 400 && res.status < 500 ? 'warn' : 'error';
      onLog?.(createDiagnosticEntry(logLevel, 'SETUP_REJECTED', serverErr, { status: res.status }));
      return { ok: false, status: res.status, error: serverErr };
    }

    const token = typeof json.token === 'string' ? json.token : '';
    if (token) setStoredAdminToken(token);

    return {
      ok: true,
      status: res.status,
      username: typeof json.username === 'string' ? json.username : username.trim(),
      email: typeof json.email === 'string' ? json.email : email.trim(),
      role: typeof json.role === 'string' ? json.role : 'administrator',
      token,
      persistentStorage: Boolean(json.persistentStorage),
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: (err as Error).message || 'Network error during initial setup',
    };
  }
}

export async function logoutAdmin(): Promise<void> {
  try {
    await adminFetch('/api/admin/logout', { method: 'POST' });
  } finally {
    setStoredAdminToken('');
  }
}
