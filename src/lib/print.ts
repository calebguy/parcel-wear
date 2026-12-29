import type { Placement } from '../../shared/types';
export const DEFAULT_PLACEMENT: Placement = { scale: 1, x: 0.5, y: 0.5 };
export const FRONT_PLACEMENT: Placement = { ...DEFAULT_PLACEMENT, scale: 0.9 };
export type CapturedFrame = {
  id: string;
  url: string;
  blob: Blob;
  width: number;
  height: number;
  capturedAt: string;
  elapsed: number;
  recipe: unknown;
};
export function capturedBackground(frame: CapturedFrame | null) {
  const recipe = frame?.recipe;
  if (!recipe || typeof recipe !== 'object' || !('background' in recipe)) return '#ffffff';
  const background = recipe.background;
  // Computed RGB colors keep native styling isolated from the page's SVG and CSS.
  return typeof background === 'string' &&
    /^rgba?\([\d\s.,%/]+\)$/.test(background) &&
    CSS.supports('color', background)
    ? background
    : '#ffffff';
}
export function fitArtwork(input: {
  width: number;
  height: number;
  imageWidth: number;
  imageHeight: number;
  placement?: Placement;
}) {
  const placement = input.placement ?? DEFAULT_PLACEMENT;
  const scale =
    Math.min(input.width / input.imageWidth, input.height / input.imageHeight) * placement.scale;
  const width = input.imageWidth * scale;
  const height = input.imageHeight * scale;
  return {
    x: (input.width - width) * placement.x,
    y: (input.height - height) * placement.y,
    width,
    height,
  };
}
export async function composePrints(
  frame: CapturedFrame,
  prints: {
    region: { width: number; height: number; background?: string };
    placement: Placement;
  }[],
) {
  const images: Blob[] = [];
  // Decode one full-resolution capture at a time to bound memory use on mobile.
  for (const print of prints) images.push(await composePrint(frame, print.region, print.placement));
  return images;
}
export async function composePrint(
  frame: CapturedFrame,
  dimensions: { width: number; height: number; background?: string },
  placement: Placement = DEFAULT_PLACEMENT,
) {
  const bitmap = await createImageBitmap(frame.blob);
  const canvas = document.createElement('canvas');
  canvas.width = dimensions.width;
  canvas.height = dimensions.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Your browser could not prepare the print image.');
  if (dimensions.background) {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = dimensions.background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  const bounds = fitArtwork({
    ...dimensions,
    placement,
    imageWidth: frame.width,
    imageHeight: frame.height,
  });
  context.drawImage(bitmap, bounds.x, bounds.y, bounds.width, bounds.height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Print export failed.'))),
      'image/png',
    ),
  );
  canvas.width = canvas.height = 0;
  return blob;
}
export function downloadFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
