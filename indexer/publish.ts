import { metadataTraits, metadataVersion, type decodeMetadata } from '../shared/canonical-artwork';
import type { IndexJob } from './types';

type IndexedRecord = {
  job: IndexJob;
  metadata: ReturnType<typeof decodeMetadata>;
  manifest: string;
  image: string;
  largeImage: string;
};
export async function publishParcel(database: D1Database, record: IndexedRecord) {
  const traits = metadataTraits(record.metadata);
  const levelValue = traits.find((trait) => trait.name === 'Level')?.value;
  const level =
    levelValue !== undefined && Number.isFinite(Number(levelValue)) ? Number(levelValue) : null;
  const zone = traits.find((trait) => trait.name === 'Zone')?.value ?? null;
  await database.batch([
    database
      .prepare(
        `INSERT INTO parcels
      (token_id,name,level,zone,version,traits_json,block_number,block_hash,manifest_key,image_key,large_image_key,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(token_id) DO UPDATE SET
      name=excluded.name,level=excluded.level,zone=excluded.zone,version=excluded.version,
      traits_json=excluded.traits_json,block_number=excluded.block_number,block_hash=excluded.block_hash,
      manifest_key=excluded.manifest_key,image_key=excluded.image_key,large_image_key=excluded.large_image_key,
      updated_at=excluded.updated_at WHERE excluded.block_number >= parcels.block_number`,
      )
      .bind(
        record.job.token_id,
        record.metadata.name,
        level,
        zone,
        metadataVersion(record.metadata),
        JSON.stringify(traits),
        record.job.block_number,
        record.job.block_hash,
        record.manifest,
        record.image,
        record.largeImage,
        Date.now(),
      ),
    database
      .prepare(
        "UPDATE index_jobs SET state='done',error=NULL,updated_at=? WHERE token_id=? AND block_number=?",
      )
      .bind(Date.now(), record.job.token_id, record.job.block_number),
  ]);
}
