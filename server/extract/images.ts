import 'server-only';
import sharp from 'sharp';
import exifr from 'exifr';

/** Formats browsers show as-is; others (HEIC, TIFF) are converted to JPEG */
const WEB: Record<string, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
};
const CONVERTIBLE: Record<string, string> = { heif: 'image/heic', tiff: 'image/tiff' };

export interface ImageInfo {
  format: string;
  mime: string;
  /** Displayed size (EXIF rotation applied) */
  width: number;
  height: number;
  /** Shown by browsers without conversion */
  web: boolean;
}

/** null — not a raster image we accept (SVG is refused: it can carry scripts) */
export async function inspectImage(buf: Buffer): Promise<ImageInfo | null> {
  try {
    const m = await sharp(buf).metadata();
    const format = m.format ?? '';
    const mime = WEB[format] ?? CONVERTIBLE[format];
    if (!mime || !m.width || !m.height) return null;
    // EXIF orientation 5–8: the frame is turned 90°, width and height swap
    const rotated = (m.orientation ?? 1) >= 5;
    return { format, mime, width: rotated ? m.height : m.width, height: rotated ? m.width : m.height, web: format in WEB };
  } catch {
    return null;
  }
}

export async function takenAt(buf: Buffer): Promise<Date | null> {
  const exif = await exifr.parse(buf, ['DateTimeOriginal', 'CreateDate']).catch(() => null);
  const d = exif?.DateTimeOriginal ?? exif?.CreateDate;
  return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
}

/** A browser-friendly copy: rotated per EXIF, JPEG (for HEIC / TIFF originals) */
export async function toJpeg(buf: Buffer): Promise<Buffer> {
  return sharp(buf).rotate().jpeg({ quality: 88, mozjpeg: true }).toBuffer();
}

/** Preview for cards and covers: WebP inside size×size, never enlarged */
export async function resized(buf: Buffer, size: number): Promise<{ data: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(buf, { animated: false })
    .rotate()
    .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

export const THUMB_SIZE = 1200;
export const COVER_SIZE = 1600;
