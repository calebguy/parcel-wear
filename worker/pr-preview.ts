import { HttpError, readBytes, takeRateSlot } from './http';

const PUBLIC_API = 'https://parcelwear.com';
const SECOND = 1000;
const MAX_PUBLIC_RESPONSE_BYTES = 16 * 1024 * 1024;

export type PreviewBindings = Pick<Env, 'ASSETS' | 'DB' | 'ARTWORK'>;

export function isPreviewMode(mode: string) {
  return mode === 'preview';
}

export function publicResource(url: URL) {
  const path = url.pathname;
  const upstream = new URL(path, PUBLIC_API);
  if (path === '/api/explore') {
    for (const key of ['cursor', 'page', 'level', 'zone']) {
      const value = url.searchParams.get(key);
      if (value !== null) {
        if (value.length > 512) throw new HttpError(400, 'Invalid gallery filter.');
        upstream.searchParams.set(key, value);
      }
    }
    return { url: upstream, seconds: 60 };
  }
  if (path === '/api/printed') {
    for (const key of ['cursor', 'level', 'zone', 'parcel']) {
      const value = url.searchParams.get(key);
      if (value && value.length > 256) throw new HttpError(400, 'Invalid printed gallery filter.');
      if (value) upstream.searchParams.set(key, value);
    }
    return { url: upstream, seconds: 30 };
  }
  if (path === '/api/garment') {
    const product = url.searchParams.get('product') ?? 'shirt';
    if (!['shirt', 'poster'].includes(product)) throw new HttpError(400, 'Unknown product.');
    upstream.searchParams.set('product', product);
    return { url: upstream, seconds: 300 };
  }
  if (path === '/api/random') return { url: upstream, seconds: 0 };
  if (/^\/api\/tokens\/\d{1,5}$/.test(path)) return { url: upstream, seconds: 60 };
  if (/^\/api\/parcel-media\/canonical\/[a-f0-9]{64}\.png$/.test(path))
    return { url: upstream, seconds: 86_400 };
  throw new HttpError(404, 'This endpoint is unavailable in PR previews.');
}

async function cachedPublicResponse(
  env: PreviewBindings,
  resource: ReturnType<typeof publicResource>,
) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(resource.url.href));
  const key = `public-v1/${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
  if (resource.seconds) {
    const cached = await env.ARTWORK.get(key);
    if (cached && Number(cached.customMetadata?.expires) > Date.now())
      return new Response(cached.body, {
        headers: { 'content-type': cached.httpMetadata?.contentType ?? 'application/json' },
      });
  }
  // Forward only public GETs; browser cookies and authorization never reach production.
  const upstream = await fetch(resource.url, {
    method: 'GET',
    redirect: 'error',
    headers: { accept: 'application/json, image/png' },
    signal: AbortSignal.timeout(20_000),
  });
  const contentType = upstream.headers.get('content-type') ?? 'application/json';
  const body = await readBytes(
    new Request('https://preview.invalid/cache', { method: 'POST', body: upstream.body }),
    MAX_PUBLIC_RESPONSE_BYTES,
  );
  if (upstream.ok && resource.seconds)
    await env.ARTWORK.put(key, body, {
      httpMetadata: { contentType },
      customMetadata: { expires: String(Date.now() + resource.seconds * SECOND) },
    });
  return new Response(body, {
    status: upstream.status,
    headers: { 'content-type': contentType },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      const asset = await env.ASSETS.fetch(request);
      const response = new Response(asset.body, asset);
      response.headers.set('x-robots-tag', 'noindex, nofollow');
      return response;
    }
    try {
      if (request.method !== 'GET')
        throw new HttpError(403, 'Checkout, uploads, and sign-in are disabled in PR previews.');
      if (url.pathname === '/api/config')
        return Response.json({ preview: true, ordering: false, gallery: true, posters: true });
      if (url.pathname === '/api/session') return Response.json({ address: null });
      if (url.pathname === '/api/health') {
        await env.DB.prepare('SELECT 1 FROM rate_limits LIMIT 1').first();
        await env.ARTWORK.list({ limit: 1 });
        return Response.json({ preview: true, ordering: false, storage: 'ready' });
      }
      const resource = publicResource(url);
      if (!url.pathname.startsWith('/api/parcel-media/')) {
        const allowed = await takeRateSlot(env.DB, {
          key: `preview:${request.headers.get('cf-connecting-ip') ?? 'local'}`,
          limit: 120,
          seconds: 60,
        });
        if (!allowed) throw new HttpError(429, 'Please wait before loading more artwork.');
      }
      const response = await cachedPublicResponse(env, resource);
      response.headers.set('cache-control', 'no-store');
      response.headers.set('x-content-type-options', 'nosniff');
      return response;
    } catch (error) {
      return Response.json(
        {
          error:
            error instanceof HttpError
              ? error.message
              : 'Live artwork is temporarily unavailable. Please try again.',
        },
        {
          status: error instanceof HttpError ? error.status : 502,
          headers: { 'cache-control': 'no-store' },
        },
      );
    }
  },
} satisfies ExportedHandler<PreviewBindings>;
