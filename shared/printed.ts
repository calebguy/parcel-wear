import type { Mockup, ProductKind, ParcelFacets } from './types';

export type PrintedItem = {
  id: string;
  parcelId: number;
  level: number | null;
  zone: string | null;
  kind: ProductKind;
  color: string;
  images: Mockup[];
};
export type PrintedPage = {
  items: PrintedItem[];
  cursor: string | null;
  total: number;
  filters: ParcelFacets;
};
