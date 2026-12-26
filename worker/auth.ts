import { getAddress, isAddress, isHex } from 'viem';
import { createSiweMessage, generateSiweNonce } from 'viem/siwe';
import { z } from 'zod';
import { ethereum } from './ethereum';
import { HttpError, readJson } from './http';

const SESSION_MS = 12 * 60 * 60 * 1000;
const CHALLENGE_MS = 5 * 60 * 1000;
const addressSchema = z
  .string()
  .refine(isAddress)
  .transform((address) => getAddress(address));
function cookie(request: Request, value: string, seconds: number) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `terraform_session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${seconds}${secure}`;
}
async function sessionKey(request: Request) {
  const value = request.headers
    .get('cookie')
    ?.match(/(?:^|;\s*)terraform_session=([a-f0-9-]{36})/)?.[1];
  if (!value) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
export async function sessionAddress(request: Request, env: Env) {
  const key = await sessionKey(request);
  if (!key) return null;
  const row = await env.DB.prepare('SELECT address FROM sessions WHERE id=? AND expires>?')
    .bind(key, Date.now())
    .first<{ address: string }>();
  return row && isAddress(row.address) ? row.address : null;
}
export async function requireSession(request: Request, env: Env) {
  const address = await sessionAddress(request, env);
  if (!address) throw new HttpError(401, 'Connect your wallet and sign in to continue.');
  return address;
}
export async function challenge(request: Request, env: Env) {
  const { address } = await readJson(request, z.object({ address: addressSchema }));
  const nonce = generateSiweNonce();
  const url = new URL(request.url);
  const expires = Date.now() + CHALLENGE_MS;
  const message = createSiweMessage({
    address,
    chainId: 1,
    domain: url.host,
    uri: url.origin,
    nonce,
    version: '1',
    statement:
      'Confirm your wallet to purchase a print of your Terraform. This does not authorize a transaction.',
    issuedAt: new Date(),
    expirationTime: new Date(expires),
  });
  await env.DB.prepare('INSERT INTO nonces VALUES(?,?,?,?)')
    .bind(nonce, address, message, expires)
    .run();
  return Response.json({ nonce, message });
}
export async function verify(request: Request, env: Env) {
  const input = await readJson(
    request,
    z.object({ nonce: z.string().min(8).max(128), signature: z.string().max(8192).refine(isHex) }),
  );
  const saved = await env.DB.prepare(
    'DELETE FROM nonces WHERE nonce=? AND expires>? RETURNING address,message',
  )
    .bind(input.nonce, Date.now())
    .first<{ address: string; message: string }>();
  if (!saved) throw new HttpError(401, 'This sign-in request expired. Please reconnect.');
  const valid = await ethereum(env).verifySiweMessage({
    message: saved.message,
    signature: input.signature,
    address: getAddress(saved.address),
    domain: new URL(request.url).host,
    nonce: input.nonce,
  });
  if (!valid) throw new HttpError(401, 'The wallet signature could not be verified.');
  const token = crypto.randomUUID();
  const keyRequest = new Request(request.url, {
    headers: { cookie: `terraform_session=${token}` },
  });
  await env.DB.prepare('INSERT INTO sessions VALUES(?,?,?)')
    .bind(await sessionKey(keyRequest), saved.address, Date.now() + SESSION_MS)
    .run();
  return Response.json(
    { address: saved.address },
    { headers: { 'set-cookie': cookie(request, token, SESSION_MS / 1000) } },
  );
}
export async function logout(request: Request, env: Env) {
  await env.DB.prepare('DELETE FROM sessions WHERE id=?')
    .bind(await sessionKey(request))
    .run();
  return Response.json({ address: null }, { headers: { 'set-cookie': cookie(request, '', 0) } });
}
