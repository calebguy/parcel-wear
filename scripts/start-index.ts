import { parseArgs, parseEnv } from 'node:util';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonicalAbi, chainClient } from '../indexer/canonical';
import { TERRAFORMS } from '../shared/types';

const { values } = parseArgs({
  options: {
    tokens: { type: 'string' },
    count: { type: 'string', default: '5' },
    start: { type: 'string', default: '0' },
    full: { type: 'boolean', default: false },
    block: { type: 'string' },
    local: { type: 'boolean', default: false },
  },
});
const secrets = existsSync('.dev.vars') ? parseEnv(readFileSync('.dev.vars', 'utf8')) : {};
const key = (process.env.ALCHEMY_API_KEY ?? secrets.ALCHEMY_API_KEY)?.trim();
if (!key) throw new Error('ALCHEMY_API_KEY is required in .dev.vars or the environment');
const start = Number(values.start);
const count = Number(values.count);
if (
  !Number.isSafeInteger(start) ||
  start < 0 ||
  !Number.isSafeInteger(count) ||
  count < 1 ||
  count > 11104
)
  throw new Error('Invalid index range');
const directory = mkdtempSync(join(tmpdir(), 'parcel-index-'));
try {
  const client = chainClient(key);
  const finalized = await client.getBlock({ blockTag: 'finalized' });
  const requestedBlock = values.block === undefined ? finalized.number : BigInt(values.block);
  if (requestedBlock < 1n || requestedBlock > finalized.number)
    throw new Error('Snapshot must be a finalized block');
  const block =
    requestedBlock === finalized.number
      ? finalized
      : await client.getBlock({ blockNumber: requestedBlock });
  const supply = Number(
    await client.readContract({
      address: TERRAFORMS,
      abi: canonicalAbi,
      functionName: 'totalSupply',
      blockNumber: block.number,
    }),
  );
  const end = values.full ? supply : Math.min(supply, start + count);
  if (start >= end) throw new Error('Start is outside the minted collection');
  const tokens = values.tokens?.split(',').map(Number);
  if (
    tokens?.some((id) => !Number.isInteger(id) || id < 1 || id > 11104) ||
    (tokens?.length ?? 0) > 100
  )
    throw new Error('Invalid token list');
  const id = crypto.randomUUID();
  const file = join(directory, 'run.sql');
  writeFileSync(
    file,
    `INSERT INTO index_runs(id,block_number,block_hash,next_index,end_index,created_at) VALUES('${id}',${block.number},'${block.hash}',${start},${end},${Date.now()});`,
  );
  if (tokens)
    writeFileSync(
      file,
      tokens
        .map(
          (token) =>
            `INSERT OR IGNORE INTO index_jobs(token_id,block_number,block_hash,updated_at) VALUES(${token},${block.number},'${block.hash}',${Date.now()});`,
        )
        .join('\n'),
    );
  const result = spawnSync(
    'bunx',
    [
      'wrangler',
      'd1',
      'execute',
      'PARCEL_INDEX',
      '--config',
      'indexer/wrangler.jsonc',
      values.local ? '--local' : '--remote',
      '--file',
      file,
    ],
    { stdio: 'inherit' },
  );
  if (result.status) throw new Error('Unable to create indexing run');
  console.log(
    JSON.stringify({
      run: tokens ? null : id,
      block: String(block.number),
      start,
      end,
      parcels: tokens?.length ?? end - start,
    }),
  );
} catch {
  console.error(
    'Could not start indexing. Check RPC access and Cloudflare authentication. No authenticated provider error was logged.',
  );
  process.exitCode = 1;
} finally {
  rmSync(directory, { recursive: true, force: true });
}
