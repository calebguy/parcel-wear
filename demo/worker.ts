import { z } from 'zod';
import { indexedParcels } from '../worker/parcel-index';
import { demoArtwork, demoThumbnail, DEMO_PARCEL_COUNT } from './fixtures';
import { demoPoster, demoShirt } from './catalog';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(request);
    const json = (value: unknown, status = 200) =>
      Response.json(value, {
        status,
        headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
      });
    if (request.method !== 'GET')
      return json(
        { error: 'Checkout, uploads, and wallet sign-in are unavailable in demo mode.' },
        403,
      );
    if (path === '/api/config')
      return json({ demo: true, ordering: false, gallery: true, posters: true });
    if (path === '/api/printed')
      return json({
        items: [],
        cursor: null,
        total: 0,
        filters: { levels: [], zones: [], combinations: [] },
      });
    if (path === '/api/session') return json({ address: null });
    if (path === '/api/garment') {
      const kind = url.searchParams.get('product') ?? 'shirt';
      if (!['shirt', 'poster'].includes(kind)) return json({ error: 'Unknown demo product.' }, 400);
      return json(kind === 'shirt' ? demoShirt : demoPoster);
    }
    if (path === '/api/explore') {
      try {
        const page = await indexedParcels(env, url);
        return page
          ? json(page)
          : json({ error: 'Demo gallery is empty. Run bun run demo:seed.' }, 503);
      } catch (error) {
        if (error instanceof z.ZodError)
          return json({ error: 'Invalid gallery filter or cursor.' }, 400);
        throw error;
      }
    }
    if (path === '/api/random')
      return json({ id: 1 + Math.floor(Math.random() * DEMO_PARCEL_COUNT) });
    const artwork = path.match(/^\/api\/tokens\/(\d+)$/);
    const thumbnail = path.match(/^\/api\/parcel-media\/demo\/(\d+)\.svg$/);
    const id = Number(artwork?.[1] ?? thumbnail?.[1]);
    if (Number.isInteger(id) && id >= 1 && id <= DEMO_PARCEL_COUNT) {
      if (artwork) return json(demoArtwork(id));
      if (thumbnail)
        return new Response(demoThumbnail(id), {
          headers: {
            'content-type': 'image/svg+xml',
            'cache-control': 'no-cache',
          },
        });
    }
    return json({ error: `Demo mode includes sample parcels 1–${DEMO_PARCEL_COUNT} only.` }, 404);
  },
} satisfies ExportedHandler<DemoEnv>;
