import { createPublicClient, http, parseAbi, getAddress } from 'viem';
import { mainnet } from 'viem/chains';
import { z } from 'zod';
import { TERRAFORMS, MAX_TOKEN_ID } from '../shared/types';
import type { Parcel, TokenArtwork } from '../shared/types';
import { HttpError, httpsUrl } from './http';

const abi = parseAbi([
  'function tokenHTML(uint256) view returns (string)',
  'function ownerOf(uint256) view returns (address)',
  'function balanceOf(address) view returns (uint256)',
  'function tokenOfOwnerByIndex(address,uint256) view returns (uint256)',
]);
export const tokenIdSchema = z.coerce.number().int().min(1).max(MAX_TOKEN_ID);
export function ethereum(env: Env) {
  return createPublicClient({
    chain: mainnet,
    transport: http(env.ETH_RPC_URL, { timeout: 25_000, retryCount: 1 }),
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
  const [html, owner] = await Promise.all([
    client.readContract({ ...base, functionName: 'tokenHTML' }),
    client.readContract({ ...base, functionName: 'ownerOf' }),
  ]);
  if (html.length > 2_000_000 || !html.includes('<svg'))
    throw new HttpError(502, 'This renderer did not return a supported artwork document.');
  return { id: tokenId, html, owner, name: `Terraform #${tokenId}`, block: blockNumber.toString() };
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
  if (!env.ALCHEMY_API_KEY) return getOnchainParcels(env, input);
  const url = new URL(
    `https://eth-mainnet.g.alchemy.com/nft/v3/${encodeURIComponent(env.ALCHEMY_API_KEY)}/getNFTsForOwner`,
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

export async function getOnchainParcels(
  env: Env,
  input: { address: string; cursor: string | null },
) {
  const client = ethereum(env);
  const cursor = input.cursor?.match(/^(\d{1,12}):(\d{1,5})$/);
  if (input.cursor && !cursor) throw new HttpError(400, 'Invalid gallery page.');
  const blockNumber = cursor ? BigInt(cursor[1]) : await client.getBlockNumber();
  const offset = cursor ? Number(cursor[2]) : 0;
  const owner = getAddress(input.address);
  const count = Number(
    await client.readContract({
      address: TERRAFORMS,
      abi,
      functionName: 'balanceOf',
      args: [owner],
      blockNumber,
    }),
  );
  const end = Math.min(offset + 20, count);
  if (offset > count || count > MAX_TOKEN_ID) throw new HttpError(400, 'Invalid gallery page.');
  const parcels: Parcel[] = [];
  for (let start = offset; start < end; start += 5) {
    const ids = await Promise.all(
      Array.from({ length: Math.min(5, end - start) }, (_, index) =>
        client.readContract({
          address: TERRAFORMS,
          abi,
          functionName: 'tokenOfOwnerByIndex',
          args: [owner, BigInt(start + index)],
          blockNumber,
        }),
      ),
    );
    parcels.push(...ids.map((id) => ({ id: Number(id), name: `Terraform #${id}`, traits: [] })));
  }
  return { parcels, cursor: end < count ? `${blockNumber}:${end}` : null };
}
