import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import { demoArtwork, demoSeedSql, DEMO_PARCEL_COUNT } from '../../demo/fixtures';
import { indexedParcels } from '../../worker/parcel-index';
import { testDatabase } from '../helpers/database';

test('demo seed is deterministic and repeatable with the real gallery schema', async () => {
  const database = new Database(':memory:');
  try {
    database.exec(
      readFileSync(new URL('../../indexer/migrations/0001_index.sql', import.meta.url), 'utf8'),
    );
    database.exec(demoSeedSql());
    database.exec(demoSeedSql());
    const page = await indexedParcels(
      { PARCEL_INDEX: testDatabase(database) },
      new URL('https://demo.invalid/api/explore'),
    );
    expect(page?.total).toBe(DEMO_PARCEL_COUNT);
    expect(page?.filters.zones).toEqual(['Ember', 'Meadow', 'Tide']);
    expect(page?.parcels[0].image).toBe('/api/parcel-media/demo/1.svg');
  } finally {
    database.close();
  }
});

test('demo artwork is deterministic, self-contained and compatible with the capture grid', () => {
  const artwork = demoArtwork(3);
  expect(artwork).toEqual(demoArtwork(3));
  expect(artwork.html.match(/<p>/g)).toHaveLength(1024);
  expect(artwork.html).toContain('class="r"');
  expect(artwork.html).not.toContain('src="https:');
  expect(artwork.block).toBe('0');
});
