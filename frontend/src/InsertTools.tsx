import type {Element} from './types';

/** Read a PNG/JPEG the user picked and shrink it until it fits the layout's image size limit. */
export async function prepareImage(file: File): Promise<Partial<Element>> {
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 5 * 1024 * 1024)
    throw new Error('Choose a PNG or JPEG under 5 MiB.');
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 4000000) throw new Error('Choose an image under 4 megapixels.');
    const canvas = document.createElement('canvas');
    let size = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height)), src = '';
    for (let attempt = 0; attempt < 10; attempt++) {
      canvas.width = Math.max(1, Math.round(bitmap.width * size));
      canvas.height = Math.max(1, Math.round(bitmap.height * size));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Your browser could not prepare this image.');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      src = canvas.toDataURL('image/png');
      if (src.length <= 200000) break;
      size *= .75;
    }
    if (src.length > 200000) throw new Error('This image is too detailed. Try a smaller image.');
    return {src, width: canvas.width, height: canvas.height};
  } finally {
    bitmap.close();
  }
}
