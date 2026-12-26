import { sessionAddress } from './auth';
import { assertOwnership } from './ethereum';
import { HttpError } from './http';

const GUEST_SECONDS = 12 * 60 * 60;
async function guestKey(request: Request) {
  const value = request.headers
    .get('cookie')
    ?.match(/(?:^|;\s*)parcel_preview=([a-f0-9-]{36})(?:;|$)/)?.[1];
  if (!value) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
export async function guestPrincipal(request: Request, env: Env) {
  const key = await guestKey(request);
  if (!key) return null;
  const row = await env.DB.prepare('SELECT address FROM sessions WHERE id=? AND expires>?')
    .bind(key, Date.now())
    .first<{ address: string }>();
  return row?.address.startsWith('guest:') ? row.address : null;
}
export async function startPreviewSession(request: Request, env: Env) {
  if (await guestPrincipal(request, env)) return Response.json({ ready: true });
  const token = crypto.randomUUID();
  const key = await guestKey(
    new Request(request.url, { headers: { cookie: `parcel_preview=${token}` } }),
  );
  await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?)')
    .bind(key, `guest:${crypto.randomUUID()}`, Date.now() + GUEST_SECONDS * 1000)
    .run();
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return Response.json(
    { ready: true },
    {
      headers: {
        'set-cookie': `parcel_preview=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${GUEST_SECONDS}${secure}`,
      },
    },
  );
}
export async function previewPrincipal(request: Request, env: Env) {
  const principal = (await guestPrincipal(request, env)) ?? (await sessionAddress(request, env));
  if (!principal) throw new HttpError(401, 'Start a preview session to continue.');
  return principal;
}
export async function designPrincipal(request: Request, env: Env, id: string) {
  const wallet = await sessionAddress(request, env);
  const guest = await guestPrincipal(request, env);
  const row = await env.DB.prepare(
    'SELECT address FROM designs WHERE id=? AND (address=? OR address=?)',
  )
    .bind(id, wallet ?? '', guest ?? '')
    .first<{ address: string }>();
  if (!row) throw new HttpError(404, 'This design could not be found.');
  return row.address;
}
export async function claimPreview(
  request: Request,
  env: Env,
  input: { id: string; address: string },
) {
  const principal = await designPrincipal(request, env, input.id);
  if (principal === input.address) return;
  const row = await env.DB.prepare('SELECT token_id,status FROM designs WHERE id=? AND address=?')
    .bind(input.id, principal)
    .first<{ token_id: number; status: string }>();
  if (!row || !['preview_ready', 'checkout_busy'].includes(row.status))
    throw new HttpError(409, 'Wait for the preview before confirming ownership.');
  await assertOwnership(env, { address: input.address, tokenId: row.token_id });
  await env.DB.prepare(
    "UPDATE designs SET address=? WHERE id=? AND address=? AND status IN ('preview_ready','checkout_busy')",
  )
    .bind(input.address, input.id, principal)
    .run();
}
