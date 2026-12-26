import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { createPublicClient, http, parseAbi } from 'viem';

const output = resolve(process.argv[2] || '.artwork-audit/fixtures');
const requestedBlock = process.argv[3];
const samples = [1674, 40, 48, 1, 11];
const contract = '0x4e1f41613c9084fdb9e34e11fae9412427480e56';
const abi = parseAbi([
  'function tokenHTML(uint256) view returns (string)',
  'function tokenSVG(uint256) view returns (string)',
  'function tokenURI(uint256) view returns (string)',
  'function tokenURIAddresses(uint256) view returns (address)',
]);
const implementationSlot = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const serialize = (value) =>
  JSON.stringify(value, (_, item) => (typeof item === 'bigint' ? String(item) : item), 2);

async function fetchFixtures() {
  let local = {};
  try {
    local = parseEnv(readFileSync('.dev.vars', 'utf8'));
  } catch {
    /* Environment-only use is supported. */
  }
  const apiKey = process.env.ALCHEMY_API_KEY || local.ALCHEMY_API_KEY;
  const rpcUrl =
    process.env.ETH_RPC_URL || (apiKey && `https://eth-mainnet.g.alchemy.com/v2/${apiKey}`);
  if (!rpcUrl) throw new Error('Missing RPC configuration');
  const client = createPublicClient({ transport: http(rpcUrl, { retryCount: 0, timeout: 45000 }) });
  const block = await client.getBlock(
    requestedBlock ? { blockNumber: BigInt(requestedBlock) } : { blockTag: 'finalized' },
  );
  if (!block.number) throw new Error('Missing block number');
  const read = (functionName, id) =>
    client.readContract({
      address: contract,
      abi,
      functionName,
      args: [BigInt(id)],
      blockNumber: block.number,
    });
  const manifest = {
    contract,
    block: { number: block.number, hash: block.hash, timestamp: block.timestamp },
    renderers: [],
    samples: [],
  };
  mkdirSync(output, { recursive: true });
  for (let index = 0; index < 3; index++) {
    const address = await read('tokenURIAddresses', index);
    const slot = await client.getStorageAt({
      address,
      slot: implementationSlot,
      blockNumber: block.number,
    });
    manifest.renderers.push({
      index,
      address,
      implementation: slot && BigInt(slot) ? `0x${slot.slice(-40)}` : null,
    });
  }
  for (const id of samples) {
    const html = await read('tokenHTML', id);
    const svg = await read('tokenSVG', id);
    const uri = await read('tokenURI', id);
    const metadata = JSON.parse(Buffer.from(uri.split(',')[1], 'base64').toString());
    writeFileSync(`${output}/${id}.html`, html);
    writeFileSync(`${output}/${id}.svg`, svg);
    writeFileSync(`${output}/${id}.json`, serialize(metadata));
    manifest.samples.push({
      id,
      name: metadata.name,
      version: metadata.version || 'legacy',
      attributes: metadata.attributes,
      htmlSha256: sha256(html),
      svgSha256: sha256(svg),
      tokenURIHash: sha256(uri),
    });
    console.log(`Fetched parcel ${id} at block ${block.number}`);
  }
  writeFileSync(`${output}/block.json`, serialize(manifest.block));
  writeFileSync(`${output}/samples.json`, serialize(samples));
  writeFileSync(`${output}/manifest.json`, serialize(manifest));
}

// Provider exceptions can contain the authenticated RPC URL; never print them.
try {
  await fetchFixtures();
} catch (error) {
  console.error(
    `Read-only fidelity fetch failed (${error.name}). Check RPC configuration and block availability.`,
  );
  process.exitCode = 1;
}
