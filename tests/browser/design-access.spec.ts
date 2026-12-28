import { test, expect } from '@playwright/test';
const origin = 'http://127.0.0.1:5176';
// A reused dev server retains rate limits between runs; give this worker its own test IP.
const testIp = `2001:db8::${crypto.randomUUID().slice(0, 4)}:${crypto.randomUUID().slice(0, 4)}`;
test.use({ extraHTTPHeaders: { 'cf-connecting-ip': testIp } });

test('requires a session to save artwork', async ({ request }) => {
  const response = await request.post('/api/designs', {
    headers: { origin, 'content-type': 'image/png' },
    data: Buffer.from('not an image'),
  });
  expect(response.status()).toBe(401);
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
