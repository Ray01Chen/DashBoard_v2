/** Authentication stays in backend environment variables. Errors and status
 * expose presence only, never the header value or a fragment of a token.
 */
export function mesHeaders(env = process.env) {
  let value;
  try {
    value = JSON.parse(env.MES_HEADERS_JSON || '{}');
  } catch {
    throw new Error('MES_HEADERS_JSON must be a JSON object of header strings');
  }
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.values(value).some((item) => typeof item !== 'string')
  )
    throw new Error('MES_HEADERS_JSON must be a JSON object of header strings');
  try {
    const result = new Headers(value);
    if (env.MES_AUTHORIZATION?.trim())
      result.set('Authorization', env.MES_AUTHORIZATION.trim());
    return Object.fromEntries(result);
  } catch {
    throw new Error('Invalid MES authentication header format');
  }
}

export function mesAuthentication(headers, env) {
  env ??= headers === undefined ? process.env : {};
  const normalized = new Headers(headers ?? mesHeaders(env));
  const keys = ['MES_OAUTH_TOKEN_URL', 'MES_OAUTH_CLIENT_ID', 'MES_OAUTH_CLIENT_SECRET'];
  const oauth = keys.some((key) => !!env[key]?.trim());
  const missing = oauth ? keys.filter((key) => !env[key]?.trim()) : [];
  return {
    configured: oauth ? missing.length === 0 : [...normalized.keys()].length > 0,
    authorizationPresent: normalized.has('authorization'),
    mode: oauth ? 'oauth2' : normalized.has('authorization') ? 'header' : 'none',
    missing,
  };
}

export class MesAuthError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MesAuthError';
    this.permanent = true;
  }
}

export function createMesAuthorization({
  env = process.env,
  headers = mesHeaders(env),
  fetcher = fetch,
  now = Date.now,
  signal,
} = {}) {
  const base = new Headers(headers);
  const status = mesAuthentication(headers, env);
  let token,
    refreshAt = 0,
    pending,
    lastError,
    retryAfter = 0;
  let endpoint;
  if (status.mode === 'oauth2' && status.configured) {
    if ((env.MES_OAUTH_GRANT_TYPE || 'client_credentials') !== 'client_credentials')
      throw new MesAuthError('MES OAuth grant type must be client_credentials');
    try {
      endpoint = new URL(env.MES_OAUTH_TOKEN_URL);
      if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password)
        throw new Error();
    } catch {
      throw new MesAuthError('MES OAuth token URL must use HTTPS');
    }
    if (
      !['client_secret_basic', 'client_secret_post'].includes(
        env.MES_OAUTH_CLIENT_AUTH || 'client_secret_basic',
      )
    )
      throw new MesAuthError('MES OAuth client authentication method is invalid');
  }
  const encode = (value) => new URLSearchParams({ v: value }).toString().slice(2);
  async function acquire() {
    if (!status.configured) throw new MesAuthError('MES OAuth credentials missing');
    const requestedAt = now();
    const form = new URLSearchParams({ grant_type: 'client_credentials' });
    if (env.MES_OAUTH_SCOPE?.trim()) form.set('scope', env.MES_OAUTH_SCOPE.trim());
    const requestHeaders = {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    };
    if ((env.MES_OAUTH_CLIENT_AUTH || 'client_secret_basic') === 'client_secret_post') {
      form.set('client_id', env.MES_OAUTH_CLIENT_ID.trim());
      form.set('client_secret', env.MES_OAUTH_CLIENT_SECRET);
    } else
      requestHeaders.Authorization =
        'Basic ' +
        Buffer.from(
          `${encode(env.MES_OAUTH_CLIENT_ID.trim())}:${encode(env.MES_OAUTH_CLIENT_SECRET)}`,
        ).toString('base64');
    let response;
    try {
      response = await fetcher(endpoint, {
        method: 'POST',
        headers: requestHeaders,
        body: form.toString(),
        redirect: 'error',
        signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(20000)]),
      });
    } catch {
      throw new MesAuthError('MES OAuth token request failed');
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new MesAuthError(`MES OAuth token HTTP ${response.status}`);
    }
    let payload;
    try {
      const parts = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 1024 * 1024) throw new Error();
        parts.push(chunk);
      }
      payload = JSON.parse(Buffer.concat(parts).toString('utf8'));
    } catch {
      throw new MesAuthError('MES OAuth invalid token response');
    }
    if (
      typeof payload?.access_token !== 'string' ||
      !payload.access_token ||
      /\s/.test(payload.access_token) ||
      !/^bearer$/i.test(payload.token_type || '')
    )
      throw new MesAuthError('MES OAuth invalid token response');
    let expiresAt;
    if (
      (typeof payload.expires_in === 'number' || typeof payload.expires_in === 'string') &&
      Number.isFinite(Number(payload.expires_in)) &&
      Number(payload.expires_in) > 0
    )
      expiresAt = requestedAt + Number(payload.expires_in) * 1000;
    // JWT expiry is a cache hint from the token endpoint, not signature validation.
    try {
      const claims = JSON.parse(
        Buffer.from(payload.access_token.split('.')[1], 'base64url').toString('utf8'),
      );
      if (Number.isFinite(claims.exp))
        expiresAt = Math.min(expiresAt ?? Infinity, claims.exp * 1000);
    } catch {}
    if (!Number.isFinite(expiresAt) || expiresAt <= now())
      throw new MesAuthError('MES OAuth token expiry is invalid');
    token = payload.access_token;
    refreshAt = expiresAt - Math.min(60000, (expiresAt - requestedAt) / 10);
    lastError = null;
    retryAfter = 0;
    return token;
  }
  async function accessToken() {
    if (token && now() < refreshAt) return token;
    if (pending) return pending;
    if (lastError && now() < retryAfter) throw lastError;
    pending = acquire()
      .catch((error) => {
        token = null;
        lastError =
          error instanceof MesAuthError
            ? error
            : new MesAuthError('MES OAuth token request failed');
        retryAfter = now() + 30000;
        throw lastError;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  }
  return {
    renewable: status.mode === 'oauth2',
    status,
    async headers() {
      const result = new Headers(base);
      if (status.mode === 'oauth2')
        result.set('Authorization', 'Bearer ' + (await accessToken()));
      return Object.fromEntries(result);
    },
    invalidate(rejectedAuthorization) {
      // A late 401 for an older token must not evict an already refreshed token.
      if (token && rejectedAuthorization === `Bearer ${token}`) {
        token = null;
        refreshAt = 0;
      }
    },
    rejected(rejectedAuthorization) {
      if (token && rejectedAuthorization === `Bearer ${token}`) {
        token = null;
        refreshAt = 0;
        lastError = new MesAuthError('MES OAuth access token rejected');
        retryAfter = now() + 30000;
      }
    },
  };
}
