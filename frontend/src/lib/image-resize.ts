/**
 * Client-side photo resizer for Subjective Answer Sheets (D-28e):
 * Resizes uploaded answer photos so the longest side is at most `maxSide` (default 1600 px)
 * and re-encodes as JPEG at ~0.8 quality to keep uploads fast on student mobile connections.
 * Falls back to the original file if the runtime has no 2D canvas (e.g., jsdom unit tests).
 */
export async function resizeAnswerPhoto(
  file: File,
  opts: { maxSide?: number; quality?: number } = {},
): Promise<File> {
  const maxSide = opts.maxSide ?? 1600;
  const quality = opts.quality ?? 0.8;

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return file;
  }

  try {
    const img = await loadImageFromFile(file);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) return file;

    const longest = Math.max(width, height);
    const scale = longest > maxSide ? maxSide / longest : 1;
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality);
    });
    if (!blob || blob.size === 0) return file;

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'answer-photo';
    return new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
  } catch {
    return file;
  }
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}
