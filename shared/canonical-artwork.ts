import { z } from 'zod';

const metadataSchema = z
  .object({
    name: z.string(),
    version: z.string().optional(),
    attributes: z
      .array(
        z.object({
          trait_type: z.string(),
          value: z.union([z.string(), z.number()]),
        }),
      )
      .default([]),
  })
  .passthrough();

export function decodeMetadata(uri: string) {
  const prefix = 'data:application/json;base64,';
  if (!uri.startsWith(prefix)) throw new Error('Unsupported canonical metadata encoding');
  return metadataSchema.parse(
    JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(atob(uri.slice(prefix.length)), (character) => character.charCodeAt(0)),
      ),
    ),
  );
}

export function metadataTraits(metadata: ReturnType<typeof decodeMetadata>) {
  return metadata.attributes.map(({ trait_type, value }) => ({
    name: trait_type,
    value: String(value),
  }));
}

export function metadataVersion(metadata: ReturnType<typeof decodeMetadata>) {
  return (
    metadata.version ??
    metadata.attributes.find((trait) => trait.trait_type === 'Version')?.value?.toString() ??
    'legacy'
  );
}
