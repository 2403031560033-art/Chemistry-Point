import { ErrorCode, badRequest } from '../../lib/errors.js';

/**
 * Phase 7B (D-34): Strict Google Forms URL normalizer & validator.
 *
 * Rules:
 * - Accept ONLY `https:` links whose host is EXACLY `forms.gle` or `docs.google.com`
 *   with a normalized path starting with `/forms` (and non-root path on `forms.gle`).
 * - Reject everything else:
 *   - `http:`, `javascript:`, `data:`, `file:`, or any non-https scheme
 *   - URLs with user info (`user@host` or `user:pass@host`)
 *   - Non-standard ports
 *   - Look-alike hosts (`docs.google.com.evil.com`, `evilforms.gle`, `sub.forms.gle`)
 *   - `docs.google.com` paths outside `/forms` (e.g. `/spreadsheets`, `/document`, `/forms/../document`)
 *   - Malformed URLs or protocol-relative URLs
 */
export function normalizeAndValidateFeedbackUrl(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 500) {
    throw badRequest(
      ErrorCode.INVALID_FEEDBACK_URL,
      'Feedback form URL must be a valid https://forms.gle/... or https://docs.google.com/forms/... link.',
    );
  }

  // Reject backslashes or raw whitespace/control characters inside the URL before URL parser normalizes them
  if (/[\s\\]/.test(trimmed)) {
    throw badRequest(
      ErrorCode.INVALID_FEEDBACK_URL,
      'Feedback form URL contains invalid characters.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw badRequest(
      ErrorCode.INVALID_FEEDBACK_URL,
      'Feedback form URL is malformed. Use https://forms.gle/... or https://docs.google.com/forms/...',
    );
  }

  if (parsed.protocol !== 'https:') {
    throw badRequest(
      ErrorCode.INVALID_FEEDBACK_URL,
      'Feedback form URL must use https://.',
    );
  }

  if (parsed.username !== '' || parsed.password !== '' || trimmed.includes('@')) {
    throw badRequest(
      ErrorCode.INVALID_FEEDBACK_URL,
      'Feedback form URL must not contain user info (user@host).',
    );
  }

  if (parsed.port !== '') {
    throw badRequest(
      ErrorCode.INVALID_FEEDBACK_URL,
      'Feedback form URL must not specify a custom port.',
    );
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;

  // Reject encoded path-traversal sequences (%2e / ..)
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    throw badRequest(ErrorCode.INVALID_FEEDBACK_URL, 'Feedback form URL path is invalid.');
  }
  if (decodedPath.includes('..') || decodedPath.includes('\\')) {
    throw badRequest(ErrorCode.INVALID_FEEDBACK_URL, 'Feedback form URL path is invalid.');
  }

  if (host === 'forms.gle') {
    // Must have a non-empty form slug path like /abcXYZ123
    const slug = pathname.replace(/^\/+|\/+$/g, '');
    if (!slug || slug.includes('/')) {
      throw badRequest(
        ErrorCode.INVALID_FEEDBACK_URL,
        'forms.gle link must include a valid form ID path (e.g. https://forms.gle/abc123).',
      );
    }
    return parsed.toString();
  }

  if (host === 'docs.google.com') {
    if (
      !(pathname === '/forms' || pathname.startsWith('/forms/')) ||
      pathname.replace(/^\/forms\/?/, '').trim() === ''
    ) {
      throw badRequest(
        ErrorCode.INVALID_FEEDBACK_URL,
        'docs.google.com link must start with /forms/ (e.g. https://docs.google.com/forms/d/e/.../viewform).',
      );
    }
    return parsed.toString();
  }

  throw badRequest(
    ErrorCode.INVALID_FEEDBACK_URL,
    'Only https://forms.gle/... or https://docs.google.com/forms/... links are allowed.',
  );
}
