import { listPrinted, receiveOrderEvent, syncPrintedOrders } from './printed';
import preview, { isPreviewMode } from './pr-preview';
import { indexedParcels, parcelMedia } from './parcel-index';
import {
  startPreviewSession,
  previewPrincipal,
  designPrincipal,
  claimPreview,
} from './preview-session';
import { z } from 'zod';
import { listDesigns } from './design-history';
import { challenge, verify, logout, sessionAddress, requireSession } from './auth';
import {
  getArtwork,
  getOwnedParcels,
  exploreParcels,
  randomParcel,
  tokenIdSchema,
} from './ethereum';
import { HttpError, requireSameOrigin, takeRateSlot } from './http';
import { getPrintProduct, shopReady } from './fourthwall';
import { saveDesign, designWithGallery, beginProduct, beginPreview } from './designs';
export { ProductWorkflow } from './product-workflow';
export { PreviewWorkflow } from './preview-workflow';

async function route(request: Request, env: Env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!path.startsWith('/api/')) return env.ASSETS.fetch(request);
  if (!['GET', 'POST'].includes(request.method)) throw new HttpError(405, 'Method not supported.');
  if (request.method === 'POST' && path === '/api/webhooks/fourthwall')
    return receiveOrderEvent(request, env);
  if (request.method === 'POST') {
    requireSameOrigin(request);
    const allowed = await takeRateSlot(env.DB, {
      key: `write:${request.headers.get('cf-connecting-ip') || 'local'}`,
      limit: 40,
      seconds: 60,
    });
    if (!allowed) throw new HttpError(429, 'Please wait a moment before trying again.');
  }
  if (request.method === 'GET') {
    if (path === '/api/printed')
      return Response.json(await listPrinted(env.DB, url.searchParams), {
        headers: { 'cache-control': 'public, max-age=30' },
      });
    if (path.startsWith('/api/parcel-media/')) return parcelMedia(env, request);
    if (path === '/api/config')
      return Response.json({
        ordering: shopReady(env),
        posters: Boolean(env.FOURTHWALL_POSTER_TEMPLATE_ID),
        gallery: Boolean(env.ALCHEMY_API_KEY?.trim()),
      });
    if (path === '/api/session')
      return Response.json({ address: await sessionAddress(request, env) });
    if (path === '/api/garment') {
      const product = z.enum(['shirt', 'poster']).parse(url.searchParams.get('product') ?? 'shirt');
      if (product === 'poster' && !env.FOURTHWALL_POSTER_TEMPLATE_ID)
        throw new HttpError(503, 'Poster ordering is not configured.');
      return Response.json(
        await getPrintProduct(
          env,
          product === 'poster' ? env.FOURTHWALL_POSTER_TEMPLATE_ID : env.FOURTHWALL_TEMPLATE_ID,
        ),
      );
    }
    if (path === '/api/designs') {
      const address = await requireSession(request, env);
      return Response.json(
        await listDesigns(env, { address, cursor: url.searchParams.get('cursor') }),
      );
    }
    if (path === '/api/explore' || path === '/api/random') {
      if (
        !(await takeRateSlot(env.DB, {
          key: `explore:${request.headers.get('cf-connecting-ip') || 'local'}`,
          limit: 30,
          seconds: 60,
        }))
      )
        throw new HttpError(429, 'Please wait before loading more parcels.');
      if (path === '/api/random') return Response.json(await randomParcel(env));
      const cursor = url.searchParams.get('cursor');
      if (cursor && cursor.length > 512) throw new HttpError(400, 'Invalid gallery page.');
      return Response.json((await indexedParcels(env, url)) ?? (await exploreParcels(env, cursor)));
    }
    if (path === '/api/parcels') {
      const address = await requireSession(request, env);
      if (!(await takeRateSlot(env.DB, { key: `gallery:${address}`, limit: 20, seconds: 60 })))
        throw new HttpError(429, 'Please wait a moment before loading more parcels.');
      const cursor = url.searchParams.get('cursor');
      if (cursor && cursor.length > 512) throw new HttpError(400, 'Invalid gallery page.');
      return Response.json(await getOwnedParcels(env, { address, cursor }));
    }
    const token = path.match(/^\/api\/tokens\/(\d+)$/);
    if (token) {
      if (
        !(await takeRateSlot(env.DB, {
          key: `read:${request.headers.get('cf-connecting-ip') || 'local'}`,
          limit: 30,
          seconds: 60,
        }))
      )
        throw new HttpError(429, 'Please wait a moment before opening another parcel.');
      return Response.json(await getArtwork(env, tokenIdSchema.parse(token[1])));
    }
    const design = path.match(/^\/api\/designs\/([a-f0-9-]{36})$/);
    if (design)
      return Response.json(
        await designWithGallery(env, {
          id: design[1],
          address: await designPrincipal(request, env, design[1]),
        }),
      );
  } else {
    if (path === '/api/auth/challenge') return challenge(request, env);
    if (path === '/api/auth/verify') return verify(request, env);
    if (path === '/api/auth/logout') return logout(request, env);
    if (path === '/api/preview-session') return startPreviewSession(request, env);
    if (path === '/api/designs') {
      const allowed = await takeRateSlot(env.DB, {
        key: `upload-ip:${request.headers.get('cf-connecting-ip') || 'local'}`,
        limit: 10,
        seconds: 3600,
      });
      if (!allowed) throw new HttpError(429, 'Please wait before saving more previews.');
      return saveDesign(request, env, await previewPrincipal(request, env));
    }
    const preview = path.match(/^\/api\/designs\/([a-f0-9-]{36})\/preview$/);
    if (preview)
      return beginPreview(request, env, {
        id: preview[1],
        address: await designPrincipal(request, env, preview[1]),
      });
    const product = path.match(/^\/api\/designs\/([a-f0-9-]{36})\/product$/);
    if (product) {
      const wallet = await sessionAddress(request, env);
      if (wallet) await claimPreview(request, env, { id: product[1], address: wallet });
      const input = { id: product[1], address: await designPrincipal(request, env, product[1]) };
      return beginProduct(request, env, input);
    }
  }
  throw new HttpError(404, 'This page could not be found.');
}

const SCHEDULER_HISTORY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export default {
  async fetch(request, env, context) {
    if (isPreviewMode(env.APP_MODE)) return preview.fetch(request, env);
    try {
      const isMedia =
        request.method === 'GET' && new URL(request.url).pathname.startsWith('/api/parcel-media/');
      const cached = isMedia ? await caches.default.match(request) : undefined;
      if (cached) return cached;
      const response = await route(request, env);
      if (new URL(request.url).pathname.startsWith('/api/')) {
        if (!response.headers.has('cache-control'))
          response.headers.set('cache-control', 'no-store');
        response.headers.set('x-content-type-options', 'nosniff');
      }
      if (isMedia && response.status === 200)
        context.waitUntil(caches.default.put(request, response.clone()));
      return response;
    } catch (error) {
      const status =
        error instanceof HttpError ? error.status : error instanceof z.ZodError ? 400 : 502;
      const message =
        error instanceof HttpError
          ? error.message
          : status === 400
            ? 'Please check the submitted information.'
            : 'This service is temporarily unavailable. Please try again.';
      console.error(
        JSON.stringify({ event: 'request_failed', path: new URL(request.url).pathname, status }),
      );
      return Response.json(
        { error: message },
        { status, headers: { 'cache-control': 'no-store' } },
      );
    }
  },
  async scheduled(_event, env) {
    if (isPreviewMode(env.APP_MODE)) return;
    await env.DB.batch([
      env.DB.prepare('DELETE FROM printed_events WHERE processed=1 AND created_at<?').bind(
        Date.now() - SCHEDULER_HISTORY_RETENTION_MS,
      ),
      env.DB.prepare('DELETE FROM sessions WHERE expires<?').bind(Date.now()),
      env.DB.prepare('DELETE FROM nonces WHERE expires<?').bind(Date.now()),
      env.DB.prepare('DELETE FROM rate_limits WHERE expires<?').bind(Date.now()),
      env.DB.prepare(
        "DELETE FROM fourthwall_queue WHERE state IN ('done','expired') AND deadline<?",
      ).bind(Date.now() - SCHEDULER_HISTORY_RETENTION_MS),
    ]);
    await syncPrintedOrders(env);
  },
} satisfies ExportedHandler<Env>;
