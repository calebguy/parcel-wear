import { publishParcel } from './publish';
import { canonicalArtwork } from './canonical';
import { ThumbnailRenderer, THUMBNAIL_POLICY } from './thumbnail';
import { completeAll, type IndexTiming } from './timing';
import type { IndexJob, IndexerBindings } from './types';

async function storeContent(
  bucket: R2Bucket,
  input: { body: string | Uint8Array; extension: string; contentType: string },
) {
  const bytes = typeof input.body === 'string' ? new TextEncoder().encode(input.body) : input.body;
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  const hash = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  const key = `canonical/${hash}.${input.extension}`;
  await bucket.put(key, bytes, {
    httpMetadata: {
      contentType: input.contentType,
      cacheControl: 'public, max-age=31536000, immutable',
    },
  });
  return key;
}

export async function indexParcel(
  env: IndexerBindings,
  job: IndexJob,
  context: { renderer: Pick<ThumbnailRenderer, 'render' | 'verify'>; timing: IndexTiming },
) {
  const { renderer, timing } = context;
  const source = await timing.measure('canonicalFetch', () =>
    canonicalArtwork(env.ALCHEMY_API_KEY, job, timing),
  );
  const [html, svg, tokenURI, metadata] = await timing.measure('sourceStorage', () =>
    completeAll([
      storeContent(env.PARCEL_MEDIA, {
        body: source.html,
        extension: 'html',
        contentType: 'text/html; charset=utf-8',
      }),
      storeContent(env.PARCEL_MEDIA, {
        body: source.svg,
        extension: 'svg',
        contentType: 'image/svg+xml',
      }),
      storeContent(env.PARCEL_MEDIA, {
        body: source.uri,
        extension: 'txt',
        contentType: 'text/plain; charset=utf-8',
      }),
      storeContent(env.PARCEL_MEDIA, {
        body: JSON.stringify(source.metadata),
        extension: 'json',
        contentType: 'application/json',
      }),
    ]),
  );
  const previousRow = await env.PARCEL_INDEX.prepare(
    'SELECT manifest_key FROM parcels WHERE token_id=?',
  )
    .bind(job.token_id)
    .first<{ manifest_key: string }>();
  const previousObject = previousRow ? await env.PARCEL_MEDIA.get(previousRow.manifest_key) : null;
  const previous = await previousObject?.json<{
    svg: string;
    thumbnailPolicy: string;
    image: string;
    largeImage: string;
    browser: string;
  }>();
  let image: string;
  let largeImage: string;
  let browserVersion: string;
  if (
    env.VERIFY_THUMBNAILS !== 'true' &&
    previous?.svg === svg &&
    previous.thumbnailPolicy === THUMBNAIL_POLICY
  ) {
    timing.thumbnailReused = true;
    image = previous.image;
    largeImage = previous.largeImage;
    browserVersion = previous.browser;
  } else {
    const thumbnails = await timing.measure('render', () => renderer.render(source.svg, timing));
    if (env.VERIFY_THUMBNAILS === 'true') {
      await timing.measure('referenceVerification', () => renderer.verify(source.svg, thumbnails));
      timing.verified = true;
    }
    [image, largeImage] = await timing.measure('thumbnailStorage', () =>
      completeAll([
        storeContent(env.PARCEL_MEDIA, {
          body: thumbnails.normal,
          extension: 'png',
          contentType: 'image/png',
        }),
        storeContent(env.PARCEL_MEDIA, {
          body: thumbnails.large,
          extension: 'png',
          contentType: 'image/png',
        }),
      ]),
    );
    browserVersion = thumbnails.browserVersion;
  }
  const manifest = await timing.measure('manifestStorage', () =>
    storeContent(env.PARCEL_MEDIA, {
      body: JSON.stringify({
        tokenId: job.token_id,
        block: job.block_number,
        blockHash: job.block_hash,
        blockTimestamp: source.timestamp,
        html,
        svg,
        metadata,
        tokenURI,
        image,
        largeImage,
        thumbnailPolicy: THUMBNAIL_POLICY,
        browser: browserVersion,
        dimensions: [
          [776, 1120],
          [1164, 1680],
        ],
        capturedAt: new Date().toISOString(),
      }),
      extension: 'json',
      contentType: 'application/json',
    }),
  );
  await timing.measure('publish', () =>
    publishParcel(env.PARCEL_INDEX, {
      job,
      metadata: source.metadata,
      manifest,
      image,
      largeImage,
    }),
  );
}
