import { z } from 'zod';
import type { PrintProduct } from '../shared/types';
import { selectedRegion } from './fourthwall';
import { HttpError } from './http';

export const placementSchema = z.object({
  scale: z.number().min(0.2).max(1),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});
export const printSelectionSchema = z.object({
  region: z.string().min(1).max(80),
  placement: placementSchema,
});
const savedPrintSchema = printSelectionSchema.extend({
  placement: placementSchema.nullable(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  artwork_key: z.string().min(1),
  image_id: z.string().nullable(),
});
export type SavedPrint = z.infer<typeof savedPrintSchema>;
export const savedPrintsSchema = z.array(savedPrintSchema).min(1).max(2);

export function validatePrints(input: {
  product: PrintProduct;
  prints: readonly Pick<SavedPrint, 'region' | 'width' | 'height'>[];
  size: string | null;
}) {
  const { product, prints, size } = input;
  if (!prints.length || prints.length > (product.kind === 'shirt' ? 2 : 1))
    throw new HttpError(400, 'Choose at least one supported print side.');
  if (new Set(prints.map((print) => print.region)).size !== prints.length)
    throw new HttpError(400, 'Each side can have only one print.');
  for (const print of prints) {
    const region = selectedRegion(product, print.region, size);
    if (region.width !== print.width || region.height !== print.height)
      throw new HttpError(
        409,
        'The print dimensions do not match this side. Prepare a new design first.',
      );
  }
}
