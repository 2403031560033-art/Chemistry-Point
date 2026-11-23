import { AppError, badRequest, ErrorCode } from './errors.js';

/**
 * D-21 to D-24, D-41:
 * - Allowed types: PDF, DOC, DOCX, PPT, PPTX, JPG, PNG.
 * - Maximum size: 25 MB (26,214,400 bytes).
 * - Validate by real binary content (magic bytes & container markers), never trusting the browser's MIME label.
 */
export const MAX_MATERIAL_BYTES = 25 * 1024 * 1024; // 25 MB
export const SIGNED_URL_EXPIRES_IN_SECONDS = 300; // 5 minutes (D-23)

export interface ValidatedFile {
  ext: 'pdf' | 'doc' | 'docx' | 'ppt' | 'pptx' | 'jpg' | 'png';
  mimeType: string;
  sizeBytes: number;
  safeOriginalName: string;
}

const PDF_MAGIC = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]); // PK.. (OOXML: docx / pptx)
const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]); // Compound Document (doc / ppt)

function startsWith(buf: Buffer, sig: Buffer): boolean {
  if (buf.length < sig.length) return false;
  return buf.subarray(0, sig.length).equals(sig);
}

function sanitizeFileName(raw: string): string {
  const base = raw
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    ?.replace(/[^\w.\- ()]/g, '_')
    .trim();
  return (base && base.length > 0 ? base : 'document').slice(0, 200);
}

function extensionOf(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx === -1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

export function validateMaterialBuffer(buffer: Buffer, originalFilename: string): ValidatedFile {
  if (!buffer || buffer.length === 0) {
    throw badRequest(ErrorCode.INVALID_FILE_TYPE, 'Uploaded file is empty.');
  }
  if (buffer.length > MAX_MATERIAL_BYTES) {
    throw new AppError(413, ErrorCode.FILE_TOO_LARGE, 'File exceeds the maximum allowed size of 25 MB.');
  }

  const safeOriginalName = sanitizeFileName(originalFilename);
  const claimedExt = extensionOf(safeOriginalName);

  // 1. PDF (%PDF-)
  if (startsWith(buffer, PDF_MAGIC)) {
    return {
      ext: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: buffer.length,
      safeOriginalName,
    };
  }

  // 2. PNG
  if (startsWith(buffer, PNG_MAGIC)) {
    return {
      ext: 'png',
      mimeType: 'image/png',
      sizeBytes: buffer.length,
      safeOriginalName,
    };
  }

  // 3. JPEG
  if (startsWith(buffer, JPG_MAGIC)) {
    return {
      ext: 'jpg',
      mimeType: 'image/jpeg',
      sizeBytes: buffer.length,
      safeOriginalName,
    };
  }

  // 4. ZIP-based OOXML (DOCX or PPTX): verify ZIP header AND internal directory markers
  if (startsWith(buffer, ZIP_MAGIC)) {
    const asLatin1 = buffer.toString('latin1');
    const hasContentTypes = asLatin1.includes('[Content_Types].xml');
    if (hasContentTypes && asLatin1.includes('word/')) {
      return {
        ext: 'docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        sizeBytes: buffer.length,
        safeOriginalName,
      };
    }
    if (hasContentTypes && asLatin1.includes('ppt/')) {
      return {
        ext: 'pptx',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        sizeBytes: buffer.length,
        safeOriginalName,
      };
    }
    throw badRequest(
      ErrorCode.INVALID_FILE_TYPE,
      'ZIP archive is not a valid DOCX or PPTX document. Allowed formats: PDF, DOC, DOCX, PPT, PPTX, JPG, PNG.',
    );
  }

  // 5. Legacy OLE2 Compound Document (DOC or PPT)
  if (startsWith(buffer, OLE2_MAGIC)) {
    const asLatin1 = buffer.toString('latin1');
    const isPpt =
      claimedExt === 'ppt' ||
      asLatin1.includes('PowerPoint Document') ||
      asLatin1.includes('Current User');
    const isDoc =
      claimedExt === 'doc' ||
      asLatin1.includes('WordDocument') ||
      asLatin1.includes('Microsoft Word');

    if (isPpt && claimedExt !== 'doc') {
      return {
        ext: 'ppt',
        mimeType: 'application/vnd.ms-powerpoint',
        sizeBytes: buffer.length,
        safeOriginalName,
      };
    }
    if (isDoc) {
      return {
        ext: 'doc',
        mimeType: 'application/msword',
        sizeBytes: buffer.length,
        safeOriginalName,
      };
    }
    throw badRequest(
      ErrorCode.INVALID_FILE_TYPE,
      'Compound document is not a recognized DOC or PPT file.',
    );
  }

  throw badRequest(
    ErrorCode.INVALID_FILE_TYPE,
    'Unsupported or forged file content. Allowed formats: PDF, DOC, DOCX, PPT, PPTX, JPG, PNG.',
  );
}

/** Phase 5B (D-28c): Optional question diagram/formula image max size (5 MB default). */
export const MAX_QUESTION_IMAGE_BYTES = 5 * 1024 * 1024;

export function validateQuestionImageBuffer(
  buffer: Buffer,
  originalName: string,
): ValidatedFile {
  if (!buffer || buffer.length === 0) {
    throw badRequest(ErrorCode.VALIDATION_ERROR, 'Image file cannot be empty.');
  }
  if (buffer.length > MAX_QUESTION_IMAGE_BYTES) {
    throw new AppError(
      413,
      ErrorCode.FILE_TOO_LARGE,
      'Question image exceeds the 5 MB maximum size limit.',
    );
  }
  const safeOriginalName = sanitizeFileName(originalName);
  if (startsWith(buffer, PNG_MAGIC)) {
    return { ext: 'png', mimeType: 'image/png', sizeBytes: buffer.length, safeOriginalName };
  }
  if (startsWith(buffer, JPG_MAGIC)) {
    return { ext: 'jpg', mimeType: 'image/jpeg', sizeBytes: buffer.length, safeOriginalName };
  }
  throw badRequest(
    ErrorCode.INVALID_FILE_TYPE,
    'Only real JPG and PNG images are allowed for question diagrams.',
  );
}
