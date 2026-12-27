import { beforeEach, afterEach, afterAll, expect, spyOn, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { testDatabase, migrateTestDatabase } from '../helpers/database';
import {
  startPreviewSession,
  guestPrincipal,
  designPrincipal,
  claimPreview,
} from '../../worker/preview-session';
import { sessionAddress } from '../../worker/auth';
let sqlite: Database;
let env: Env;
const owner = '0x0000000000000000000000000000000000000001';
const fetchSpy = spyOn(globalThis, 'fetch');
beforeEach(async () => {
  sqlite = new Database(':memory:');
  await migrateTestDatabase(sqlite);
  env = { DB: testDatabase(sqlite), ALCHEMY_API_KEY: 'test-key' } as Env;
  fetchSpy.mockImplementation(async (_url, init) => {
    const rpc = JSON.parse(String(init?.body));
    return Response.json({
      jsonrpc: '2.0',
      id: rpc.id,
      result: `0x${owner.slice(2).padStart(64, '0')}`,
    });
  });
});
afterAll(() => fetchSpy.mockRestore());
afterEach(() => {
  sqlite.close();
  fetchSpy.mockReset();
});
async function guest() {
  const response = await startPreviewSession(new Request('https://example.com'), env);
  return new Request('https://example.com', {
    headers: { cookie: response.headers.get('set-cookie')!.split(';')[0] },
  });
}
async function seed(request: Request, status = 'preview_ready') {
  const principal = await guestPrincipal(request, env);
  sqlite
    .query(
      'INSERT INTO designs(id,address,token_id,artwork_key,width,height,captured_at,created_at,status) VALUES(?,?,?,?,?,?,?,?,?)',
    )
    .run('design', principal, 1674, 'art', 2250, 2700, 'today', 1, status);
  return principal;
}
test('guest sessions use secure private cookies and do not authenticate a wallet', async () => {
  const request = await guest();
  expect({
    guest: (await guestPrincipal(request, env))?.startsWith('guest:'),
    wallet: await sessionAddress(request, env),
  }).toEqual({ guest: true, wallet: null });
});
test('another browser cannot read a guest design even with its ID', async () => {
  const request = await guest();
  await seed(request);
  await expect(designPrincipal(await guest(), env, 'design')).rejects.toMatchObject({
    status: 404,
  });
});
test('expired guest sessions cannot read a design', async () => {
  const request = await guest();
  await seed(request);
  sqlite.query('UPDATE sessions SET expires=0').run();
  await expect(designPrincipal(request, env, 'design')).rejects.toMatchObject({ status: 404 });
});
test('a signed-in non-owner can save their own browser preview to their wallet', async () => {
  const request = await guest();
  await seed(request);
  const buyer = '0x0000000000000000000000000000000000000002';
  await claimPreview(request, env, { id: 'design', address: buyer });
  expect(sqlite.query('SELECT address FROM designs WHERE id=?').get('design')).toEqual({
    address: buyer,
  });
  expect(fetchSpy).not.toHaveBeenCalled();
});
test('another browser cannot claim someone else’s guest design', async () => {
  await seed(await guest());
  await expect(
    claimPreview(await guest(), env, { id: 'design', address: owner }),
  ).rejects.toMatchObject({ status: 404 });
});
test('a running preview cannot be moved to a wallet', async () => {
  const request = await guest();
  await seed(request, 'rendering');
  await expect(claimPreview(request, env, { id: 'design', address: owner })).rejects.toMatchObject({
    status: 409,
  });
});

test('a guest cookie cannot be used as a wallet session', async () => {
  const request = await guest();
  const forged = new Request(request.url, {
    headers: {
      cookie: request.headers.get('cookie')!.replace('parcel_preview', 'terraform_session'),
    },
  });
  expect(await sessionAddress(forged, env)).toBeNull();
});

for (const status of ['saved', 'preview_busy', 'checkout_busy']) {
  test(`a signed-in buyer can claim their own ${status} design before direct checkout`, async () => {
    const request = await guest();
    await seed(request, status);
    await claimPreview(request, env, { id: 'design', address: owner });
    expect(sqlite.query('SELECT address FROM designs WHERE id=?').get('design')).toEqual({
      address: owner,
    });
  });
}
