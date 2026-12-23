import { z } from 'zod';
import type { Garment } from '../shared/types';
import { HttpError, httpsUrl } from './http';

const API = 'https://api.fourthwall.com/open-api/v1.0';
const externalId = z.string().min(1).max(180);
export const createdProductSchema = z.object({
  productId: externalId,
  images: z.array(z.object({ url: z.string() })).default([]),
});
export const uploadSchema = z.object({ uploadUrl: z.string().url(), fileUrl: z.string().url() });
export const registeredImageSchema = z.object({ id: externalId });
const templateSchema = z.object({
  productId: externalId,
  name: z.string(),
  productionMethod: z.string(),
  supportsBackendRendering: z.boolean(),
  minimumOrdersNumber: z.number().nullish(),
  colorVariants: z.array(
    z.object({
      color: z.object({ name: z.string(), hex: z.string() }),
      available: z.boolean(),
      sizeVariants: z.array(z.object({ size: z.string(), available: z.boolean() })),
    }),
  ),
  customizableAreas: z.array(
    z.object({
      regionId: z.string().nullish(),
      available: z.boolean(),
      productionMethod: z.string().nullish(),
      supportsBackendRendering: z.boolean().nullish(),
      dimensions: z
        .object({
          pixelsWidth: z.number().int().positive(),
          pixelsHeight: z.number().int().positive(),
        })
        .nullish(),
    }),
  ),
});

export function shopReady(env: Env) {
  return Boolean(
    env.FOURTHWALL_USERNAME &&
    env.FOURTHWALL_PASSWORD &&
    env.FOURTHWALL_TEMPLATE_ID &&
    env.FOURTHWALL_CHECKOUT_DOMAIN,
  );
}
export function checkoutDomain(value: string) {
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(value))
    throw new HttpError(503, 'Checkout is not configured correctly.');
  return value;
}
export async function fourthwall(env: Env, request: { path: string; body?: unknown }) {
  const response = await fetch(`${API}${request.path}`, {
    method: request.body === undefined ? 'GET' : 'POST',
    headers: {
      authorization: `Basic ${btoa(`${env.FOURTHWALL_USERNAME}:${env.FOURTHWALL_PASSWORD}`)}`,
      'content-type': 'application/json',
    },
    body: request.body === undefined ? undefined : JSON.stringify(request.body),
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok)
    throw new HttpError(
      response.status === 429 ? 429 : 502,
      `Fourthwall could not complete this step (${response.status}).`,
    );
  return response.json();
}
export function parseGarment(value: unknown): Garment {
  const template = templateSchema.parse(value);
  const front = template.customizableAreas.find(
    (region) =>
      ['front', 'front_large'].includes(region.regionId ?? '') &&
      region.available &&
      region.supportsBackendRendering &&
      ['DTG', 'DTFX'].includes(region.productionMethod ?? template.productionMethod),
  );
  if (
    !template.supportsBackendRendering ||
    !front?.regionId ||
    !front.dimensions ||
    (template.minimumOrdersNumber ?? 1) > 1
  ) {
    throw new HttpError(503, 'The selected shirt does not support single-order front prints.');
  }
  if (front.dimensions.pixelsWidth * front.dimensions.pixelsHeight > 40_000_000)
    throw new HttpError(503, 'This print area is too large for this editor.');
  const garment = {
    id: template.productId,
    name: template.name,
    region: front.regionId,
    width: front.dimensions.pixelsWidth,
    height: front.dimensions.pixelsHeight,
    colors: template.colorVariants
      .filter((color) => color.available)
      .map((color) => ({
        name: color.color.name,
        hex: /^#[0-9a-f]{6}$/i.test(color.color.hex) ? color.color.hex : '#222222',
        sizes: color.sizeVariants.filter((size) => size.available).map((size) => size.size),
      }))
      .filter((color) => color.sizes.length),
  };
  if (!garment.colors.length)
    throw new HttpError(503, 'This shirt has no available colors and sizes.');
  return garment;
}
export async function getGarment(env: Env) {
  if (!shopReady(env))
    throw new HttpError(
      503,
      'Ordering opens soon. You can still preview and download your artwork.',
    );
  const response = await fetch(
    `${API}/product-templates/${encodeURIComponent(env.FOURTHWALL_TEMPLATE_ID)}`,
    { signal: AbortSignal.timeout(20_000) },
  );
  if (!response.ok) throw new HttpError(502, 'Shirt options are temporarily unavailable.');
  return parseGarment(await response.json());
}
export function designProductBody(input: {
  garment: Garment;
  imageId: string;
  tokenId: number;
  designId: string;
  color: string;
  size: string;
  profit: number;
}) {
  return {
    type: 'design',
    productTemplateId: input.garment.id,
    name: `Terraform ${input.tokenId} · ${input.designId.slice(0, 8)}`,
    regions: [
      { region: input.garment.region, imageId: input.imageId, placementStrategy: 'FULL_REGION' },
    ],
    colors: [input.color],
    sizes: [input.size],
    profitMargin: input.profit,
    publishOnCreate: false,
  };
}
const productSchema = z.object({
  variants: z.array(
    z.object({
      id: externalId,
      attributes: z.object({
        color: z.object({ name: z.string() }).nullish(),
        size: z.object({ name: z.string() }).nullish(),
      }),
    }),
  ),
});
export function checkoutForVariant(
  product: unknown,
  input: { color: string; size: string; domain: string },
) {
  const variant = productSchema
    .parse(product)
    .variants.find(
      (variant) =>
        variant.attributes.color?.name === input.color &&
        variant.attributes.size?.name === input.size,
    );
  if (!variant) throw new HttpError(502, 'The requested shirt variant was not created.');
  const url = new URL(`https://${checkoutDomain(input.domain)}/cart/checkout`);
  url.searchParams.set('products', `${variant.id}:1`);
  return url.href;
}
export function validMockup(images: { url: string }[]) {
  return images.map((image) => httpsUrl(image.url)).find(Boolean) ?? null;
}
