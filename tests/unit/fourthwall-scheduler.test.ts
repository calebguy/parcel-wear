import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import type { WorkflowStep } from 'cloudflare:workers';
import {
  FourthwallScheduler,
  QueueWaitExpired,
  claimRequest,
  enqueueRequest,
  QUEUE_WAIT_MS,
  type CommerceJob,
} from '../../worker/fourthwall-scheduler';
import { FourthwallRateLimit } from '../../worker/fourthwall-errors';
import { migrateTestDatabase, testDatabase } from '../helpers/database';

let sqlite: Database;
let env: Env;
let now: number;
let clock: ReturnType<typeof spyOn<typeof Date, 'now'>>;
let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>>;
let sentAt: number[];
const step = {
  do: async (_name: string, ...args: unknown[]) => (args.at(-1) as () => Promise<unknown>)(),
  sleepUntil: async (_name: string, timestamp: number) => {
    now = Math.max(now, timestamp);
  },
} as unknown as WorkflowStep;

beforeEach(async () => {
  sqlite = new Database(':memory:');
  await migrateTestDatabase(sqlite);
  now = 1_800_000_000_000;
  clock = spyOn(Date, 'now').mockImplementation(() => now);
  sentAt = [];
  env = {
    DB: testDatabase(sqlite),
    FOURTHWALL_USERNAME: 'test',
    FOURTHWALL_PASSWORD: 'test',
  } as Env;
  fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async () => {
    sentAt.push(now);
    return Response.json({ accepted: true });
  });
});
afterEach(() => {
  fetchSpy.mockRestore();
  clock.mockRestore();
  sqlite.close();
});

function job(id: string, phase: CommerceJob['phase'] = 'preview'): CommerceJob {
  sqlite
    .query(
      `INSERT INTO designs(id,address,token_id,artwork_key,width,height,captured_at,created_at,status,workflow_id)
    VALUES(?,'owner',1,'art',100,100,'today',?, ?,?)`,
    )
    .run(id, now, phase === 'checkout' ? 'queued' : 'preview_queued', id);
  return { designId: id, runId: id, deadline: now + QUEUE_WAIT_MS, phase };
}
function scheduler(id: string) {
  return new FourthwallScheduler(env, step, job(id));
}

test('only one concurrent waiter can acquire a rendering permit', async () => {
  const entries = Array.from({ length: 20 }, (_, index) => ({
    ...job(`job-${index.toString().padStart(2, '0')}`),
    id: `request-${index}`,
    bucket: 'render' as const,
  }));
  await Promise.all(entries.map((entry) => enqueueRequest(env.DB, entry)));
  const claimed = await Promise.all(entries.map((entry) => claimRequest(env.DB, entry)));
  expect(claimed.filter(Boolean)).toHaveLength(1);
});

test('checkout takes priority over an older queued preview', async () => {
  const preview = { ...job('preview'), id: 'preview-request', bucket: 'render' as const };
  await enqueueRequest(env.DB, preview);
  now += 1000;
  const checkout = {
    ...job('checkout', 'checkout'),
    id: 'checkout-request',
    bucket: 'render' as const,
  };
  await enqueueRequest(env.DB, checkout);
  expect([await claimRequest(env.DB, preview), await claimRequest(env.DB, checkout)]).toEqual([
    false,
    true,
  ]);
});

test('equal-priority jobs are served oldest first', async () => {
  const first = { ...job('first'), id: 'first-request', bucket: 'render' as const };
  await enqueueRequest(env.DB, first);
  now += 1000;
  const second = { ...job('second'), id: 'second-request', bucket: 'render' as const };
  await enqueueRequest(env.DB, second);
  expect([await claimRequest(env.DB, second), await claimRequest(env.DB, first)]).toEqual([
    false,
    true,
  ]);
});

test('expired checkout entries do not block live previews', async () => {
  const expired = {
    ...job('old', 'checkout'),
    id: 'old-request',
    bucket: 'render' as const,
    deadline: now,
  };
  await enqueueRequest(env.DB, expired);
  const live = { ...job('live'), id: 'live-request', bucket: 'render' as const };
  await enqueueRequest(env.DB, live);
  expect(await claimRequest(env.DB, live)).toBe(true);
});

for (const [path, interval] of [
  ['/customizations', 16_000],
  ['/media/upload-url', 4000],
] as const) {
  test(`${path} stays paced across minute boundaries`, async () => {
    now += 59_000;
    for (let index = 0; index < 6; index++)
      await scheduler(`job-${index}`).request('send', { path, body: {} });
    expect(sentAt.slice(1).every((time, index) => time - sentAt[index] >= interval)).toBe(true);
  });
}

test('a render backlog does not consume upload capacity', async () => {
  sqlite.query("UPDATE fourthwall_limits SET next_at=? WHERE bucket='render'").run(now + 100_000);
  const start = now;
  await scheduler('upload').request('upload', { path: '/media/upload-url', body: {} });
  expect(sentAt).toEqual([start]);
});

test('429 retries respect Retry-After and do not invoke automatic step retries', async () => {
  const start = now;
  fetchSpy.mockImplementation(async () => {
    sentAt.push(now);
    return sentAt.length === 1
      ? new Response(null, { status: 429, headers: { 'Retry-After': '45' } })
      : Response.json({ accepted: true });
  });
  await scheduler('limited').request('render', { path: '/customizations', body: {} });
  expect(sentAt).toEqual([start, start + 45_000]);
});

test('429 cooldown applies to other jobs in the same bucket', async () => {
  fetchSpy.mockResolvedValue(
    new Response(null, { status: 429, headers: { 'Retry-After': '600' } }),
  );
  const start = now;
  await expect(
    scheduler('limited').request('render', { path: '/customizations', body: {} }),
  ).rejects.toBeInstanceOf(QueueWaitExpired);
  const next = { ...job('next'), id: 'next-request', bucket: 'render' as const };
  await enqueueRequest(env.DB, next);
  now = start + 599_000;
  expect(await claimRequest(env.DB, next)).toBe(false);
});

test('an expired job sends no request', async () => {
  const queued = scheduler('expired');
  now += QUEUE_WAIT_MS;
  await expect(
    queued.request('render', { path: '/customizations', body: {} }),
  ).rejects.toBeInstanceOf(QueueWaitExpired);
  expect(fetchSpy).not.toHaveBeenCalled();
});

test('a full queue stops within five minutes without sending', async () => {
  const start = now;
  sqlite.query("UPDATE fourthwall_limits SET next_at=? WHERE bucket='render'").run(now + 600_000);
  await expect(
    scheduler('busy').request('render', { path: '/customizations', body: {} }),
  ).rejects.toBeInstanceOf(QueueWaitExpired);
  expect({ elapsed: now - start, requests: sentAt.length }).toEqual({
    elapsed: QUEUE_WAIT_MS,
    requests: 0,
  });
});

for (const failure of ['network', 'server'] as const) {
  test(`${failure} failure never retries a product POST`, async () => {
    fetchSpy.mockImplementation(async () => {
      if (failure === 'network') throw new Error('connection lost');
      return new Response(null, { status: 502 });
    });
    const queued = scheduler('uncertain');
    await expect(queued.request('create', { path: '/products', body: {} })).rejects.toThrow();
    await expect(queued.request('create', { path: '/products', body: {} })).rejects.toThrow(
      'reconciliation',
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
}

test('a completed request with a lost step checkpoint is not posted again', async () => {
  const queued = scheduler('completed');
  await queued.request('create', { path: '/products', body: {} });
  await expect(queued.request('create', { path: '/products', body: {} })).rejects.toThrow(
    'reconciliation',
  );
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

test('an old workflow cannot send after its design is assigned a new run', async () => {
  const queued = scheduler('old');
  sqlite.query("UPDATE designs SET workflow_id='replacement' WHERE id='old'").run();
  await expect(queued.request('create', { path: '/products', body: {} })).rejects.toThrow(
    'superseded',
  );
  expect(fetchSpy).not.toHaveBeenCalled();
});

test('Retry-After accepts an HTTP date', () => {
  expect(new FourthwallRateLimit(new Date(now + 90_000).toUTCString()).retryAt).toBe(now + 90_000);
});
for (const header of [null, '', 'invalid', '-1']) {
  test(`Retry-After ${JSON.stringify(header)} falls back to one minute`, () => {
    expect(new FourthwallRateLimit(header).retryAt).toBe(now + 60_000);
  });
}
