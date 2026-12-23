import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mesHeaders, mesAuthentication, createMesAuthorization } from '../mes-auth.mjs';

test('MES authorization reuses the complete Postman value, including its scheme', () => {
  const authorization = 'Bearer test-token-for-request-verification';
  const headers = mesHeaders({
    MES_AUTHORIZATION: authorization,
    MES_HEADERS_JSON: '{"Accept":"application/json"}',
  });
  assert.equal(headers.authorization, authorization);
  assert.equal(headers.accept, 'application/json');
  assert.deepEqual(mesAuthentication(headers), {
    configured: true,
    authorizationPresent: true,
    mode: 'header',
    missing: [],
  });
  assert.ok(!JSON.stringify(mesAuthentication(headers)).includes(authorization));
});

test('legacy JSON Authorization is retained case-insensitively; explicit env value takes precedence', () => {
  const fromJson = mesHeaders({
    MES_HEADERS_JSON: '{"AUTHORIZATION":"Bearer old-test-token","Cookie":"route=test"}',
  });
  assert.equal(fromJson.authorization, 'Bearer old-test-token');
  assert.equal(fromJson.cookie, 'route=test');
  const overridden = mesHeaders({
    MES_HEADERS_JSON: '{"AUTHORIZATION":"Bearer old-test-token"}',
    MES_AUTHORIZATION: 'Bearer new-test-token',
  });
  assert.equal(overridden.authorization, 'Bearer new-test-token');
  assert.equal(Object.keys(overridden).filter((key) => key === 'authorization').length, 1);
});

test('missing and malformed credentials never expose their values in errors or status', () => {
  assert.deepEqual(mesAuthentication(mesHeaders({})), {
    configured: false,
    authorizationPresent: false,
    mode: 'none',
    missing: [],
  });
  for (const env of [
    { MES_HEADERS_JSON: 'secret-invalid-json' },
    { MES_HEADERS_JSON: '{"Authorization":{"secret":"value"}}' },
    { MES_AUTHORIZATION: 'Bearer secret\r\nInjected: value' },
  ]) {
    assert.throws(
      () => mesHeaders(env),
      (error) => !error.message.includes('secret'),
    );
  }
});

const oauthEnv = {
  MES_OAUTH_TOKEN_URL: 'https://oauth.example.test/token',
  MES_OAUTH_CLIENT_ID: 'test-client',
  MES_OAUTH_CLIENT_SECRET: 'test-secret',
  MES_OAUTH_SCOPE: 'default',
};

test('OAuth obtains one token for concurrent requests, caches it and renews before expiry', async () => {
  let requests = 0,
    clock = 100000;
  const provider = createMesAuthorization({
    env: oauthEnv,
    now: () => clock,
    fetcher: async (url, init) => {
      requests++;
      assert.equal(url.href, oauthEnv.MES_OAUTH_TOKEN_URL);
      assert.equal(init.method, 'POST');
      assert.equal(init.redirect, 'error');
      assert.equal(
        new Headers(init.headers).get('Authorization'),
        'Basic ' + Buffer.from('test-client:test-secret').toString('base64'),
      );
      assert.equal(new URLSearchParams(init.body).get('grant_type'), 'client_credentials');
      assert.equal(new URLSearchParams(init.body).get('scope'), 'default');
      await new Promise((resolve) => setTimeout(resolve, 5));
      return Response.json({
        access_token: 'opaque-token-' + requests,
        token_type: 'Bearer',
        expires_in: 3600,
      });
    },
  });
  const headers = await Promise.all([
    provider.headers(),
    provider.headers(),
    provider.headers(),
  ]);
  assert.equal(requests, 1);
  assert.ok(headers.every((value) => value.authorization === 'Bearer opaque-token-1'));
  clock += 3539000;
  assert.equal((await provider.headers()).authorization, 'Bearer opaque-token-1');
  assert.equal(requests, 1);
  clock += 1000;
  assert.equal((await provider.headers()).authorization, 'Bearer opaque-token-2');
  assert.equal(requests, 2);
  assert.deepEqual(provider.status, {
    configured: true,
    authorizationPresent: false,
    mode: 'oauth2',
    missing: [],
  });
});

test('OAuth supports body client authentication and correctly encodes Basic credentials', async () => {
  const special = {
    ...oauthEnv,
    MES_OAUTH_CLIENT_ID: 'client:a+b',
    MES_OAUTH_CLIENT_SECRET: 'secret& +:',
  };
  const run = async (env) => {
    const provider = createMesAuthorization({
      env,
      fetcher: async (url, init) => {
        const body = new URLSearchParams(init.body),
          header = new Headers(init.headers).get('authorization');
        if (env.MES_OAUTH_CLIENT_AUTH === 'client_secret_post') {
          assert.equal(header, null);
          assert.equal(body.get('client_id'), special.MES_OAUTH_CLIENT_ID);
          assert.equal(body.get('client_secret'), special.MES_OAUTH_CLIENT_SECRET);
        } else {
          assert.equal(
            Buffer.from(header.slice(6), 'base64').toString(),
            'client%3Aa%2Bb:secret%26+%2B%3A',
          );
          assert.equal(body.has('client_secret'), false);
        }
        return Response.json({
          access_token: 'test-token',
          token_type: 'bearer',
          expires_in: '3600',
        });
      },
    });
    await provider.headers();
  };
  await run(special);
  await run({ ...special, MES_OAUTH_CLIENT_AUTH: 'client_secret_post' });
});

test('concurrent 401 refreshes share a new token and a late old 401 cannot discard it', async () => {
  let requests = 0;
  const provider = createMesAuthorization({
    env: oauthEnv,
    fetcher: async () =>
      Response.json({
        access_token: 'token-' + ++requests,
        token_type: 'Bearer',
        expires_in: 3600,
      }),
  });
  const old = await provider.headers();
  provider.invalidate(old.authorization);
  const fresh = await Promise.all([provider.headers(), provider.headers()]);
  assert.equal(requests, 2);
  assert.ok(fresh.every((value) => value.authorization === 'Bearer token-2'));
  provider.invalidate(old.authorization);
  assert.equal((await provider.headers()).authorization, 'Bearer token-2');
  assert.equal(requests, 2);
});

test('OAuth missing credentials, invalid responses and token endpoint errors do not leak secrets or storm', async () => {
  const incomplete = { ...oauthEnv, MES_OAUTH_CLIENT_SECRET: '' };
  const missing = createMesAuthorization({
    env: incomplete,
    fetcher: () => {
      throw new Error('must not call');
    },
  });
  await assert.rejects(() => missing.headers(), /credentials missing/);
  assert.deepEqual(missing.status.missing, ['MES_OAUTH_CLIENT_SECRET']);
  let requests = 0;
  const rejected = createMesAuthorization({
    env: oauthEnv,
    fetcher: async () => {
      requests++;
      return Response.json(
        { error: 'invalid_client', description: 'test-secret' },
        { status: 401 },
      );
    },
  });
  for (const result of await Promise.allSettled([
    rejected.headers(),
    rejected.headers(),
    rejected.headers(),
  ])) {
    assert.equal(result.status, 'rejected');
    assert.match(result.reason.message, /MES OAuth token HTTP 401/);
    assert.ok(!result.reason.message.includes('test-secret'));
  }
  await assert.rejects(() => rejected.headers(), /MES OAuth token HTTP 401/);
  assert.equal(requests, 1);
  for (const payload of [
    { access_token: 'token', token_type: 'Bearer', expires_in: 0 },
    { access_token: 'token', token_type: 'Bearer' },
    { access_token: 'token', token_type: 'Other', expires_in: 3600 },
  ]) {
    const provider = createMesAuthorization({
      env: oauthEnv,
      fetcher: async () => Response.json(payload),
    });
    await assert.rejects(() => provider.headers(), /MES OAuth/);
  }
  assert.throws(
    () =>
      createMesAuthorization({
        env: { ...oauthEnv, MES_OAUTH_TOKEN_URL: 'http://example.com/token' },
      }),
    /HTTPS/,
  );
});
