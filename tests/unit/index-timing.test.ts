import { expect, test } from 'bun:test';
import { IndexTiming, completeAll } from '../../indexer/timing';

test('a failed parallel operation waits for its siblings before returning', async () => {
  const finished: string[] = [];
  let release: () => void = () => {};
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const result = completeAll([
    Promise.reject(new Error('provider failed')),
    waiting.then(() => {
      finished.push('sibling');
    }),
  ]).catch(() => {
    finished.push('returned');
  });
  await Promise.resolve();
  release();
  await result;
  expect(finished).toEqual(['sibling', 'returned']);
});

test('timings preserve the failing stage without recording provider credentials', async () => {
  const timing = new IndexTiming();
  await timing
    .measure('canonicalFetch', () =>
      timing.measure('tokenSVG', async () => {
        throw new Error('https://provider.invalid/private-key');
      }),
    )
    .catch(() => {});
  expect({
    stage: timing.failureStage,
    leaked: JSON.stringify(timing.snapshot()).includes('private-key'),
  }).toEqual({ stage: 'tokenSVG', leaked: false });
});
