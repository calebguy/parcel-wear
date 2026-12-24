import { createPublicClient, http, parseAbi, getAddress } from 'viem';
import { mainnet } from 'viem/chains';
import { z } from 'zod';
import { TERRAFORMS, MAX_TOKEN_ID } from '../shared/types';
import type { Parcel, TokenArtwork } from '../shared/types';
import { HttpError, httpsUrl } from './http';

const abi = parseAbi([
  'function tokenHTML(uint256) view returns (string)',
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
  const [html, owner, location] = await Promise.all([
    client.readContract({ ...base, functionName: 'tokenHTML' }),
    client.readContract({ ...base, functionName: 'ownerOf' }),
    getParcelLocation(env, tokenId),
  ]);
  if (html.length > 2_000_000 || !html.includes('<svg'))
    throw new HttpError(502, 'This renderer did not return a supported artwork document.');
  return {
    id: tokenId,
    html,
    owner,
    name: location ?? `Terraform #${tokenId}`,
    location,
    block: blockNumber.toString(),
  };
}

const parcelMetadata = z.object({
  tokenId: z.string(),
  contract: z.object({ address: z.string() }),
  name: z.string().nullish(),
});

export async function getParcelLocation(env: Env, tokenId: number): Promise<string | null> {
  try {
    const url = new URL(
      `https://eth-mainnet.g.alchemy.com/nft/v3/${encodeURIComponent(requireAlchemyKey(env))}/getNFTMetadata`,
    );
    url.searchParams.set('contractAddress', TERRAFORMS);
    url.searchParams.set('tokenId', String(tokenId));
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return null;
    const metadata = parcelMetadata.parse(await response.json());
    if (
      metadata.contract.address.toLowerCase() !== TERRAFORMS ||
      BigInt(metadata.tokenId) !== BigInt(tokenId)
    )
      return null;
    const coordinates = metadata.name?.match(
      /^level\s+(\d+)\s+at\s+\{\s*(-?\d+)\s*,\s*(-?\d+)\s*\}$/i,
    );
    if (!coordinates) return null;
    return `level ${Number(coordinates[1])} at {${Number(coordinates[2])}, ${Number(coordinates[3])}}`;
  } catch {
    // Optional metadata must not prevent loading or capturing the native artwork.
    return null;
  }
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
