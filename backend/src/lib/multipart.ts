import type { IncomingMessage } from 'node:http';
import { AppError, badRequest, ErrorCode } from './errors.js';
import { MAX_MATERIAL_BYTES } from './file-validation.js';

export interface ParsedMultipart {
  fields: Record<string, string>;
  file?: {
    fieldName: string;
    filename: string;
    declaredContentType: string;
    buffer: Buffer;
  };
}

/** Hard ceiling on raw multipart request body (25 MB file + 256 KB form fields & boundaries). */
const MAX_MULTIPART_BODY_BYTES = MAX_MATERIAL_BYTES + 256 * 1024;

function readRawBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        reject(new AppError(413, ErrorCode.FILE_TOO_LARGE, 'File exceeds the maximum allowed size of 25 MB.'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (!aborted) resolve(Buffer.concat(chunks));
    });

    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

function splitBuffer(buf: Buffer, delimiter: Buffer): Buffer[] {
  const parts: Buffer[] = [];
  let start = 0;
  while (start <= buf.length) {
    const idx = buf.indexOf(delimiter, start);
    if (idx === -1) {
      parts.push(buf.subarray(start));
      break;
    }
    parts.push(buf.subarray(start, idx));
    start = idx + delimiter.length;
  }
  return parts;
}

/**
 * Dependency-free RFC 7578 multipart/form-data parser with a strict 25 MB memory cap.
 */
export async function parseMultipartRequest(req: IncomingMessage): Promise<ParsedMultipart> {
  const contentType = req.headers['content-type'] ?? '';
  const match = /multipart\/form-data;\s*boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  const boundary = (match?.[1] ?? match?.[2])?.trim();
  if (!boundary) {
    throw badRequest(ErrorCode.VALIDATION_ERROR, 'Expected multipart/form-data upload.');
  }

  const raw = await readRawBody(req, MAX_MULTIPART_BODY_BYTES);
  const boundaryBuf = Buffer.from(`--${boundary}`, 'utf8');
  const rawParts = splitBuffer(raw, boundaryBuf);

  const fields: Record<string, string> = {};
  let file: ParsedMultipart['file'];

  for (let part of rawParts) {
    if (part.length === 0) continue;
    if (part.subarray(0, 2).equals(Buffer.from('--'))) break;
    if (part.subarray(0, 2).equals(Buffer.from('\r\n'))) {
      part = part.subarray(2);
    }
    if (part.subarray(part.length - 2).equals(Buffer.from('\r\n'))) {
      part = part.subarray(0, part.length - 2);
    }
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd === -1) continue;

    const headerText = part.subarray(0, headerEnd).toString('utf8');
    const contentBuf = part.subarray(headerEnd + 4);

    const nameMatch = /name="([^"]+)"/i.exec(headerText);
    if (!nameMatch?.[1]) continue;
    const fieldName = nameMatch[1];

    const filenameMatch = /filename="([^"]*)"/i.exec(headerText);
    if (filenameMatch) {
      const ctMatch = /Content-Type:\s*([^\r\n]+)/i.exec(headerText);
      const filename = filenameMatch[1] ?? 'file';
      if (contentBuf.length > MAX_MATERIAL_BYTES) {
        throw new AppError(413, ErrorCode.FILE_TOO_LARGE, 'File exceeds the maximum allowed size of 25 MB.');
      }
      file = {
        fieldName,
        filename,
        declaredContentType: ctMatch?.[1]?.trim() ?? 'application/octet-stream',
        buffer: contentBuf,
      };
    } else {
      fields[fieldName] = contentBuf.toString('utf8');
    }
  }

  return { fields, file };
}
