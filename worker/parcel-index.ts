import { z } from 'zod';
import {
  GALLERY_PAGE_SIZE,
  MAX_TOKEN_ID,
  type Parcel,
  type ParcelFacetCount,
} from '../shared/types';
import { HttpError } from './http';

type IndexedParcel = {
  token_id: number;
  name: string;
  traits_json: string;
  image_key: string;
  large_image_key: string;
};
const pageSchema = z.object({
  after: z.coerce.number().int().min(0).default(0),
  page: z.coerce.number().int().min(1).max(MAX_TOKEN_ID).default(1),
  level: z.coerce.number().int().min(0).max(100).optional(),
  zone: z.string().max(100).optional(),
});

export async function indexedParcels(env: Pick<Env, 'PARCEL_INDEX'>, url: URL) {
  if (!env.PARCEL_INDEX) return null;
  const cursor = url.searchParams.get('cursor');
  if (cursor && !cursor.startsWith('index:')) return null;
  const input = pageSchema.parse({
    after: cursor?.slice(6),
    page: url.searchParams.get('page') ?? undefined,
    level: url.searchParams.get('level') ?? undefined,
    zone: url.searchParams.get('zone') ?? undefined,
  });
  const populated = await env.PARCEL_INDEX.prepare('SELECT token_id FROM parcels LIMIT 1').first();
  if (!populated && !cursor) return null;
  const filterValues = [
    input.level ?? null,
    input.level ?? null,
    input.zone ?? null,
    input.zone ?? null,
  ];
  const count = await env.PARCEL_INDEX.prepare(
    `SELECT COUNT(*) AS total, COALESCE(SUM(token_id<=?),0) AS preceding FROM parcels
    WHERE (? IS NULL OR level=?) AND (? IS NULL OR zone=?)`,
  )
    .bind(input.after, ...filterValues)
    .first<{ total: number; preceding: number }>();
  const total = count?.total ?? 0;
  const totalPages = Math.ceil(total / GALLERY_PAGE_SIZE);
  const page = cursor
    ? Math.floor((count?.preceding ?? 0) / GALLERY_PAGE_SIZE) + 1
    : Math.min(input.page, Math.max(1, totalPages));
  const offset = cursor ? 0 : (page - 1) * GALLERY_PAGE_SIZE;
  const result = await env.PARCEL_INDEX.prepare(
    `SELECT token_id,name,traits_json,image_key,large_image_key FROM parcels
    WHERE token_id>? AND (? IS NULL OR level=?) AND (? IS NULL OR zone=?)
    ORDER BY token_id LIMIT ? OFFSET ?`,
  )
    .bind(input.after, ...filterValues, GALLERY_PAGE_SIZE + 1, offset)
    .all<IndexedParcel>();
  const rows = result.results.slice(0, GALLERY_PAGE_SIZE);
  const parcels: Parcel[] = rows.map((row) => ({
    id: row.token_id,
    name: row.name,
    traits: JSON.parse(row.traits_json),
    image: `/api/parcel-media/${row.image_key}`,
    imageSrcSet: `/api/parcel-media/${row.image_key} 776w, /api/parcel-media/${row.large_image_key} 1164w`,
  }));
  const { results: combinations } = await env.PARCEL_INDEX.prepare(
    'SELECT level, zone, COUNT(*) AS count FROM parcels GROUP BY level, zone ORDER BY level, zone',
  ).all<ParcelFacetCount>();
  return {
    parcels,
    cursor: result.results.length > GALLERY_PAGE_SIZE ? `index:${rows.at(-1)!.token_id}` : null,
    page,
    pageSize: GALLERY_PAGE_SIZE,
    total,
    totalPages,
    filters: {
      levels: [...new Set(combinations.flatMap((row) => (row.level === null ? [] : [row.level])))],
      zones: [
        ...new Set(combinations.flatMap((row) => (row.zone === null ? [] : [row.zone]))),
      ].sort(),
      combinations,
    },
  };
}

export async function parcelMedia(env: Env, request: Request) {
  const key = new URL(request.url).pathname.slice('/api/parcel-media/'.length);
  if (!/^canonical\/[a-f0-9]{64}\.png$/.test(key)) throw new HttpError(404, 'Image not found.');
  const object = await env.PARCEL_MEDIA.get(key, {
    onlyIf: { etagDoesNotMatch: request.headers.get('if-none-match') ?? '' },
  });
  if (!object) throw new HttpError(404, 'Image not found.');
  const headers = new Headers({
    'content-type': 'image/png',
    'cache-control': 'public, max-age=31536000, immutable',
    etag: object.httpEtag,
  });
  return new Response('body' in object ? object.body : null, {
    status: 'body' in object ? 200 : 304,
    headers,
  });
}
