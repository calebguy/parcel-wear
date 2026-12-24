import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { listDesigns } from '../../worker/design-history';
import { COMFORT_COLORS_TEMPLATE_ID } from '../../shared/shirt-mockups';

let sqlite: Database;
let env: Env;
const owner = '0x0000000000000000000000000000000000000001';
beforeEach(async () => {
  sqlite = new Database(':memory:');
  for (const migration of ['0001_initial.sql', '0002_previews.sql']) {
    sqlite.exec(await Bun.file(new URL(`../../migrations/${migration}`, import.meta.url)).text());
  }
  env = {
    DB: {
      prepare: (sql: string) => ({
        bind: (...args: (string | number)[]) => ({
          all: async () => ({ results: sqlite.query(sql).all(...args) }),
        }),
      }),
    },
  } as unknown as Env;
});
afterEach(() => sqlite.close());
function seedDesign(address: string, createdAt = 1) {
  const id = crypto.randomUUID();
  sqlite
    .query(
      'INSERT INTO designs(id,address,token_id,artwork_key,width,height,captured_at,created_at,template_id,region) VALUES(?,?,1674,?,2250,2700,?,?,?,?)',
    )
    .run(
      id,
      address,
      'private-key',
      '2026-12-24',
      createdAt,
      COMFORT_COLORS_TEMPLATE_ID,
      'front_large',
    );
  return id;
}
test('history includes only the authenticated wallet and exposes summary fields', async () => {
  const id = seedDesign(owner);
  seedDesign('another-wallet');
  const page = await listDesigns(env, { address: owner, cursor: null });
  expect(page).toEqual({
    designs: [
      {
        id,
        token_id: 1674,
        product_kind: 'shirt',
        status: 'saved',
        color: null,
        size: null,
        created_at: 1,
        thumbnail_url: null,
      },
    ],
    cursor: null,
  });
});
test('history pagination has no duplicates or omissions when timestamps match', async () => {
  const ids = Array.from({ length: 25 }, () => seedDesign(owner));
  const first = await listDesigns(env, { address: owner, cursor: null });
  const second = await listDesigns(env, { address: owner, cursor: first.cursor });
  expect({
    count: first.designs.length,
    ids: [...first.designs, ...second.designs].map((design) => design.id),
    end: second.cursor,
  }).toEqual({ count: 20, ids: ids.sort().reverse(), end: null });
});
test('invalid history cursors return a user error', async () => {
  await expect(listDesigns(env, { address: owner, cursor: 'bad-cursor' })).rejects.toMatchObject({
    status: 400,
  });
});
test('history shows a curated product-only shirt thumbnail', async () => {
  const id = seedDesign(owner);
  const mockups = Array.from({ length: 22 }, (_, index) => ({
    url: `https://example.com/${index}.png`,
  }));
  sqlite.query('UPDATE designs SET mockups_json=? WHERE id=?').run(JSON.stringify(mockups), id);
  const page = await listDesigns(env, { address: owner, cursor: null });
  expect(page.designs[0].thumbnail_url).toBe('https://example.com/0.png');
});
test('unknown shirt galleries use a placeholder instead of an unclassified photo', async () => {
  const id = seedDesign(owner);
  sqlite
    .query('UPDATE designs SET mockup_url=? WHERE id=?')
    .run('https://example.com/model.png', id);
  const page = await listDesigns(env, { address: owner, cursor: null });
  expect(page.designs[0].thumbnail_url).toBeNull();
});
