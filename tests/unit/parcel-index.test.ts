import { afterEach, expect, spyOn, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import { decodeMetadata, metadataVersion } from '../../shared/canonical-artwork';
import { indexedParcels, parcelMedia } from '../../worker/parcel-index';
import { scheduleIndex } from '../../indexer/scheduler';
import { testDatabase } from '../helpers/database';
import type { IndexerBindings } from '../../indexer/types';
import { IndexTiming } from '../../indexer/timing';
import { indexParcel } from '../../indexer/store';

const databases: Database[] = [];
afterEach(() => databases.splice(0).forEach((database) => database.close()));
function database() {
  const sqlite = new Database(':memory:');
  databases.push(sqlite);
  sqlite.exec(
    readFileSync(new URL('../../indexer/migrations/0001_index.sql', import.meta.url), 'utf8'),
  );
  sqlite.exec(
    readFileSync(new URL('../../indexer/migrations/0002_timings.sql', import.meta.url), 'utf8'),
  );
  return { sqlite, env: { PARCEL_INDEX: testDatabase(sqlite) } as Env };
}
function seed(sqlite: Database, id: number) {
  sqlite
    .query(`INSERT INTO parcels VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(
      id,
      `Parcel #${id}`,
      id % 2,
      'Holo',
      'Version 2.0',
      '[]',
      100,
      'hash',
      'manifest',
      `canonical/${'a'.repeat(64)}.png`,
      `canonical/${'b'.repeat(64)}.png`,
      Date.now(),
    );
}
test('recognizes V1 metadata without a Version attribute', () => {
  const metadata = decodeMetadata(
    'data:application/json;base64,' +
      btoa(JSON.stringify({ name: 'Level 1 at {0, 0}', version: 'Version 1.0' })),
  );
  expect(metadataVersion(metadata)).toBe('Version 1.0');
});
test('rejects external metadata URLs instead of fetching arbitrary sources', () => {
  expect(() => decodeMetadata('https://example.com/token.json')).toThrow(
    'Unsupported canonical metadata encoding',
  );
});
test('empty index leaves the existing collection fallback available', async () => {
  const { env } = database();
  expect(await indexedParcels(env, new URL('https://parcelwear.com/api/explore'))).toBeNull();
});
test('index pages advance without gaps and publish responsive canonical media', async () => {
  const { sqlite, env } = database();
  for (let id = 1; id <= 123; id++) seed(sqlite, id);
  const first = await indexedParcels(env, new URL('https://parcelwear.com/api/explore'));
  const second = await indexedParcels(
    env,
    new URL(`https://parcelwear.com/api/explore?cursor=${first?.cursor}`),
  );
  expect({
    first: first?.parcels.length,
    next: second?.parcels.map((parcel) => parcel.id),
    end: second?.cursor,
    responsive: first?.parcels.every((parcel) => parcel.imageSrcSet?.includes('1164w')),
  }).toEqual({ first: 120, next: [121, 122, 123], end: null, responsive: true });
});
test('level filters use the index instead of filtering an incomplete fetched page', async () => {
  const { sqlite, env } = database();
  for (let id = 1; id <= 6; id++) seed(sqlite, id);
  const result = await indexedParcels(
    env,
    new URL('https://parcelwear.com/api/explore?level=1&zone=Holo'),
  );
  expect({ ids: result?.parcels.map((parcel) => parcel.id), filters: result?.filters }).toEqual({
    ids: [1, 3, 5],
    filters: {
      levels: [0, 1],
      zones: ['Holo'],
      combinations: [
        { level: 0, zone: 'Holo', count: 3 },
        { level: 1, zone: 'Holo', count: 3 },
      ],
    },
  });
});
test('numbered pages report the full result count and replace the previous page', async () => {
  const { sqlite, env } = database();
  for (let id = 1; id <= 242; id++) seed(sqlite, id);
  const result = await indexedParcels(env, new URL('https://parcelwear.com/api/explore?page=3'));
  expect({
    ids: result?.parcels.map((parcel) => parcel.id),
    page: result?.page,
    pageSize: result?.pageSize,
    total: result?.total,
    totalPages: result?.totalPages,
    cursor: result?.cursor,
  }).toEqual({ ids: [241, 242], page: 3, pageSize: 120, total: 242, totalPages: 3, cursor: null });
});
test('page totals include both filters across the entire index', async () => {
  const { sqlite, env } = database();
  for (let id = 1; id <= 400; id++) seed(sqlite, id);
  sqlite.exec("UPDATE parcels SET zone='Nightrose' WHERE token_id<=252");
  const result = await indexedParcels(
    env,
    new URL('https://parcelwear.com/api/explore?page=2&level=1&zone=Nightrose'),
  );
  expect({
    ids: result?.parcels.map((parcel) => parcel.id),
    total: result?.total,
    pages: result?.totalPages,
  }).toEqual({ ids: [241, 243, 245, 247, 249, 251], total: 126, pages: 2 });
});
test('pages beyond the end resolve to the last available page', async () => {
  const { sqlite, env } = database();
  for (let id = 1; id <= 121; id++) seed(sqlite, id);
  const result = await indexedParcels(env, new URL('https://parcelwear.com/api/explore?page=99'));
  expect({
    ids: result?.parcels.map((parcel) => parcel.id),
    page: result?.page,
    totalPages: result?.totalPages,
  }).toEqual({ ids: [121], page: 2, totalPages: 2 });
});
test('unmatched filters report zero results and no next page', async () => {
  const { sqlite, env } = database();
  seed(sqlite, 1);
  const result = await indexedParcels(
    env,
    new URL('https://parcelwear.com/api/explore?page=2&zone=missing'),
  );
  expect({
    parcels: result?.parcels,
    total: result?.total,
    pages: result?.totalPages,
    cursor: result?.cursor,
  }).toEqual({ parcels: [], total: 0, pages: 0, cursor: null });
});
test.each(['0', '-1', '1.5', 'abc', '999999999'])(
  'rejects invalid gallery page %s',
  async (page) => {
    const { env } = database();
    await expect(
      indexedParcels(env, new URL(`https://parcelwear.com/api/explore?page=${page}`)),
    ).rejects.toThrow();
  },
);
test('raw HTML cannot be served through the public media endpoint', async () => {
  const { env } = database();
  await expect(
    parcelMedia(
      env,
      new Request(`https://parcelwear.com/api/parcel-media/canonical/${'a'.repeat(64)}.html`),
    ),
  ).rejects.toMatchObject({ status: 404 });
});
test('queue publication is recoverable when send fails before the database update', async () => {
  const { sqlite, env } = database();
  sqlite
    .query('INSERT INTO index_jobs(token_id,block_number,block_hash,updated_at) VALUES(1,100,?,?)')
    .run('hash', Date.now());
  let fail = true;
  const sent: unknown[] = [];
  const bindings = {
    ...env,
    REFRESH_ENABLED: 'false',
    INDEX_JOBS: {
      sendBatch: async (jobs: { body: unknown }[]) => {
        if (fail) throw new Error('queue unavailable');
        sent.push(...jobs.map((job) => job.body));
      },
    },
  } as unknown as IndexerBindings;
  await scheduleIndex(bindings).catch(() => undefined);
  fail = false;
  await scheduleIndex(bindings);
  expect({ sent, state: sqlite.query('SELECT state FROM index_jobs').get() }).toEqual({
    sent: [{ token_id: 1, block_number: 100, block_hash: 'hash' }],
    state: { state: 'queued' },
  });
});
test('stale leases can be recovered without republishing completed jobs', async () => {
  const { sqlite, env } = database();
  sqlite.exec(
    "INSERT INTO index_jobs(token_id,block_number,block_hash,state,attempts,updated_at,error) VALUES(1,100,'hash','working',1,0,NULL),(2,100,'hash','done',1,0,NULL)",
  );
  const sent: unknown[] = [];
  await scheduleIndex({
    ...env,
    REFRESH_ENABLED: 'false',
    INDEX_JOBS: {
      sendBatch: async (jobs: { body: unknown }[]) => {
        sent.push(...jobs.map((job) => job.body));
      },
    },
  } as unknown as IndexerBindings);
  expect(sent).toEqual([{ token_id: 1, block_number: 100, block_hash: 'hash' }]);
});

test('an older completed render cannot replace a newer published snapshot', async () => {
  const { publishParcel } = await import('../../indexer/publish');
  const { sqlite, env } = database();
  const record = {
    metadata: { name: 'new', attributes: [] },
    manifest: 'new-manifest',
    image: 'new-image',
    largeImage: 'new-large',
  };
  await publishParcel(env.PARCEL_INDEX, {
    ...record,
    job: { token_id: 1, block_number: 200, block_hash: 'new' },
  });
  await publishParcel(env.PARCEL_INDEX, {
    ...record,
    metadata: { name: 'old', attributes: [] },
    job: { token_id: 1, block_number: 100, block_hash: 'old' },
  });
  expect(sqlite.query('SELECT name,block_number,block_hash FROM parcels').get()).toEqual({
    name: 'new',
    block_number: 200,
    block_hash: 'new',
  });
});

test('keeps canonical metadata fields beyond the searchable subset', () => {
  const metadata = {
    name: 'Level 1 at {0, 0}',
    description: 'Onchain land art',
    animation_url: 'https://tokens.mathcastles.xyz/terraforms/token-html/1',
    attributes: [],
  };
  expect(decodeMetadata('data:application/json;base64,' + btoa(JSON.stringify(metadata)))).toEqual(
    metadata,
  );
});

test('waiting queue messages are not re-enqueued or failed when the backlog is old', async () => {
  const { sqlite, env } = database();
  sqlite.exec(
    "INSERT INTO index_jobs(token_id,block_number,block_hash,state,attempts,updated_at) VALUES(1,100,'hash','queued',0,0),(2,100,'hash','queued',4,0)",
  );
  const sent: unknown[] = [];
  await scheduleIndex({
    ...env,
    REFRESH_ENABLED: 'false',
    INDEX_JOBS: {
      sendBatch: async (jobs: unknown[]) => {
        sent.push(...jobs);
      },
    },
  } as unknown as IndexerBindings);
  expect({ sent, states: sqlite.query('SELECT state FROM index_jobs').all() }).toEqual({
    sent: [],
    states: [{ state: 'queued' }, { state: 'queued' }],
  });
});

test('an expired working lease exhausts its durable attempt budget', async () => {
  const { sqlite, env } = database();
  sqlite.exec(
    "INSERT INTO index_jobs(token_id,block_number,block_hash,state,attempts,updated_at) VALUES(1,100,'hash','working',4,0)",
  );
  await scheduleIndex({ ...env, REFRESH_ENABLED: 'false' } as unknown as IndexerBindings);
  expect(sqlite.query('SELECT state FROM index_jobs').get()).toEqual({ state: 'failed' });
});

test('dispatch sends a bounded batch and leaves excess work pending', async () => {
  const { sqlite, env } = database();
  for (let id = 1; id <= 105; id++)
    sqlite
      .query(
        'INSERT INTO index_jobs(token_id,block_number,block_hash,updated_at) VALUES(?,100,?,?)',
      )
      .run(id, 'hash', Date.now());
  const batches: unknown[][] = [];
  await scheduleIndex({
    ...env,
    REFRESH_ENABLED: 'false',
    INDEX_JOBS: {
      sendBatch: async (jobs: unknown[]) => {
        batches.push(jobs);
      },
    },
  } as unknown as IndexerBindings);
  expect({
    batchSizes: batches.map((batch) => batch.length),
    pending: sqlite.query("SELECT COUNT(*) AS count FROM index_jobs WHERE state='pending'").get(),
  }).toEqual({
    batchSizes: [100],
    pending: { count: 5 },
  });
});

test('reference mismatch cannot publish an image or replace the existing parcel', async () => {
  const { sqlite, env } = database();
  seed(sqlite, 1);
  const canonical = await import('../../indexer/canonical');
  const source = spyOn(canonical, 'canonicalArtwork').mockResolvedValue({
    html: '<html></html>',
    svg: '<svg/>',
    uri: 'raw-uri',
    metadata: { name: 'test' },
    timestamp: 1,
  });
  const written: string[] = [];
  const bindings = {
    ...env,
    VERIFY_THUMBNAILS: 'true',
    PARCEL_MEDIA: {
      put: async (key: string) => {
        written.push(key);
      },
      get: async () => null,
    },
  } as unknown as IndexerBindings;
  try {
    await expect(
      indexParcel(
        bindings,
        { token_id: 1, block_number: 200, block_hash: 'hash' },
        {
          timing: new IndexTiming(),
          renderer: {
            render: async () => ({
              normal: new Uint8Array(),
              large: new Uint8Array(),
              browserVersion: 'test',
            }),
            verify: async () => {
              throw new Error('reference mismatch');
            },
          },
        },
      ),
    ).rejects.toThrow('reference mismatch');
    expect({
      pngWrites: written.filter((key) => key.endsWith('.png')),
      published: sqlite.query('SELECT block_number FROM parcels WHERE token_id=1').get(),
    }).toEqual({ pngWrites: [], published: { block_number: 100 } });
  } finally {
    source.mockRestore();
  }
});

test('a full backlog pauses enumeration without losing the saved cursor', async () => {
  const { sqlite, env } = database();
  sqlite.exec("INSERT INTO index_runs VALUES('run',100,'hash',0,100,'pending',0)");
  for (let id = 1; id <= 500; id++)
    sqlite
      .query(
        "INSERT INTO index_jobs(token_id,block_number,block_hash,state,updated_at) VALUES(?,100,'hash','queued',0)",
      )
      .run(id);
  await scheduleIndex({ ...env, REFRESH_ENABLED: 'false' } as unknown as IndexerBindings);
  expect(sqlite.query('SELECT next_index,state FROM index_runs').get()).toEqual({
    next_index: 0,
    state: 'pending',
  });
});

test('dispatch cannot move an already claimed message back to queued', async () => {
  const { sqlite, env } = database();
  sqlite.exec(
    "INSERT INTO index_jobs(token_id,block_number,block_hash,updated_at) VALUES(1,100,'hash',0)",
  );
  await scheduleIndex({
    ...env,
    REFRESH_ENABLED: 'false',
    INDEX_JOBS: {
      sendBatch: async () => {
        sqlite.exec("UPDATE index_jobs SET state='working',attempts=1");
      },
    },
  } as unknown as IndexerBindings);
  expect(sqlite.query('SELECT state,attempts FROM index_jobs').get()).toEqual({
    state: 'working',
    attempts: 1,
  });
});

test('facet counts include every level and zone beyond the filtered result page', async () => {
  const { sqlite, env } = database();
  for (let id = 1; id <= 200; id++) seed(sqlite, id);
  sqlite.exec("UPDATE parcels SET zone='Nightrose' WHERE token_id<=132");
  const result = await indexedParcels(
    env,
    new URL('https://parcelwear.com/api/explore?level=1&zone=Nightrose'),
  );
  expect(result?.filters.combinations).toEqual([
    { level: 0, zone: 'Holo', count: 34 },
    { level: 0, zone: 'Nightrose', count: 66 },
    { level: 1, zone: 'Holo', count: 34 },
    { level: 1, zone: 'Nightrose', count: 66 },
  ]);
});
