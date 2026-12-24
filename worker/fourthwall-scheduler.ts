import type { WorkflowStep } from 'cloudflare:workers';
import { fourthwall } from './fourthwall';
import { FourthwallRateLimit } from './fourthwall-errors';

export const QUEUE_WAIT_MS = 5 * 60_000;
export const ONCE = { retries: { limit: 0, delay: '1 second' }, timeout: '2 minutes' } as const;
const REQUEST_LEASE_MS = 2 * 60_000;
const POLL_MS = 5000;
const INTERVAL_MS = { render: 16_000, upload: 4000, default: 250 } as const;
type Bucket = keyof typeof INTERVAL_MS;
export type CommerceJob = {
  designId: string;
  runId: string;
  phase: 'preview' | 'checkout';
  deadline: number;
};
type QueueEntry = CommerceJob & { id: string; bucket: Bucket };
export class QueueWaitExpired extends Error {}

function requestBucket(path: string): Bucket {
  if (path === '/customizations' || path === '/products') return 'render';
  return path === '/media/upload-url' ? 'upload' : 'default';
}

export async function enqueueRequest(db: D1Database, entry: QueueEntry) {
  await db
    .prepare(
      `INSERT INTO fourthwall_queue(id,design_id,run_id,bucket,priority,queued_at,deadline)
    SELECT ?,?,?,?,?,?,? FROM designs WHERE id=? AND workflow_id=?
    ON CONFLICT(id) DO NOTHING`,
    )
    .bind(
      entry.id,
      entry.designId,
      entry.runId,
      entry.bucket,
      entry.phase === 'checkout' ? 1 : 0,
      Date.now(),
      entry.deadline,
      entry.designId,
      entry.runId,
    )
    .run();
}

export async function claimRequest(db: D1Database, entry: QueueEntry) {
  const now = Date.now();
  const grant = crypto.randomUUID();
  // Both statements commit together: only the selected waiter can consume this permit.
  const [permit] = await db.batch([
    db
      .prepare(
        `UPDATE fourthwall_limits SET next_at=?,grant_id=?
      WHERE bucket=? AND next_at<=? AND blocked_until<=? AND ?=(
        SELECT q.id FROM fourthwall_queue q JOIN designs d ON d.id=q.design_id
        WHERE q.bucket=? AND q.state='waiting' AND q.deadline>? AND d.workflow_id=q.run_id
        AND d.status IN ('preview_queued','queued','creating')
        ORDER BY q.priority DESC,q.queued_at,q.id LIMIT 1
      ) RETURNING bucket`,
      )
      .bind(
        now + REQUEST_LEASE_MS + INTERVAL_MS[entry.bucket],
        grant,
        entry.bucket,
        now,
        now,
        entry.id,
        entry.bucket,
        now,
      ),
    db
      .prepare(
        `UPDATE fourthwall_queue SET state='running',grant_id=? WHERE id=? AND state='waiting'
      AND EXISTS(SELECT 1 FROM fourthwall_limits WHERE bucket=? AND grant_id=?)`,
      )
      .bind(grant, entry.id, entry.bucket, grant),
  ]);
  return permit.results.length > 0;
}

async function finishRequest(db: D1Database, entry: QueueEntry, retryAt?: number) {
  await db.batch([
    db
      .prepare(
        `UPDATE fourthwall_limits SET next_at=?,blocked_until=MAX(blocked_until,?) WHERE bucket=? AND grant_id=(SELECT grant_id FROM fourthwall_queue WHERE id=?)`,
      )
      .bind(Date.now() + INTERVAL_MS[entry.bucket], retryAt ?? 0, entry.bucket, entry.id),
    db
      .prepare('UPDATE fourthwall_queue SET state=? WHERE id=?')
      .bind(retryAt ? 'waiting' : 'done', entry.id),
  ]);
}

export class FourthwallScheduler {
  constructor(
    private readonly env: Env,
    readonly step: WorkflowStep,
    readonly job: CommerceJob,
  ) {}

  async request(
    name: string,
    request: { path: string; body?: unknown; beforeSend?: () => Promise<void> },
  ): Promise<unknown> {
    const entry = {
      ...this.job,
      id: `${this.job.runId}:${name}`,
      bucket: requestBucket(request.path),
    };
    await this.step.do(`${name}-enqueue`, () => enqueueRequest(this.env.DB, entry));
    for (let attempt = 0; ; attempt++) {
      const result = await this.step.do(`${name}-attempt-${attempt}`, ONCE, async () => {
        const current = await this.env.DB.prepare('SELECT workflow_id FROM designs WHERE id=?')
          .bind(entry.designId)
          .first<{ workflow_id: string }>();
        if (current?.workflow_id !== entry.runId) throw new Error('This job was superseded.');
        if (Date.now() >= entry.deadline) return { kind: 'expired' } as const;
        const queued = await this.env.DB.prepare('SELECT state FROM fourthwall_queue WHERE id=?')
          .bind(entry.id)
          .first<{ state: string }>();
        // A lost step result must never replay an accepted or uncertain external write.
        if (queued?.state !== 'waiting') throw new Error('This request needs reconciliation.');
        if (!(await claimRequest(this.env.DB, entry)))
          return {
            kind: 'waiting',
            wakeAt: Math.min(Date.now() + POLL_MS, entry.deadline),
          } as const;
        try {
          await request.beforeSend?.();
          const data = await fourthwall(this.env, request);
          await finishRequest(this.env.DB, entry);
          return { kind: 'done', json: JSON.stringify(data) } as const;
        } catch (error) {
          if (!(error instanceof FourthwallRateLimit)) throw error;
          await finishRequest(this.env.DB, entry, error.retryAt);
          await this.env.DB.prepare(
            `UPDATE designs SET status=CASE WHEN product_id IS NULL THEN ? ELSE status END,queue_reason='rate_limit'
            WHERE id=? AND workflow_id=? AND status IN ('preview_queued','rendering','queued','creating')`,
          )
            .bind(
              entry.phase === 'checkout' ? 'queued' : 'preview_queued',
              entry.designId,
              entry.runId,
            )
            .run();
          return {
            kind: 'waiting',
            wakeAt: Math.min(Math.max(Date.now() + POLL_MS, error.retryAt), entry.deadline),
          } as const;
        }
      });
      if (result.kind === 'done') return JSON.parse(result.json);
      if (result.kind === 'expired')
        throw new QueueWaitExpired('The queue wait limit was reached.');
      await this.step.sleepUntil(`${name}-wait-${attempt}`, result.wakeAt);
    }
  }
}

export async function recordJobFailure(env: Env, job: CommerceJob, error: unknown) {
  const busy = error instanceof QueueWaitExpired;
  const queuedStatus = job.phase === 'preview' ? 'preview_queued' : 'queued';
  const activeStatus = job.phase === 'preview' ? 'rendering' : 'creating';
  const message = busy
    ? 'The shop is busy. Your design is saved. Try again when you are ready.'
    : 'We could not finish this design. Your artwork is saved. Contact the shop with your design number before retrying.';
  await env.DB.prepare(
    `UPDATE designs SET
    status=CASE WHEN ? AND status=? AND product_id IS NULL THEN ? ELSE 'review' END,
    error=CASE WHEN ? AND status=? AND product_id IS NULL THEN ? ELSE ? END,queue_reason=NULL,queue_deadline=NULL
    WHERE id=? AND workflow_id=? AND status IN (?,?)`,
  )
    .bind(
      busy ? 1 : 0,
      queuedStatus,
      job.phase === 'preview' ? 'preview_busy' : 'checkout_busy',
      busy ? 1 : 0,
      queuedStatus,
      message,
      'We could not finish this design. Your artwork is saved. Contact the shop with your design number before retrying.',
      job.designId,
      job.runId,
      queuedStatus,
      activeStatus,
    )
    .run();
  await env.DB.prepare(
    "UPDATE fourthwall_queue SET state='expired' WHERE run_id=? AND state='waiting'",
  )
    .bind(job.runId)
    .run();
  console.error(
    JSON.stringify({
      event: busy ? 'commerce_queue_expired' : 'commerce_review_needed',
      designId: job.designId,
      runId: job.runId,
      phase: job.phase,
    }),
  );
}
