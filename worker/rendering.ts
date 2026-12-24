import type { WorkflowStep } from 'cloudflare:workers';
import { fourthwall, uploadSchema, registeredImageSchema } from './fourthwall';
import { takeRateSlot } from './http';
import type { getDesign } from './designs';

export const ONCE = { retries: { limit: 0, delay: '1 second' }, timeout: '2 minutes' } as const;
export async function uploadArtwork(env: Env, design: Awaited<ReturnType<typeof getDesign>>) {
  if (design.image_id) return design.image_id;
  const file = await env.ARTWORK.get(design.artwork_key);
  if (!file) throw new Error('Saved artwork is missing.');
  return registerPng(env, {
    name: `terraform-${design.token_id}-${design.id}.png`,
    size: file.size,
    body: file.body,
    width: design.width,
    height: design.height,
  });
}

async function registerPng(
  env: Env,
  file: {
    name: string;
    size: number;
    body: ReadableStream | Uint8Array;
    width: number;
    height: number;
  },
) {
  const upload = uploadSchema.parse(
    await fourthwall(env, {
      path: '/media/upload-url',
      body: { fileName: file.name, contentType: 'image/png', size: file.size },
    }),
  );
  const uploadUrl = new URL(upload.uploadUrl);
  if (uploadUrl.protocol !== 'https:' || uploadUrl.hostname !== 'storage.googleapis.com')
    throw new Error('Unexpected media upload host.');
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    body: file.body,
    signal: AbortSignal.timeout(60_000),
    headers: { 'content-type': 'image/png', 'x-goog-content-length-range': `0,${file.size}` },
  });
  if (!response.ok) throw new Error('Artwork upload was not accepted.');
  return registeredImageSchema.parse(
    await fourthwall(env, {
      path: '/media/images',
      body: { fileUrl: upload.fileUrl, width: file.width, height: file.height },
    }),
  ).id;
}

export async function reserveRenderingSlot(env: Env, step: WorkflowStep) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const available = await step.do(`reserve-slot-${attempt}`, () =>
      takeRateSlot(env.DB, { key: 'fourthwall-products', limit: 4, seconds: 60 }),
    );
    if (available) return;
    if (attempt === 59) throw new Error('Rendering is busy.');
    await step.sleep(`wait-for-slot-${attempt}`, '1 minute');
  }
}

// A transparent image makes the preview renderer include the unprinted side.
// It is never included in the purchasable product's print regions.
const BLANK_PREVIEW_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAYAAABw4pVUAAAAPklEQVR4nO3BMQEAAADCoPVPbQsvoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgKcBnKQAAaZ1lY4AAAAASUVORK5CYII=';
const BLANK_PREVIEW_SIZE = 100;
const BLANK_PREVIEW_CACHE = 'system/blank-preview-image-v1.json';

export async function uploadBlankPreview(env: Env) {
  const cached = await env.ARTWORK.get(BLANK_PREVIEW_CACHE);
  if (cached) return registeredImageSchema.parse(await cached.json()).id;
  const bytes = Uint8Array.from(atob(BLANK_PREVIEW_PNG), (character) => character.charCodeAt(0));
  const id = await registerPng(env, {
    name: 'parcel-wear-blank-preview.png',
    size: bytes.byteLength,
    body: bytes,
    width: BLANK_PREVIEW_SIZE,
    height: BLANK_PREVIEW_SIZE,
  });
  await env.ARTWORK.put(BLANK_PREVIEW_CACHE, JSON.stringify({ id }), {
    httpMetadata: { contentType: 'application/json' },
  });
  return id;
}
