export const TERRAFORMS = '0x4e1f41613c9084fdb9e34e11fae9412427480e56' as const;
export const MAX_TOKEN_ID = 11104;
export type Parcel = {
  id: number;
  name: string;
  image?: string;
  traits: { name: string; value: string }[];
};
export type TokenArtwork = { id: number; html: string; name: string; block: string; owner: string };
export type Session = { address: string | null };
export type ShopConfig = { ordering: boolean; gallery: boolean };
export type Garment = {
  id: string;
  name: string;
  region: string;
  width: number;
  height: number;
  colors: { name: string; hex: string; sizes: string[] }[];
};
export type Design = {
  id: string;
  token_id: number;
  status: 'saved' | 'queued' | 'creating' | 'ready' | 'review';
  checkout_url: string | null;
  mockup_url: string | null;
  error: string | null;
};
