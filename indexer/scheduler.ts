import { TERRAFORMS } from '../shared/types';
import { canonicalAbi, chainClient } from './canonical';
import type { IndexJob, IndexerBindings } from './types';
import { completeAll } from './timing';

type Run = {
  id: string;
  block_number: number;
  block_hash: string;
  next_index: number;
  end_index: number;
};
const RECOVERY_INTERVAL = 30 * 60_000;
const REFRESH_INTERVAL = 24 * 60 * 60_000;
const ENUMERATION_BATCH_SIZE = 100;
const ENUMERATION_CONCURRENCY = 5;
const DISPATCH_BATCH_SIZE = 100;
const MAX_OUTSTANDING_JOBS = 500;
const REFRESH_BATCH_SIZE = 10;

async function enumerateRun(env: IndexerBindings) {
  const run = await env.PARCEL_INDEX.prepare(
    "SELECT * FROM index_runs WHERE state='pending' ORDER BY created_at LIMIT 1",
  ).first<Run>();
  if (!run) return;
  const client = chainClient(env.ALCHEMY_API_KEY);
  const blockNumber = BigInt(run.block_number);
  const block = await client.getBlock({ blockNumber });
  if (block.hash !== run.block_hash) throw new Error('Snapshot block changed');
  const end = Math.min(run.next_index + ENUMERATION_BATCH_SIZE, run.end_index);
  const statements: D1PreparedStatement[] = [];
  for (let start = run.next_index; start < end; start += ENUMERATION_CONCURRENCY) {
    const tokens = await completeAll(
      Array.from({ length: Math.min(ENUMERATION_CONCURRENCY, end - start) }, (_, offset) =>
        client.readContract({
          address: TERRAFORMS,
          abi: canonicalAbi,
          functionName: 'tokenByIndex',
          args: [BigInt(start + offset)],
          blockNumber,
        }),
      ),
    );
    for (const token of tokens) {
      statements.push(
        env.PARCEL_INDEX.prepare(
          'INSERT OR IGNORE INTO index_jobs(token_id,block_number,block_hash,updated_at) VALUES(?,?,?,?)',
        ).bind(Number(token), run.block_number, run.block_hash, Date.now()),
      );
    }
  }
  statements.push(
    env.PARCEL_INDEX.prepare(
      'UPDATE index_runs SET next_index=?,state=? WHERE id=? AND next_index=?',
    ).bind(end, end === run.end_index ? 'enumerated' : 'pending', run.id, run.next_index),
  );
  await env.PARCEL_INDEX.batch(statements);
}

async function refreshStale(env: IndexerBindings) {
  if (env.REFRESH_ENABLED !== 'true') return;
  const stale = await env.PARCEL_INDEX.prepare(
    `SELECT token_id FROM parcels p WHERE updated_at<?
    AND NOT EXISTS(SELECT 1 FROM index_jobs j WHERE j.token_id=p.token_id AND j.state IN ('pending','queued','working'))
    ORDER BY updated_at LIMIT ?`,
  )
    .bind(Date.now() - REFRESH_INTERVAL, REFRESH_BATCH_SIZE)
    .all<{ token_id: number }>();
  if (!stale.results.length) return;
  const block = await chainClient(env.ALCHEMY_API_KEY).getBlock({ blockTag: 'finalized' });
  await env.PARCEL_INDEX.batch(
    stale.results.map(({ token_id }) =>
      env.PARCEL_INDEX.prepare(
        'INSERT OR IGNORE INTO index_jobs(token_id,block_number,block_hash,updated_at) VALUES(?,?,?,?)',
      ).bind(token_id, Number(block.number), block.hash, Date.now()),
    ),
  );
}

export async function scheduleIndex(env: IndexerBindings) {
  await env.PARCEL_INDEX.prepare(
    "UPDATE index_jobs SET state='failed',error='Worker lease expired after maximum attempts' WHERE state='working' AND updated_at<? AND attempts>=4",
  )
    .bind(Date.now() - RECOVERY_INTERVAL)
    .run();
  await env.PARCEL_INDEX.prepare(
    "UPDATE index_jobs SET state='pending' WHERE state='working' AND updated_at<? AND attempts<4",
  )
    .bind(Date.now() - RECOVERY_INTERVAL)
    .run();
  const outstanding = await env.PARCEL_INDEX.prepare(
    "SELECT COUNT(*) AS count FROM index_jobs WHERE state IN ('pending','queued','working')",
  ).first<{ count: number }>();
  if (
    (outstanding?.count ?? 0) <=
    MAX_OUTSTANDING_JOBS - ENUMERATION_BATCH_SIZE - REFRESH_BATCH_SIZE
  ) {
    await enumerateRun(env);
    await refreshStale(env);
  }
  const jobs = await env.PARCEL_INDEX.prepare(
    "SELECT token_id,block_number,block_hash FROM index_jobs WHERE state='pending' ORDER BY updated_at LIMIT ?",
  )
    .bind(DISPATCH_BATCH_SIZE)
    .all<IndexJob>();
  if (!jobs.results.length) return;
  await env.INDEX_JOBS.sendBatch(jobs.results.map((body) => ({ body })));
  await env.PARCEL_INDEX.batch(
    jobs.results.map((job) =>
      env.PARCEL_INDEX.prepare(
        "UPDATE index_jobs SET state='queued',updated_at=? WHERE token_id=? AND block_number=? AND state='pending'",
      ).bind(Date.now(), job.token_id, job.block_number),
    ),
  );
}
