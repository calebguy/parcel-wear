import { test, expect } from '@playwright/test';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
const origin = 'http://127.0.0.1:5174';
// A reused dev server retains rate limits between runs; give this worker its own test IP.
const testIp = `2001:db8::${crypto.randomUUID().slice(0, 4)}:${crypto.randomUUID().slice(0, 4)}`;
test.use({ extraHTTPHeaders: { 'cf-connecting-ip': testIp } });

test('rejects an untrusted origin before accepting a sign-in', async ({ request }) => {
  const response = await request.post('/api/auth/challenge', {
    headers: { origin: 'https://untrusted.example' },
    data: { address: privateKeyToAccount(generatePrivateKey()).address },
  });
  expect(response.status()).toBe(403);
});
test('requires a session to save artwork', async ({ request }) => {
  const response = await request.post('/api/designs', {
    headers: { origin, 'content-type': 'image/png' },
    data: Buffer.from('not an image'),
  });
  expect(response.status()).toBe(401);
});
test('signs in, rejects nonce replay, and invalidates the session on logout', async ({
  request,
}) => {
  const account = privateKeyToAccount(generatePrivateKey());
  const challenge = await request.post('/api/auth/challenge', {
    headers: { origin },
    data: { address: account.address },
  });
  const { nonce, message } = await challenge.json();
  const signature = await account.signMessage({ message });
  const verified = await request.post('/api/auth/verify', {
    headers: { origin },
    data: { nonce, signature },
  });
  expect(await verified.json()).toEqual({ address: account.address });
  expect(await (await request.get('/api/session')).json()).toEqual({ address: account.address });
  const replay = await request.post('/api/auth/verify', {
    headers: { origin },
    data: { nonce, signature },
  });
  expect(replay.status()).toBe(401);
  await request.post('/api/auth/logout', { headers: { origin }, data: {} });
  expect(await (await request.get('/api/session')).json()).toEqual({ address: null });
});

test('requires a session to read previous designs', async ({ request }) => {
  const response = await request.get('/api/designs');
  expect(response.status()).toBe(401);
});

test('guest sessions cannot access another design or wallet history', async ({ request }) => {
  const started = await request.post('/api/preview-session', { headers: { origin }, data: {} });
  expect(started.status()).toBe(200);
  expect(started.headers()['set-cookie']).toContain('HttpOnly; SameSite=Strict');
  expect(await (await request.get('/api/session')).json()).toEqual({ address: null });
  const checkout = await request.post('/api/designs/00000000-0000-4000-8000-000000000001/product', {
    headers: { origin },
    data: {},
  });
  expect(checkout.status()).toBe(404);
  expect((await request.get('/api/designs')).status()).toBe(401);
});
