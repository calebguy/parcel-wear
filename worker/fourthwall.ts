import { z } from 'zod';
import { FourthwallRateLimit } from './fourthwall-errors';
import type { PrintProduct, Mockup, PrintRegion } from '../shared/types';
import { HttpError, httpsUrl } from './http';
import { POSTER_TEMPLATE_ID, posterRegion } from '../shared/posters';
import { priceEstimates, storeProfit } from './pricing';

const API = 'https://api.fourthwall.com/open-api/v1.0';
const externalId = z.string().min(1).max(180);
export const mockupSchema = z.object({
  url: z.string(),
  color: z
    .string()
    .nullish()
    .transform((value) => value ?? undefined),
  region: z
    .string()
    .nullish()
    .transform((value) => value ?? undefined),
  style: z
    .string()
    .nullish()
    .transform((value) => value ?? undefined),
});
export const customizationSchema = z.object({
  customizationId: externalId,
  images: z.array(mockupSchema),
});
export const createdProductSchema = z.object({
  productId: externalId,
  images: z.array(mockupSchema).default([]),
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
          inchesWidth: z.number().positive().optional(),
          inchesHeight: z.number().positive().optional(),
          dpi: z.number().positive().optional(),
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
  if (response.status === 429) throw new FourthwallRateLimit(response.headers.get('retry-after'));
  if (!response.ok)
    throw new HttpError(502, `Fourthwall could not complete this step (${response.status}).`);
  return response.json();
}
export function parseGarment(value: unknown): PrintProduct {
  const template = templateSchema.parse(value);
  const regions: PrintRegion[] = [];
  for (const side of ['front', 'back'] as const) {
    const area = [`${side}_large`, side].flatMap((id) =>
      template.customizableAreas.filter(
        (region) =>
          region.regionId === id &&
          region.available &&
          region.supportsBackendRendering &&
          ['DTG', 'DTFX'].includes(region.productionMethod ?? template.productionMethod),
      ),
    )[0];
    if (
      area?.regionId &&
      area.dimensions &&
      area.dimensions.pixelsWidth * area.dimensions.pixelsHeight <= 40_000_000
    ) {
      regions.push({
        id: area.regionId,
        side,
        width: area.dimensions.pixelsWidth,
        height: area.dimensions.pixelsHeight,
      });
    }
  }
  const front = regions.find((region) => region.side === 'front') ?? regions[0];
  if (!template.supportsBackendRendering || !front || (template.minimumOrdersNumber ?? 1) > 1)
    throw new HttpError(
      503,
      'The selected shirt does not support single-order front prints or back prints.',
    );
  const garment = {
    kind: 'shirt' as const,
    id: template.productId,
    name: template.name,
    region: front.id,
    width: front.width,
    height: front.height,
    regions,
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
export function parsePoster(value: unknown): PrintProduct {
  const template = templateSchema.parse(value);
  const area = template.customizableAreas.find((area) => area.regionId === 'default');
  const dimensions = area?.dimensions;
  if (
    !template.supportsBackendRendering ||
    template.productId !== POSTER_TEMPLATE_ID ||
    (template.minimumOrdersNumber ?? 1) > 1 ||
    !area?.available ||
    !area.supportsBackendRendering ||
    (area.productionMethod ?? template.productionMethod) !== 'PRINTED' ||
    !dimensions?.inchesWidth ||
    !dimensions.inchesHeight ||
    dimensions.inchesWidth !== 5 ||
    dimensions.inchesHeight !== 7 ||
    dimensions.pixelsWidth !== 1500 ||
    dimensions.pixelsHeight !== 2100 ||
    dimensions.dpi !== 300
  )
    throw new HttpError(503, 'This poster does not provide a supported print area.');
  const colors = template.colorVariants
    .filter((color) => color.available)
    .map((color) => ({
      name: color.color.name,
      hex: '#ffffff',
      sizes: color.sizeVariants
        .filter((variant) => {
          return variant.available && posterRegion(variant.size);
        })
        .map((variant) => variant.size),
    }))
    .filter((color) => color.sizes.length);
  if (!colors.length)
    throw new HttpError(503, 'The supported poster sizes are currently unavailable.');
  const region: PrintRegion = {
    id: 'default',
    side: 'print',
    width: dimensions.pixelsWidth,
    height: dimensions.pixelsHeight,
  };
  return {
    kind: 'poster',
    id: template.productId,
    name: template.name,
    region: region.id,
    width: region.width,
    height: region.height,
    regions: [region],
    sizeRegions: Object.fromEntries(
      colors.flatMap((color) => color.sizes.map((size) => [size, posterRegion(size)!])),
    ),
    colors,
  };
}
export async function getPrintProduct(env: Env, templateId: string = env.FOURTHWALL_TEMPLATE_ID) {
  if (!shopReady(env))
    throw new HttpError(
      503,
      'Ordering opens soon. You can still preview and download your artwork.',
    );
  if (
    !templateId ||
    (templateId !== env.FOURTHWALL_TEMPLATE_ID && templateId !== env.FOURTHWALL_POSTER_TEMPLATE_ID)
  )
    throw new HttpError(400, 'This product is not available in this store.');
  const response = await fetch(`${API}/product-templates/${encodeURIComponent(templateId)}`, {
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new HttpError(502, 'Product options are temporarily unavailable.');
  const template: unknown = await response.json();
  const product =
    templateId === env.FOURTHWALL_POSTER_TEMPLATE_ID
      ? parsePoster(template)
      : parseGarment(template);
  if (product.id !== templateId)
    throw new HttpError(502, 'Fourthwall returned a different product.');
  return { ...product, prices: priceEstimates({ template, product, margin: storeProfit(env) }) };
}
export function designProductBody(input: {
  garment: PrintProduct;
  printRegions: { region: string; imageId: string }[];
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
    regions: input.printRegions.map((print) => ({ ...print, placementStrategy: 'FULL_REGION' })),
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
  if (!variant) throw new HttpError(502, 'The requested product variant was not created.');
  const url = new URL(`https://${checkoutDomain(input.domain)}/cart/checkout`);
  url.searchParams.set('products', `${variant.id}:1`);
  return url.href;
}
export function validMockup(images: { url: string }[]) {
  return images.map((image) => httpsUrl(image.url)).find(Boolean) ?? null;
}

export function mockupGallery(images: Mockup[], color: string, region?: string): Mockup[] {
  const unique = new Map<string, Mockup>();
  for (const image of images) {
    const url = httpsUrl(image.url);
    if (
      url &&
      !unique.has(url) &&
      (!image.color || image.color.toLowerCase() === color.toLowerCase())
    )
      unique.set(url, { ...image, url });
  }
  const side = region?.startsWith('back') ? 'back' : 'front';
  return [...unique.values()].sort(
    (a, b) =>
      Number(Boolean(b.region?.startsWith(side))) - Number(Boolean(a.region?.startsWith(side))),
  );
}
export function productMockups(product: unknown, selection: { color: string; size: string }) {
  const details = z
    .object({
      images: z.array(mockupSchema).default([]),
      variants: z
        .array(
          z.object({
            attributes: z.object({
              color: z.object({ name: z.string() }).nullish(),
              size: z.object({ name: z.string() }).nullish(),
            }),
            images: z.array(mockupSchema).default([]),
          }),
        )
        .default([]),
    })
    .parse(product);
  const variant = details.variants.find(
    (item) =>
      item.attributes.color?.name === selection.color &&
      item.attributes.size?.name === selection.size,
  );
  return mockupGallery(variant?.images.length ? variant.images : details.images, selection.color);
}
export function selectedRegion(garment: PrintProduct, id: string, size?: string | null) {
  const region = garment.regions.find((item) => item.id === id);
  if (!region)
    throw new HttpError(400, 'This print side is no longer available. Please choose again.');
  if (garment.kind === 'poster' && size) {
    const sizedRegion = garment.sizeRegions?.[size];
    if (!sizedRegion) throw new HttpError(400, 'This poster size is no longer available.');
    return sizedRegion;
  }
  return region;
}
