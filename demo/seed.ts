import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { demoSeedSql, DEMO_PARCEL_COUNT } from './fixtures';

await mkdir('.wrangler/demo-state', { recursive: true });
const seedFile = resolve('.wrangler/demo-state/seed.sql');
await Bun.write(seedFile, demoSeedSql());
const options = [
  '--config',
  'demo/wrangler.jsonc',
  '--local',
  '--persist-to',
  '.wrangler/demo-state',
];
for (const args of [
  ['d1', 'migrations', 'apply', 'PARCEL_INDEX', ...options],
  ['d1', 'execute', 'PARCEL_INDEX', ...options, '--file', seedFile],
]) {
  const process = Bun.spawn(['bunx', '--no-install', 'wrangler', ...args], {
    stdout: 'inherit',
    stderr: 'inherit',
    env: { ...Bun.env, WRANGLER_SEND_METRICS: 'false' },
  });
  const status = await process.exited;
  if (status !== 0) throw new Error(`Demo database setup failed (${status}).`);
}
console.log(`Seeded ${DEMO_PARCEL_COUNT} synthetic parcels in isolated local demo storage.`);
