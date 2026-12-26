import { decodeMetadata } from '../shared/canonical-artwork';
import { createPublicClient, http, parseAbi, getAddress } from 'viem';
import { mainnet } from 'viem/chains';
import { z } from 'zod';
import { GALLERY_PAGE_SIZE, TERRAFORMS, MAX_TOKEN_ID } from '../shared/types';
import type { Parcel, TokenArtwork } from '../shared/types';
import { HttpError, httpsUrl } from './http';

const abi = parseAbi([
  'function tokenHTML(uint256) view returns (string)',
  'function tokenURI(uint256) view returns (string)',
  'function totalSupply() view returns (uint256)',
  'function tokenByIndex(uint256) view returns (uint256)',
  'function ownerOf(uint256) view returns (address)',
]);
export const tokenIdSchema = z.coerce.number().int().min(1).max(MAX_TOKEN_ID);
function requireAlchemyKey(env: Env) {
  const apiKey = env.ALCHEMY_API_KEY?.trim();
  if (!apiKey)
    throw new HttpError(503, 'Artwork services are not configured yet. Please try again later.');
  return apiKey;
}

export function ethereum(env: Env) {
  const apiKey = requireAlchemyKey(env);
  return createPublicClient({
    chain: mainnet,
    transport: http(`https://eth-mainnet.g.alchemy.com/v2/${encodeURIComponent(apiKey)}`, {
      timeout: 25_000,
      retryCount: 1,
    }),
  });
}
export async function assertOwnership(env: Env, input: { address: string; tokenId: number }) {
  const owner = await ethereum(env).readContract({
    address: TERRAFORMS,
    abi,
    functionName: 'ownerOf',
    args: [BigInt(input.tokenId)],
  });
  if (getAddress(input.address) !== getAddress(owner))
    throw new HttpError(403, 'This Terraform is no longer owned by the connected wallet.');
}
export async function getArtwork(env: Env, tokenId: number): Promise<TokenArtwork> {
  const client = ethereum(env);
  const blockNumber = await client.getBlockNumber();
  const base = { address: TERRAFORMS, abi, args: [BigInt(tokenId)], blockNumber } as const;
  const [html, owner, uri] = await Promise.all([
    client.readContract({ ...base, functionName: 'tokenHTML' }),
    client.readContract({ ...base, functionName: 'ownerOf' }),
    client.readContract({ ...base, functionName: 'tokenURI' }),
  ]);
  if (html.length > 2_000_000 || !html.includes('<svg'))
    throw new HttpError(502, 'This renderer did not return a supported artwork document.');
  const metadata = decodeMetadata(uri);
  const location = /^level\s+\d+\s+at\s+\{/i.test(metadata.name)
    ? metadata.name.toLowerCase()
    : null;
  return {
    id: tokenId,
    html,
    owner,
    name: metadata.name,
    location,
    block: blockNumber.toString(),
  };
}

const nftPage = z.object({
  ownedNfts: z.array(
    z.object({
      tokenId: z.string(),
      name: z.string().nullish(),
      contract: z.object({ address: z.string() }),
      image: z
        .object({ thumbnailUrl: z.string().nullish(), cachedUrl: z.string().nullish() })
        .nullish(),
      raw: z
        .object({
          metadata: z
            .object({
              attributes: z
                .array(
                  z.object({ trait_type: z.string(), value: z.union([z.string(), z.number()]) }),
                )
                .optional(),
            })
            .nullish(),
        })
        .nullish(),
    }),
  ),
  pageKey: z.string().nullish(),
});

export async function getOwnedParcels(env: Env, input: { address: string; cursor: string | null }) {
  const apiKey = requireAlchemyKey(env);
  const url = new URL(
    `https://eth-mainnet.g.alchemy.com/nft/v3/${encodeURIComponent(apiKey)}/getNFTsForOwner`,
  );
  url.searchParams.set('owner', input.address);
  url.searchParams.set('contractAddresses[]', TERRAFORMS);
  url.searchParams.set('withMetadata', 'true');
  url.searchParams.set('pageSize', '100');
  if (input.cursor) url.searchParams.set('pageKey', input.cursor);
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok)
    throw new HttpError(502, 'Wallet browsing is temporarily unavailable. Please try again.');
  const page = nftPage.parse(await response.json());
  const parcels: Parcel[] = page.ownedNfts
    .filter((nft) => nft.contract.address.toLowerCase() === TERRAFORMS)
    .map((nft) => ({
      id: tokenIdSchema.parse(Number(BigInt(nft.tokenId))),
      name: nft.name || `Terraform #${Number(BigInt(nft.tokenId))}`,
      image: httpsUrl(nft.image?.thumbnailUrl || nft.image?.cachedUrl || '') || undefined,
      traits: (nft.raw?.metadata?.attributes || []).map((trait) => ({
        name: trait.trait_type,
        value: String(trait.value),
      })),
    }));
  return { parcels, cursor: page.pageKey || null };
}

export async function exploreParcels(env: Env, cursor: string | null) {
  const url = new URL(
    `https://eth-mainnet.g.alchemy.com/nft/v3/${encodeURIComponent(requireAlchemyKey(env))}/getNFTsForContract`,
  );
  url.searchParams.set('contractAddress', TERRAFORMS);
  url.searchParams.set('withMetadata', 'true');
  url.searchParams.set('limit', String(GALLERY_PAGE_SIZE));
  if (cursor) url.searchParams.set('startToken', cursor);
  const response = await fetch(url, {
    signal: AbortSignal.timeout(20_000),
    cf: { cacheTtl: 300, cacheEverything: true },
  });
  if (!response.ok)
    throw new HttpError(
      502,
      'The collection is temporarily unavailable. You can still enter a token ID.',
    );
  const data = z
    .object({
      nfts: nftPage.shape.ownedNfts,
      pageKey: z.string().nullish(),
      nextToken: z.string().nullish(),
    })
    .parse(await response.json());
  return {
    parcels: data.nfts
      .filter((nft) => nft.contract.address.toLowerCase() === TERRAFORMS)
      .map((nft) => ({
        id: tokenIdSchema.parse(Number(BigInt(nft.tokenId))),
        name: nft.name || `Parcel #${nft.tokenId}`,
        image: httpsUrl(nft.image?.thumbnailUrl || nft.image?.cachedUrl || '') || undefined,
        traits: (nft.raw?.metadata?.attributes || []).map((trait) => ({
          name: trait.trait_type,
          value: String(trait.value),
        })),
      })),
    cursor: data.pageKey || data.nextToken || null,
  };
}

export async function randomParcel(env: Env) {
  const client = ethereum(env);
  const blockNumber = await client.getBlockNumber();
  const supply = await client.readContract({
    address: TERRAFORMS,
    abi,
    functionName: 'totalSupply',
    blockNumber,
  });
  if (!supply) throw new HttpError(503, 'No parcels are available.');
  const index = BigInt(crypto.getRandomValues(new Uint32Array(1))[0]) % supply;
  const token = await client.readContract({
    address: TERRAFORMS,
    abi,
    functionName: 'tokenByIndex',
    args: [index],
    blockNumber,
  });
  return { id: tokenIdSchema.parse(Number(token)) };
}
