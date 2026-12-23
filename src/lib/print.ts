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
export function fitArtwork(input: {
  width: number;
  height: number;
  imageWidth: number;
  imageHeight: number;
}) {
  const scale = Math.min(
    (input.width * 0.84) / input.imageWidth,
    (input.height * 0.84) / input.imageHeight,
  );
  const width = input.imageWidth * scale;
  const height = input.imageHeight * scale;
  return { x: (input.width - width) / 2, y: input.height * 0.05, width, height };
}
export async function composePrint(
  frame: CapturedFrame,
  dimensions: { width: number; height: number },
) {
  const bitmap = await createImageBitmap(frame.blob);
  const canvas = document.createElement('canvas');
  canvas.width = dimensions.width;
  canvas.height = dimensions.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Your browser could not prepare the print image.');
  const placement = fitArtwork({
    ...dimensions,
    imageWidth: frame.width,
    imageHeight: frame.height,
  });
  context.drawImage(bitmap, placement.x, placement.y, placement.width, placement.height);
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
