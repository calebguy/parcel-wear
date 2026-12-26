import { spawnSync } from 'node:child_process';

const query = `
SELECT COUNT(*) AS indexed_parcels FROM parcels;
SELECT id,block_number,next_index,end_index,state FROM index_runs ORDER BY created_at DESC LIMIT 3;
SELECT block_number,state,COUNT(*) AS jobs,MAX(attempts) AS max_attempts FROM index_jobs GROUP BY block_number,state ORDER BY block_number DESC;
SELECT token_id,block_number,state,error,json_extract(metrics_json,'$.failureStage') AS stage FROM index_jobs WHERE state='failed' ORDER BY updated_at DESC LIMIT 20;
`;
const result = spawnSync(
  'bunx',
  [
    'wrangler',
    'd1',
    'execute',
    'PARCEL_INDEX',
    '--config',
    'indexer/wrangler.jsonc',
    '--remote',
    '--json',
    '--command',
    query,
  ],
  { encoding: 'utf8' },
);
if (result.status !== 0) {
  console.error(
    'Could not read index status. Check Cloudflare authentication and the index database.',
  );
  process.exitCode = 1;
} else {
  const results = JSON.parse(result.stdout) as { results: unknown[] }[];
  console.log(
    JSON.stringify(
      {
        coverage: results[0]?.results,
        runs: results[1]?.results,
        jobs: results[2]?.results,
        failures: results[3]?.results,
      },
      null,
      2,
    ),
  );
}
