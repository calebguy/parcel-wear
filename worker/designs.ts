import { z } from 'zod';
import { tokenIdSchema, assertOwnership } from './ethereum';
import { HttpError, readBytes, readJson, takeRateSlot } from './http';
import { getGarment, shopReady } from './fourthwall';
import type { Design } from '../shared/types';

export const MAX_ARTWORK_BYTES = 16 * 1024 * 1024;
export function pngDimensions(bytes: Uint8Array) {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (
    bytes.length < 33 ||
    signature.some((byte, index) => byte !== bytes[index]) ||
    new TextDecoder().decode(bytes.slice(12, 16)) !== 'IHDR'
  ) {
    throw new HttpError(400, 'Please export your frame as a PNG image.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (
    width < 100 ||
    height < 100 ||
    width * height > 40_000_000 ||
    width > 10_000 ||
    height > 10_000
  )
    throw new HttpError(400, 'The print image has unsupported dimensions.');
  return { width, height };
}
export async function getDesign(env: Env, input: { id: string; address: string }) {
  const design = await env.DB.prepare('SELECT * FROM designs WHERE id=? AND address=?')
    .bind(input.id, input.address)
    .first<
      Design & {
        address: string;
        artwork_key: string;
        width: number;
        height: number;
        color: string;
        size: string;
      }
    >();
  if (!design) throw new HttpError(404, 'This design could not be found.');
  return design;
}
export async function saveDesign(request: Request, env: Env, address: string) {
  if (!(await takeRateSlot(env.DB, { key: `save:${address}`, limit: 10, seconds: 3600 })))
    throw new HttpError(429, 'You have saved several designs. Please try again later.');
  const tokenId = tokenIdSchema.parse(request.headers.get('x-token-id'));
  const id = z.uuid().parse(request.headers.get('x-design-id'));
  const capturedAt = z.iso.datetime().parse(request.headers.get('x-captured-at'));
  const existing = await env.DB.prepare('SELECT id FROM designs WHERE id=? AND address=?')
    .bind(id, address)
    .first();
  if (existing) return Response.json(await getDesign(env, { id, address }));
  await assertOwnership(env, { address, tokenId });
  const bytes = await readBytes(request, MAX_ARTWORK_BYTES);
  const { width, height } = pngDimensions(bytes);
  const key = `${address.toLowerCase()}/${id}/${crypto.randomUUID()}.png`;
  await env.ARTWORK.put(key, bytes, {
    httpMetadata: { contentType: 'image/png' },
    customMetadata: { tokenId: String(tokenId), capturedAt },
  });
  const inserted = await env.DB.prepare(
    'INSERT INTO designs(id,address,token_id,artwork_key,width,height,captured_at,created_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING id',
  )
    .bind(id, address, tokenId, key, width, height, capturedAt, Date.now())
    .first();
  if (!inserted) await env.ARTWORK.delete(key);
  return Response.json(await getDesign(env, { id, address }), { status: 201 });
}
export async function beginProduct(
  request: Request,
  env: Env,
  input: { id: string; address: string },
) {
  if (!shopReady(env)) throw new HttpError(503, 'Ordering opens soon.');
  const selection = await readJson(
    request,
    z.object({ color: z.string().min(1).max(80), size: z.string().min(1).max(40) }),
  );
  const design = await getDesign(env, input);
  if (design.status !== 'saved') return Response.json(design);
  const garment = await getGarment(env);
  if (
    !garment.colors.find((color) => color.name === selection.color)?.sizes.includes(selection.size)
  )
    throw new HttpError(400, 'That color and size are no longer available.');
  if (design.width !== garment.width || design.height !== garment.height)
    throw new HttpError(400, 'Please prepare your print again using the current shirt template.');
  await assertOwnership(env, { address: input.address, tokenId: design.token_id });
  const changed = await env.DB.prepare(
    "UPDATE designs SET status='queued',color=?,size=? WHERE id=? AND status='saved' RETURNING id",
  )
    .bind(selection.color, selection.size, input.id)
    .first();
  if (changed) {
    try {
      await env.PRODUCTS.create({
        id: input.id,
        params: { designId: input.id, address: input.address },
      });
    } catch {
      throw new HttpError(
        503,
        'Your design is saved. Product preparation needs a status check before retrying.',
      );
    }
  }
  return Response.json(await getDesign(env, input), { status: 202 });
}
