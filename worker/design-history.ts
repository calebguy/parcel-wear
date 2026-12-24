import { z } from 'zod';
import type { Design, DesignHistoryPage } from '../shared/types';
import { productOnlyShirtMockups } from '../shared/shirt-mockups';
import { mockupSchema } from './fourthwall';
import { HttpError } from './http';

const PAGE_SIZE = 20;
const cursorSchema = z.object({ createdAt: z.number().int().nonnegative(), id: z.uuid() });
type HistoryRow = Pick<
  Design,
  'id' | 'token_id' | 'status' | 'color' | 'size' | 'region' | 'template_id' | 'mockup_url'
> & {
  created_at: number;
  mockups_json: string;
};

function parseCursor(cursor: string | null) {
  if (!cursor) return null;
  try {
    if (cursor.length > 256) throw new Error('Cursor too long');
    return cursorSchema.parse(JSON.parse(atob(cursor)));
  } catch {
    throw new HttpError(400, 'Invalid design history page.');
  }
}

export async function listDesigns(
  env: Env,
  input: { address: string; cursor: string | null },
): Promise<DesignHistoryPage> {
  const cursor = parseCursor(input.cursor);
  const columns =
    'id,token_id,status,color,size,region,template_id,mockup_url,mockups_json,created_at';
  const query = cursor
    ? env.DB.prepare(
        `SELECT ${columns} FROM designs WHERE address=? AND (created_at<? OR (created_at=? AND id<?)) ORDER BY created_at DESC,id DESC LIMIT ?`,
      ).bind(input.address, cursor.createdAt, cursor.createdAt, cursor.id, PAGE_SIZE + 1)
    : env.DB.prepare(
        `SELECT ${columns} FROM designs WHERE address=? ORDER BY created_at DESC,id DESC LIMIT ?`,
      ).bind(input.address, PAGE_SIZE + 1);
  const { results } = await query.all<HistoryRow>();
  const rows = results.slice(0, PAGE_SIZE);
  const last = rows.at(-1);
  return {
    designs: rows.map((row) => {
      const kind = row.region === 'default' ? 'poster' : 'shirt';
      const parsed = z.array(mockupSchema).parse(JSON.parse(row.mockups_json || '[]'));
      const images = parsed.length ? parsed : row.mockup_url ? [{ url: row.mockup_url }] : [];
      const curated = kind === 'shirt' ? productOnlyShirtMockups(images, row.template_id) : images;
      return {
        id: row.id,
        token_id: row.token_id,
        product_kind: kind,
        status: row.status,
        color: row.color,
        size: row.size,
        created_at: row.created_at,
        thumbnail_url: curated[0]?.url ?? null,
      };
    }),
    cursor:
      results.length > PAGE_SIZE && last
        ? btoa(JSON.stringify({ createdAt: last.created_at, id: last.id }))
        : null,
  };
}
