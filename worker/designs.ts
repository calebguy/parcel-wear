import { z } from 'zod';
import { tokenIdSchema } from './ethereum';
import { HttpError, readBytes, readJson, takeRateSlot } from './http';
import {
  getPrintProduct,
  shopReady,
  selectedRegion,
  fourthwall,
  productMockups,
  mockupSchema,
} from './fourthwall';
import { QUEUE_WAIT_MS } from './fourthwall-scheduler';
import type { Design } from '../shared/types';
import {
  placementSchema,
  printSelectionSchema,
  savedPrintsSchema,
  validatePrints,
  type SavedPrint,
} from './design-prints';

export const MAX_ARTWORK_BYTES = 16 * 1024 * 1024;
const MULTIPART_OVERHEAD_BYTES = 8192;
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
export function parsePlacement(value: string | null) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value ?? '{}');
  } catch {
    throw new HttpError(400, 'Invalid print placement.');
  }
  return placementSchema.parse(parsed);
}
export async function getDesign(env: Env, input: { id: string; address: string }) {
  let design = await env.DB.prepare('SELECT * FROM designs WHERE id=? AND address=?')
    .bind(input.id, input.address)
    .first<
      Design & {
        workflow_id: string | null;
        address: string;
        artwork_key: string;
        width: number;
        height: number;
        color: string;
        size: string;
        product_id: string | null;
        template_id: string | null;
        region: string | null;
        placement_json: string | null;
        prints_json: string | null;
        image_id: string | null;
        customization_id: string | null;
        mockups_json: string;
      }
    >();
  if (!design) throw new HttpError(404, 'This design could not be found.');
  if (
    ['preview_queued', 'queued'].includes(design.status) &&
    design.queue_deadline &&
    design.queue_deadline <= Date.now()
  ) {
    const expired = await env.DB.prepare(
      `UPDATE designs SET
    status=CASE WHEN status='preview_queued' THEN 'preview_busy' ELSE 'checkout_busy' END,
    queue_reason=NULL,queue_deadline=NULL,error='The shop is busy. Your design is saved. Try again when you are ready.'
    WHERE id=? AND address=? AND status IN ('preview_queued','queued') AND queue_deadline<=?
    AND product_id IS NULL AND NOT EXISTS (
      SELECT 1 FROM fourthwall_queue WHERE run_id=designs.workflow_id AND state='running'
    ) RETURNING *`,
    )
      .bind(input.id, input.address, Date.now())
      .first<typeof design>();
    if (expired) design = expired;
  }
  const prints: SavedPrint[] = design.prints_json
    ? savedPrintsSchema.parse(JSON.parse(design.prints_json))
    : [
        {
          region: design.region ?? '',
          placement: design.placement_json ? parsePlacement(design.placement_json) : null,
          width: design.width,
          height: design.height,
          artwork_key: design.artwork_key,
          image_id: design.image_id,
        },
      ];
  return {
    ...design,
    prints,
    product_kind: design.region === 'default' ? ('poster' as const) : ('shirt' as const),
    placement: design.placement_json ? parsePlacement(design.placement_json) : null,
    mockups: z.array(mockupSchema).parse(JSON.parse(design.mockups_json || '[]')),
  };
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
  const templateId = z.string().min(1).parse(request.headers.get('x-template-id'));
  const regionId = z.string().min(1).parse(request.headers.get('x-region-id'));
  const placement = parsePlacement(request.headers.get('x-placement'));
  const garment = await getPrintProduct(env, templateId);
  if (garment.id !== templateId)
    throw new HttpError(400, 'The product template changed. Please refresh.');
  const size = z.string().min(1).max(40).nullable().parse(request.headers.get('x-print-size'));
  if (garment.kind === 'poster' && !size)
    throw new HttpError(400, 'Choose a poster size before saving the print.');
  const region = selectedRegion(garment, regionId, size);
  const files = await readPrintFiles(request, { region: regionId, placement });
  const prints = files.map(({ selection, bytes }) => ({
    ...selection,
    ...pngDimensions(bytes),
    artwork_key: `${address.toLowerCase()}/${id}/${crypto.randomUUID()}.png`,
    image_id: null,
  }));
  validatePrints({ product: garment, prints, size });
  const primary = prints[0];
  if (
    primary.region !== region.id ||
    JSON.stringify(primary.placement) !== JSON.stringify(placement)
  )
    throw new HttpError(400, 'The primary print does not match the design.');
  for (const [index, print] of prints.entries()) {
    await env.ARTWORK.put(print.artwork_key, files[index].bytes, {
      httpMetadata: { contentType: 'image/png' },
      customMetadata: { tokenId: String(tokenId), capturedAt },
    });
  }
  const inserted = await env.DB.prepare(
    'INSERT INTO designs(id,address,token_id,artwork_key,width,height,captured_at,created_at,template_id,region,placement_json,size,prints_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING id',
  )
    .bind(
      id,
      address,
      tokenId,
      primary.artwork_key,
      primary.width,
      primary.height,
      capturedAt,
      Date.now(),
      templateId,
      regionId,
      JSON.stringify(placement),
      size,
      JSON.stringify(prints),
    )
    .first();
  if (!inserted) await env.ARTWORK.delete(prints.map((print) => print.artwork_key));
  return Response.json(await getDesign(env, { id, address }), { status: 201 });
}
async function readPrintFiles(request: Request, primary: z.infer<typeof printSelectionSchema>) {
  if (!request.headers.get('content-type')?.startsWith('multipart/form-data'))
    return [{ selection: primary, bytes: await readBytes(request, MAX_ARTWORK_BYTES) }];
  const bytes = await readBytes(request, MAX_ARTWORK_BYTES * 2 + MULTIPART_OVERHEAD_BYTES);
  let form: FormData;
  let metadata: unknown;
  try {
    form = await new Response(bytes, {
      headers: { 'content-type': request.headers.get('content-type')! },
    }).formData();
    metadata = JSON.parse(String(form.get('prints')));
  } catch {
    throw new HttpError(400, 'Invalid print sides.');
  }
  const selections = z.array(printSelectionSchema).length(2).parse(metadata);
  if ([...form.keys()].length !== 3) throw new HttpError(400, 'Unexpected print files.');
  return Promise.all(
    selections.map(async (selection, index) => {
      const file = form.get(`print-${index}`);
      if (!file || typeof file === 'string') throw new HttpError(400, 'A print image is missing.');
      if (file.size > MAX_ARTWORK_BYTES) throw new HttpError(413, 'This file is too large.');
      return { selection, bytes: new Uint8Array(await file.arrayBuffer()) };
    }),
  );
}
export async function beginPreview(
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
  if (!['saved', 'preview_busy'].includes(design.status)) return Response.json(design);
  const garment = await getPrintProduct(env, design.template_id ?? env.FOURTHWALL_TEMPLATE_ID);
  validateSelection(garment, selection);
  if (design.size && design.size !== selection.size)
    throw new HttpError(409, 'The saved print has a different size. Generate a new preview.');
  const region = selectedRegion(garment, design.region ?? '', selection.size);
  if (
    design.template_id !== garment.id ||
    design.width !== region.width ||
    design.height !== region.height
  )
    throw new HttpError(400, 'Please prepare your print again using the current product template.');
  validatePrints({ product: garment, prints: design.prints, size: selection.size });
  const runId = crypto.randomUUID();
  const changed = await env.DB.prepare(
    "UPDATE designs SET status='preview_queued',color=?,size=?,workflow_id=?,queue_deadline=?,queue_reason=NULL,error=NULL WHERE id=? AND status IN ('saved','preview_busy') RETURNING id",
  )
    .bind(selection.color, selection.size, runId, Date.now() + QUEUE_WAIT_MS, input.id)
    .first();
  if (changed) {
    try {
      await env.PREVIEWS.create({
        id: runId,
        params: { designId: input.id, address: input.address, runId },
      });
    } catch {
      throw new HttpError(
        503,
        'Your artwork is saved. Preview preparation needs a status check before retrying.',
      );
    }
  }
  return Response.json(await getDesign(env, input), { status: 202 });
}
function validateSelection(
  garment: Awaited<ReturnType<typeof getPrintProduct>>,
  selection: { color: string; size: string },
) {
  if (
    !garment.colors.find((color) => color.name === selection.color)?.sizes.includes(selection.size)
  )
    throw new HttpError(400, 'That color and size are no longer available.');
}
export async function beginProduct(
  request: Request,
  env: Env,
  input: { id: string; address: string },
) {
  if (!shopReady(env)) throw new HttpError(503, 'Ordering opens soon.');
  const design = await getDesign(env, input);
  if (!['saved', 'preview_busy', 'preview_ready', 'checkout_busy'].includes(design.status))
    return Response.json(design);
  const selection = await readJson(
    request,
    z.object({
      color: z.string().min(1).max(80),
      size: z.string().min(1).max(40),
      region: z.string().min(1).max(80),
    }),
  );
  if (
    (design.color && selection.color !== design.color) ||
    (design.size && selection.size !== design.size) ||
    selection.region !== design.region
  )
    throw new HttpError(409, 'Your selection changed. Prepare a new design first.');
  const garment = await getPrintProduct(env, design.template_id ?? env.FOURTHWALL_TEMPLATE_ID);
  validateSelection(garment, selection);
  const region = selectedRegion(garment, selection.region, selection.size);
  if (region.width !== design.width || region.height !== design.height)
    throw new HttpError(409, 'Print dimensions changed. Prepare a new design first.');
  if (garment.id !== design.template_id)
    throw new HttpError(409, 'The product template changed. Prepare a new design first.');
  validatePrints({ product: garment, prints: design.prints, size: selection.size });
  const runId = crypto.randomUUID();
  const changed = await env.DB.prepare(
    "UPDATE designs SET status='queued',color=?,size=?,workflow_id=?,queue_deadline=?,queue_reason=NULL,error=NULL WHERE id=? AND address=? AND status IN ('saved','preview_busy','preview_ready','checkout_busy') RETURNING id",
  )
    .bind(
      selection.color,
      selection.size,
      runId,
      Date.now() + QUEUE_WAIT_MS,
      input.id,
      input.address,
    )
    .first();
  if (changed) {
    try {
      await env.PRODUCTS.create({
        id: runId,
        params: { designId: input.id, address: input.address, runId },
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
export async function designWithGallery(env: Env, input: { id: string; address: string }) {
  const design = await getDesign(env, input);
  if (design.status !== 'ready' || !design.product_id || design.mockups.length) return design;
  try {
    const product = await fourthwall(env, {
      path: `/products/${encodeURIComponent(design.product_id)}`,
    });
    const mockups = productMockups(product, { color: design.color, size: design.size });
    if (mockups.length) {
      await env.DB.prepare('UPDATE designs SET mockups_json=? WHERE id=?')
        .bind(JSON.stringify(mockups), input.id)
        .run();
      return { ...design, mockups };
    }
  } catch {
    // Older designs remain viewable if Fourthwall is temporarily unavailable.
  }
  return design;
}
