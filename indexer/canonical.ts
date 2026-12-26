import { createPublicClient, http, parseAbi } from 'viem';
import { mainnet } from 'viem/chains';
import { TERRAFORMS } from '../shared/types';
import { decodeMetadata } from '../shared/canonical-artwork';
import { completeAll, IndexTiming } from './timing';

export const canonicalAbi = parseAbi([
  'function tokenHTML(uint256) view returns (string)',
  'function tokenSVG(uint256) view returns (string)',
  'function tokenURI(uint256) view returns (string)',
  'function totalSupply() view returns (uint256)',
  'function tokenByIndex(uint256) view returns (uint256)',
]);
export function chainClient(key: string) {
  if (!key) throw new Error('Alchemy is not configured');
  return createPublicClient({
    chain: mainnet,
    transport: http(`https://eth-mainnet.g.alchemy.com/v2/${encodeURIComponent(key)}`, {
      timeout: 25_000,
      retryCount: 1,
    }),
  });
}
export async function canonicalArtwork(
  key: string,
  job: { token_id: number; block_number: number; block_hash: string },
  timing = new IndexTiming(),
) {
  const client = chainClient(key);
  const blockNumber = BigInt(job.block_number);
  const block = await timing.measure('rpcBlock', () => client.getBlock({ blockNumber }));
  if (block.hash !== job.block_hash) throw new Error('Snapshot block changed');
  const request = {
    address: TERRAFORMS,
    abi: canonicalAbi,
    args: [BigInt(job.token_id)],
    blockNumber,
  } as const;
  const [html, svg, uri] = await completeAll(
    (['tokenHTML', 'tokenSVG', 'tokenURI'] as const).map((functionName) =>
      timing.measure(functionName, () => client.readContract({ ...request, functionName })),
    ),
  );
  if (html.length > 2_000_000 || svg.length > 2_000_000 || !svg.includes('<svg'))
    throw new Error('Unsupported artwork');
  return { html, svg, uri, metadata: decodeMetadata(uri), timestamp: Number(block.timestamp) };
}
