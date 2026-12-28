import { uploadSchema, registeredImageSchema } from './fourthwall';
import { FourthwallScheduler, ONCE } from './fourthwall-scheduler';
import type { getDesign } from './designs';

export async function uploadDesignPrints(
  env: Env,
  scheduler: FourthwallScheduler,
  design: Awaited<ReturnType<typeof getDesign>>,
) {
  const prints = [...design.prints];
  const regions: { region: string; imageId: string; placementStrategy: 'FULL_REGION' }[] = [];
  for (const [index, print] of prints.entries()) {
    const operation = index === 0 ? 'artwork' : `artwork-${index}`;
    let imageId = print.image_id;
    if (!imageId) {
      const size = await scheduler.step.do(`${operation}-size`, async () => {
        const file = await env.ARTWORK.head(print.artwork_key);
        if (!file) throw new Error('Saved artwork is missing.');
        return file.size;
      });
      imageId = await registerPng(env, scheduler, {
        operation,
        name: `terraform-${design.token_id}-${design.id}-${print.region}.png`,
        size,
        key: print.artwork_key,
        width: print.width,
        height: print.height,
      });
      prints[index] = { ...print, image_id: imageId };
      await scheduler.step.do(`save-${operation}-reference`, () =>
        env.DB.prepare('UPDATE designs SET prints_json=?,image_id=? WHERE id=? AND workflow_id=?')
          .bind(JSON.stringify(prints), prints[0].image_id, design.id, design.workflow_id)
          .run()
          .then(() => undefined),
      );
    }
    regions.push({ region: print.region, imageId, placementStrategy: 'FULL_REGION' });
  }
  return regions;
}

async function registerPng(
  env: Env,
  scheduler: FourthwallScheduler,
  file: {
    operation: string;
    name: string;
    size: number;
    key?: string;
    bytes?: Uint8Array;
    width: number;
    height: number;
  },
) {
  const upload = uploadSchema.parse(
    await scheduler.request(`${file.operation}-upload-url`, {
      path: '/media/upload-url',
      body: { fileName: file.name, contentType: 'image/png', size: file.size },
    }),
  );
  const uploadUrl = new URL(upload.uploadUrl);
  if (uploadUrl.protocol !== 'https:' || uploadUrl.hostname !== 'storage.googleapis.com')
    throw new Error('Unexpected media upload host.');
  await scheduler.step.do(`${file.operation}-upload-bytes`, ONCE, async () => {
    const body = file.key ? (await env.ARTWORK.get(file.key))?.body : file.bytes;
    if (!body) throw new Error('Saved artwork is missing.');
    const response = await fetch(uploadUrl, {
      method: 'PUT',
      body,
      signal: AbortSignal.timeout(60_000),
      headers: { 'content-type': 'image/png', 'x-goog-content-length-range': `0,${file.size}` },
    });
    if (!response.ok) throw new Error('Artwork upload was not accepted.');
  });
  return registeredImageSchema.parse(
    await scheduler.request(`${file.operation}-register-image`, {
      path: '/media/images',
      body: { fileUrl: upload.fileUrl, width: file.width, height: file.height },
    }),
  ).id;
}

// A transparent image makes the preview renderer include the unprinted side.
// It is never included in the purchasable product's print regions.
const BLANK_PREVIEW_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAYAAABw4pVUAAAAPklEQVR4nO3BMQEAAADCoPVPbQsvoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgKcBnKQAAaZ1lY4AAAAASUVORK5CYII=';
const BLANK_PREVIEW_SIZE = 100;
const BLANK_PREVIEW_CACHE = 'system/blank-preview-image-v1.json';

export async function uploadBlankPreview(env: Env, scheduler: FourthwallScheduler) {
  const cachedId = await scheduler.step.do('find-blank-image', async () => {
    const cached = await env.ARTWORK.get(BLANK_PREVIEW_CACHE);
    return cached ? registeredImageSchema.parse(await cached.json()).id : null;
  });
  if (cachedId) return cachedId;
  const bytes = Uint8Array.from(atob(BLANK_PREVIEW_PNG), (character) => character.charCodeAt(0));
  const id = await registerPng(env, scheduler, {
    operation: 'blank',
    name: 'parcel-wear-blank-preview.png',
    size: bytes.byteLength,
    bytes,
    width: BLANK_PREVIEW_SIZE,
    height: BLANK_PREVIEW_SIZE,
  });
  await scheduler.step.do('cache-blank-image', () =>
    env.ARTWORK.put(BLANK_PREVIEW_CACHE, JSON.stringify({ id }), {
      httpMetadata: { contentType: 'application/json' },
    }).then(() => undefined),
  );
  return id;
}
