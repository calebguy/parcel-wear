import { z } from 'zod';
import { indexParcel } from './store';
import { scheduleIndex } from './scheduler';
import type { IndexerBindings } from './types';
import { ThumbnailRenderer } from './thumbnail';
import { IndexTiming } from './timing';

const jobSchema = z.object({
  token_id: z.number().int().min(1).max(11104),
  block_number: z.number().int().positive(),
  block_hash: z.string().regex(/^0x[a-f0-9]{64}$/),
});

export default {
  async queue(batch, env) {
    const renderer = new ThumbnailRenderer(env.BROWSER);
    try {
      for (const message of batch.messages) {
        const parsed = jobSchema.safeParse(message.body);
        if (!parsed.success) {
          console.error(JSON.stringify({ event: 'invalid_index_job' }));
          message.ack();
          continue;
        }
        const job = parsed.data;
        const claim = await env.PARCEL_INDEX.prepare(
          `UPDATE index_jobs SET state='working',attempts=attempts+1,updated_at=?
        WHERE token_id=? AND block_number=? AND block_hash=? AND attempts<4
        AND state IN ('pending','queued') RETURNING attempts`,
        )
          .bind(Date.now(), job.token_id, job.block_number, job.block_hash)
          .first<{ attempts: number }>();
        if (!claim) {
          const existing = await env.PARCEL_INDEX.prepare(
            'SELECT state FROM index_jobs WHERE token_id=? AND block_number=?',
          )
            .bind(job.token_id, job.block_number)
            .first<{ state: string }>();
          if (existing?.state === 'working') message.retry({ delaySeconds: 120 });
          else message.ack();
          continue;
        }
        const timing = new IndexTiming();
        try {
          await indexParcel(env, job, { renderer, timing });
          const metrics = timing.snapshot();
          await env.PARCEL_INDEX.prepare(
            'UPDATE index_jobs SET metrics_json=?,duration_ms=? WHERE token_id=? AND block_number=?',
          )
            .bind(JSON.stringify(metrics), metrics.totalMs, job.token_id, job.block_number)
            .run();
          console.log(
            JSON.stringify({
              event: 'parcel_indexed',
              tokenId: job.token_id,
              block: job.block_number,
              attempt: claim.attempts,
              ...metrics,
            }),
          );
          message.ack();
        } catch {
          // Provider errors can embed authenticated RPC URLs; keep diagnostics secret-free.
          const metrics = timing.snapshot();
          await env.PARCEL_INDEX.prepare(
            "UPDATE index_jobs SET state=?,error=?,updated_at=?,metrics_json=?,duration_ms=? WHERE token_id=? AND block_number=? AND state='working' AND attempts=?",
          )
            .bind(
              claim.attempts >= 4 || message.attempts >= 4 ? 'failed' : 'queued',
              'Canonical fetch or thumbnail failed',
              Date.now(),
              JSON.stringify(metrics),
              metrics.totalMs,
              job.token_id,
              job.block_number,
              claim.attempts,
            )
            .run();
          console.error(
            JSON.stringify({
              event: 'parcel_index_failed',
              tokenId: job.token_id,
              attempt: message.attempts,
              ...metrics,
            }),
          );
          message.retry({ delaySeconds: Math.min(3600, 60 * 2 ** message.attempts) });
        }
      }
    } finally {
      await renderer.close();
    }
  },
  async scheduled(_event, env) {
    try {
      await scheduleIndex(env);
    } catch {
      console.error(JSON.stringify({ event: 'index_schedule_failed' }));
      throw new Error('Index scheduling failed');
    }
  },
} satisfies ExportedHandler<IndexerBindings>;
