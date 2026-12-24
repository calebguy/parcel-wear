import { afterAll, afterEach, expect, spyOn, test } from 'bun:test';
import { ethereum, getArtwork, getOwnedParcels, getParcelLocation } from '../../worker/ethereum';
import { TERRAFORMS } from '../../shared/types';

const env = { ALCHEMY_API_KEY: 'test-key' } as unknown as Env;
const input = { address: '0x0000000000000000000000000000000000000001', cursor: null };
const fetchSpy = spyOn(globalThis, 'fetch');
afterEach(() => fetchSpy.mockReset());
afterAll(() => fetchSpy.mockRestore());

for (const apiKey of [undefined, '', '   ']) {
  test(`missing Alchemy credentials (${JSON.stringify(apiKey)}) fail without network calls`, async () => {
    const result = await getOwnedParcels({ ...env, ALCHEMY_API_KEY: apiKey } as Env, input).catch(
      (error) => error,
    );
    expect({ status: result.status, calls: fetchSpy.mock.calls.length }).toEqual({
      status: 503,
      calls: 0,
    });
  });
}

test('wallet listings call only Alchemy with the collection filter and page cursor', async () => {
  fetchSpy.mockResolvedValue(Response.json({ ownedNfts: [], pageKey: 'next-page' }));
  await getOwnedParcels(env, { ...input, cursor: 'current-page' });
  const url = new URL(String(fetchSpy.mock.calls[0][0]));
  expect({
    origin: url.origin,
    path: url.pathname,
    params: Object.fromEntries(url.searchParams),
    calls: fetchSpy.mock.calls.length,
  }).toEqual({
    origin: 'https://eth-mainnet.g.alchemy.com',
    path: '/nft/v3/test-key/getNFTsForOwner',
    params: {
      owner: input.address,
      'contractAddresses[]': TERRAFORMS,
      withMetadata: 'true',
      pageSize: '100',
      pageKey: 'current-page',
    },
    calls: 1,
  });
});

test('maps metadata and ignores NFTs outside the Terraforms collection', async () => {
  fetchSpy.mockResolvedValue(
    Response.json({
      ownedNfts: [
        {
          tokenId: '0x68a',
          contract: { address: TERRAFORMS.toUpperCase() },
          name: 'My Terraform',
          image: { thumbnailUrl: 'https://example.com/art.png' },
          raw: { metadata: { attributes: [{ trait_type: 'Level', value: 10 }] } },
        },
        { tokenId: '1', contract: { address: input.address } },
      ],
      pageKey: 'next-page',
    }),
  );
  expect(await getOwnedParcels(env, input)).toEqual({
    parcels: [
      {
        id: 1674,
        name: 'My Terraform',
        image: 'https://example.com/art.png',
        traits: [{ name: 'Level', value: '10' }],
      },
    ],
    cursor: 'next-page',
  });
});

for (const status of [401, 429, 500]) {
  test(`Alchemy HTTP ${status} never falls back to the RPC`, async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status }));
    const result = await getOwnedParcels(env, input).catch((error) => error);
    expect({ status: result.status, calls: fetchSpy.mock.calls.length }).toEqual({
      status: 502,
      calls: 1,
    });
  });
}

test('Alchemy network failure never falls back to the RPC', async () => {
  fetchSpy.mockRejectedValue(new Error('Network unavailable'));
  await getOwnedParcels(env, input).catch(() => undefined);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

for (const apiKey of [undefined, '', '   ']) {
  test(`missing Alchemy credentials (${JSON.stringify(apiKey)}) cannot use a default RPC`, async () => {
    const result = await getArtwork({ ...env, ALCHEMY_API_KEY: apiKey } as Env, 1674).catch(
      (error) => error,
    );
    expect({ status: result.status, calls: fetchSpy.mock.calls.length }).toEqual({
      status: 503,
      calls: 0,
    });
  });
}

test('contract reads derive the Alchemy mainnet RPC URL from the shared key', async () => {
  fetchSpy.mockResolvedValue(Response.json({ jsonrpc: '2.0', id: 1, result: '0x123' }));
  const block = await ethereum({ ...env, ALCHEMY_API_KEY: '  shared/key  ' }).getBlockNumber({
    cacheTime: 0,
  });
  const request = fetchSpy.mock.calls[0][0];
  const url = request instanceof Request ? request.url : String(request);
  expect({ block, url, calls: fetchSpy.mock.calls.length }).toEqual({
    block: 291n,
    url: 'https://eth-mainnet.g.alchemy.com/v2/shared%2Fkey',
    calls: 1,
  });
});

const metadata = {
  tokenId: '1674',
  contract: { address: TERRAFORMS },
  name: 'Level 10 at {24, 3}',
};
test('loads level and coordinates through the Alchemy NFT API', async () => {
  fetchSpy.mockResolvedValue(Response.json(metadata));
  const location = await getParcelLocation(env, 1674);
  const url = new URL(String(fetchSpy.mock.calls[0][0]));
  expect({ location, path: url.pathname, params: Object.fromEntries(url.searchParams) }).toEqual({
    location: 'level 10 at {24, 3}',
    path: '/nft/v3/test-key/getNFTMetadata',
    params: { contractAddress: TERRAFORMS, tokenId: '1674' },
  });
});
for (const invalid of [
  { ...metadata, name: 'Terraform #1674' },
  { ...metadata, tokenId: '4795' },
  { ...metadata, contract: { address: input.address } },
  {},
]) {
  test(`ignores unrelated or missing location metadata: ${JSON.stringify(invalid)}`, async () => {
    fetchSpy.mockResolvedValue(Response.json(invalid));
    expect(await getParcelLocation(env, 1674)).toBeNull();
  });
}
test('metadata outages leave the location absent', async () => {
  fetchSpy.mockRejectedValue(new Error('metadata unavailable'));
  expect(await getParcelLocation(env, 1674)).toBeNull();
});
test('metadata HTTP errors leave the location absent', async () => {
  fetchSpy.mockResolvedValue(new Response(null, { status: 429 }));
  expect(await getParcelLocation(env, 1674)).toBeNull();
});
