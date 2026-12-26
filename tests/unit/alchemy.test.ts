import { decodeFunctionData, encodeFunctionResult, parseAbi } from 'viem';
import { afterAll, afterEach, expect, spyOn, test } from 'bun:test';
import { ethereum, getArtwork, getOwnedParcels } from '../../worker/ethereum';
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
test('public exploration paginates only the Terraforms contract', async () => {
  const { exploreParcels } = await import('../../worker/ethereum');
  fetchSpy.mockResolvedValue(
    Response.json({
      nfts: [{ ...metadata, image: { thumbnailUrl: 'https://example.com/parcel.png' } }],
      pageKey: 'next',
    }),
  );
  const page = await exploreParcels(env, '24');
  const url = new URL(String(fetchSpy.mock.calls[0][0]));
  expect({
    ids: page.parcels.map((parcel) => parcel.id),
    cursor: page.cursor,
    contract: url.searchParams.get('contractAddress'),
    start: url.searchParams.get('startToken'),
    limit: url.searchParams.get('limit'),
  }).toEqual({ ids: [1674], cursor: 'next', contract: TERRAFORMS, start: '24', limit: '60' });
});

const canonicalAbi = parseAbi([
  'function tokenHTML(uint256) view returns (string)',
  'function tokenURI(uint256) view returns (string)',
  'function ownerOf(uint256) view returns (address)',
  'function totalSupply() view returns (uint256)',
  'function tokenByIndex(uint256) view returns (uint256)',
]);
test('live HTML, ownership and location all use the same canonical block', async () => {
  const blocks: string[] = [];
  fetchSpy.mockImplementation(async (request, options) => {
    const rpc =
      request instanceof Request ? await request.json() : JSON.parse(String(options?.body));
    if (rpc.method === 'eth_blockNumber')
      return Response.json({ jsonrpc: '2.0', id: rpc.id, result: '0x123' });
    blocks.push(rpc.params[1]);
    const { functionName } = decodeFunctionData({ abi: canonicalAbi, data: rpc.params[0].data });
    const result =
      functionName === 'tokenHTML'
        ? '<svg></svg>'
        : functionName === 'ownerOf'
          ? input.address
          : 'data:application/json;base64,' + btoa(JSON.stringify({ name: 'Level 10 at {24, 3}' }));
    return Response.json({
      jsonrpc: '2.0',
      id: rpc.id,
      result: encodeFunctionResult({ abi: canonicalAbi, functionName, result }),
    });
  });
  const result = await getArtwork(env, 1674);
  expect({ location: result.location, blocks }).toEqual({
    location: 'level 10 at {24, 3}',
    blocks: ['0x123', '0x123', '0x123'],
  });
});
