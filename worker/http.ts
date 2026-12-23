import { z } from 'zod';

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function readBytes(request: Request, maximum: number): Promise<Uint8Array> {
  if (Number(request.headers.get('content-length')) > maximum)
    throw new HttpError(413, 'This file is too large.');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'A request body is required.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const result = await reader.read();
    if (result.done) break;
    size += result.value.byteLength;
    if (size > maximum) {
      await reader.cancel();
      throw new HttpError(413, 'This file is too large.');
    }
    chunks.push(result.value);
  }
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

export async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  try {
    const bytes = await readBytes(request, 32_768);
    return schema.parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'Please check the submitted information.');
  }
}

export function requireSameOrigin(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin)
    throw new HttpError(403, 'Please submit this request from the site.');
}

export async function takeRateSlot(
  db: D1Database,
  options: { key: string; limit: number; seconds: number },
) {
  const now = Date.now();
  const result = await db
    .prepare(
      `INSERT INTO rate_limits(key,hits,expires) VALUES(?,1,?)
    ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN expires<=? THEN 1 ELSE hits+1 END,
    expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END
    WHERE expires<=? OR hits<? RETURNING hits`,
    )
    .bind(options.key, now + options.seconds * 1000, now, now, now, options.limit)
    .first();
  return result !== null;
}

export function httpsUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
