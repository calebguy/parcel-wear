import { COMFORT_COLORS_TEMPLATE_ID } from '../shared/shirt-mockups';
import { POSTER_SIZES, POSTER_TEMPLATE_ID, posterRegion } from '../shared/posters';
import type { PrintProduct } from '../shared/types';

export const demoShirt: PrintProduct = {
  kind: 'shirt',
  id: COMFORT_COLORS_TEMPLATE_ID,
  name: 'Demo shirt',
  region: 'front_large',
  width: 2250,
  height: 2700,
  regions: [
    { id: 'front_large', side: 'front', width: 2250, height: 2700 },
    { id: 'back_large', side: 'back', width: 2250, height: 2700 },
  ],
  colors: [
    { name: 'Black', hex: '#171717', sizes: ['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL'] },
    { name: 'White', hex: '#ffffff', sizes: ['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL'] },
    { name: 'Chalky Mint', hex: '#9bcdbb', sizes: ['S', 'M', 'L', 'XL', '2XL'] },
  ],
};
export const demoPoster: PrintProduct = {
  kind: 'poster',
  id: POSTER_TEMPLATE_ID,
  name: 'Demo poster',
  region: 'default',
  width: 1500,
  height: 2100,
  regions: [posterRegion(POSTER_SIZES[0].name)!],
  sizeRegions: Object.fromEntries(POSTER_SIZES.map(({ name }) => [name, posterRegion(name)!])),
  colors: [{ name: 'Printed', hex: '#ffffff', sizes: POSTER_SIZES.map(({ name }) => name) }],
};
