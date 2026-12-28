export const TERRAFORMS = '0x4e1f41613c9084fdb9e34e11fae9412427480e56' as const;

export type ParcelFacetCount = { level: number | null; zone: string | null; count: number };
export type ParcelFacets = {
  levels: number[];
  zones: string[];
  combinations?: ParcelFacetCount[];
};
export const MAX_TOKEN_ID = 11104;
export const GALLERY_PAGE_SIZE = 120;
export type Parcel = {
  id: number;
  name: string;
  image?: string;
  imageSrcSet?: string;
  traits: { name: string; value: string }[];
};
export type TokenArtwork = {
  id: number;
  html: string;
  name: string;
  location?: string | null;
  block: string;
  owner: string;
};
export type Session = { address: string | null };
export type ProductKind = 'shirt' | 'poster';
export type ShopConfig = {
  ordering: boolean;
  gallery: boolean;
  posters?: boolean;
  demo?: boolean;
  preview?: boolean;
};
export type PrintRegion = {
  id: string;
  side: 'front' | 'back' | 'print';
  width: number;
  height: number;
};
export type Placement = { scale: number; x: number; y: number };
export type DesignPrint = {
  region: string;
  placement: Placement | null;
  width: number;
  height: number;
};
export type Mockup = {
  url: string;
  color?: string;
  region?: string;
  style?: string;
  viewSide?: 'front' | 'back';
};
export type PriceEstimate = {
  color: string;
  size: string;
  currency: 'USD';
  base: number;
  margin: number;
  total: number;
  additionalPrintCost?: number;
};
export type PrintProduct = {
  kind: ProductKind;
  id: string;
  name: string;
  region: string;
  width: number;
  height: number;
  regions: PrintRegion[];
  sizeRegions?: Record<string, PrintRegion>;
  colors: { name: string; hex: string; sizes: string[] }[];
  prices?: PriceEstimate[];
};
export type Design = {
  template_id?: string | null;
  product_kind?: ProductKind;
  id: string;
  token_id: number;
  status:
    | 'saved'
    | 'preview_queued'
    | 'rendering'
    | 'preview_ready'
    | 'queued'
    | 'creating'
    | 'ready'
    | 'review'
    | 'preview_busy'
    | 'checkout_busy';
  queue_deadline?: number | null;
  queue_reason?: 'rate_limit' | null;
  mockups?: Mockup[];
  prints?: DesignPrint[];
  placement?: Placement | null;
  region?: string | null;
  color?: string | null;
  size?: string | null;
  checkout_url: string | null;
  mockup_url: string | null;
  error: string | null;
};

export type DesignSummary = Pick<Design, 'id' | 'token_id' | 'status' | 'color' | 'size'> & {
  product_kind: ProductKind;
  created_at: number;
  thumbnail_url: string | null;
};
export type DesignHistoryPage = { designs: DesignSummary[]; cursor: string | null };
