const shirtPhotos = import.meta.glob<string>('../assets/shirts/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

export function getShirtPhoto(
  color: string | undefined,
  side: 'front' | 'back',
): string | undefined {
  const colorSlug = color?.trim().toLowerCase().replace(/\s+/g, '-');
  return shirtPhotos[`../assets/shirts/${colorSlug}-${side}.png`];
}
