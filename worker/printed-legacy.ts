import { z } from 'zod';
import { POSTER_TEMPLATE_ID } from '../shared/posters';
import type { PrintedDesign } from './printed';

// Verified historical poster purchase predates the production design database.
const LEGACY_POSTER_ID = 'f368fae3-345b-4a25-8ea3-ca45944fc9db';
export async function legacyPrintedDesign(
  productId: string,
  readProduct: (id: string) => Promise<unknown>,
): Promise<PrintedDesign | null> {
  if (productId !== LEGACY_POSTER_ID) return null;
  const product = z
    .object({
      id: z.string(),
      name: z.literal('Terraform 1674 · fc9efccc'),
      variants: z.array(
        z.object({
          attributes: z.object({ color: z.object({ name: z.string() }) }),
          images: z.array(z.object({ url: z.string().url() })),
        }),
      ),
    })
    .parse(await readProduct(productId));
  if (product.id !== productId) return null;
  const variant = product.variants.find((item) => item.attributes.color.name === 'Printed');
  if (!variant) return null;
  return {
    token_id: 1674,
    template_id: POSTER_TEMPLATE_ID,
    color: 'Printed',
    region: 'default',
    mockups_json: JSON.stringify(variant.images),
  };
}
