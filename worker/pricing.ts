import { z } from 'zod';
import type { PriceEstimate, PrintProduct } from '../shared/types';
import { COMFORT_COLORS_TEMPLATE_ID } from '../shared/shirt-mockups';

const CENTS_PER_DOLLAR = 100;
const COMFORT_COLORS_ADDITIONAL_PRINT_CENTS = 595;
const priceSchema = z.object({
  amount: z.number().finite().nonnegative(),
  currency: z.literal('USD'),
});
const catalogPricingSchema = z.object({
  colorVariants: z.array(
    z.object({
      color: z.object({ name: z.string() }),
      sizeVariants: z.array(
        z.object({
          size: z.string(),
          price: priceSchema.nullish().catch(null),
        }),
      ),
    }),
  ),
});

export function storeProfit(env: Pick<Env, 'FOURTHWALL_PROFIT_USD'>) {
  const profit = Number(env.FOURTHWALL_PROFIT_USD);
  if (!Number.isFinite(profit) || profit < 0 || profit > 1000)
    throw new Error('Invalid store pricing.');
  return profit;
}

export function priceEstimates(input: {
  template: unknown;
  product: PrintProduct;
  margin: number;
}): PriceEstimate[] {
  const parsed = catalogPricingSchema.safeParse(input.template);
  if (!parsed.success) return [];
  const prices: PriceEstimate[] = [];
  const supportsTwoSidedEstimate =
    input.product.kind === 'shirt' &&
    input.product.id === COMFORT_COLORS_TEMPLATE_ID &&
    ['front_large', 'back_large'].every((id) =>
      input.product.regions.some((region) => region.id === id),
    );
  for (const color of parsed.data.colorVariants) {
    const availableSizes = input.product.colors.find(
      (item) => item.name === color.color.name,
    )?.sizes;
    for (const variant of color.sizeVariants) {
      if (!variant.price || !availableSizes?.includes(variant.size)) continue;
      const baseCents = Math.round(variant.price.amount * CENTS_PER_DOLLAR);
      const marginCents = Math.round(input.margin * CENTS_PER_DOLLAR);
      prices.push({
        color: color.color.name,
        size: variant.size,
        currency: 'USD',
        base: baseCents / CENTS_PER_DOLLAR,
        margin: marginCents / CENTS_PER_DOLLAR,
        total: (baseCents + marginCents) / CENTS_PER_DOLLAR,
        ...(supportsTwoSidedEstimate
          ? { additionalPrintCost: COMFORT_COLORS_ADDITIONAL_PRINT_CENTS / CENTS_PER_DOLLAR }
          : {}),
      });
    }
  }
  return prices;
}
