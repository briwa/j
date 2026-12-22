// Photos are re-encoded before upload: at most 2000px, EXIF (location included) dropped, plus
// a small copy for the gallery, "<name>.thumb.<ext>", whose short side is 480px.
// What the browser cannot decode (HEIC outside Safari, GIF animations) goes up as it is.

const MAX = 2000;
const THUMB = 480;

export type Prepared = { full: Uint8Array; thumb?: Uint8Array; ext: string };

export async function prepareImage(file: File): Promise<Prepared> {
  const original = async () => ({
    full: new Uint8Array(await file.arrayBuffer()),
    ext: (file.name.match(/\.(\w+)$/)?.[1] ?? file.type.split('/')[1] ?? 'bin').toLowerCase(),
  });
  if (!/^image\/(jpeg|png|webp|heic|heif|avif)$/.test(file.type)) return original();

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return original();
  }
  const png = file.type === 'image/png';
  const type = png ? 'image/png' : 'image/jpeg';
  const { width, height } = bitmap;
  const full = await encode(bitmap, Math.min(1, MAX / Math.max(width, height)), type);
  const thumb = await encode(bitmap, Math.min(1, THUMB / Math.min(width, height)), type);
  bitmap.close();
  return { full, thumb, ext: png ? 'png' : 'jpg' };
}

async function encode(bitmap: ImageBitmap, scale: number, type: string) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.85));
  if (!blob) throw new Error('Could not encode the image');
  return new Uint8Array(await blob.arrayBuffer());
}

/** First 8 hex of the bytes' SHA-256: the same image is the same file. */
export async function shortHash(bytes: Uint8Array) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest.slice(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function baseName(name: string) {
  return (
    name
      .replace(/\.\w+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'image'
  );
}
