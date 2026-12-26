export type IndexJob = { token_id: number; block_number: number; block_hash: string };
export type IndexerBindings = {
  PARCEL_INDEX: D1Database;
  PARCEL_MEDIA: R2Bucket;
  INDEX_JOBS: Queue<IndexJob>;
  BROWSER: Fetcher;
  ALCHEMY_API_KEY: string;
  REFRESH_ENABLED: string;
  VERIFY_THUMBNAILS: string;
};
