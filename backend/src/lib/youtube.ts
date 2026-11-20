import { badRequest, ErrorCode } from './errors.js';

/**
 * D-12 & Phase 4:
 * Accept only valid YouTube links (youtube.com or youtu.be).
 * Extract and store the 11-character video ID, never the raw URL.
 * Reject everything else (javascript:, data:, look-alike domains, non-HTTPS, invalid IDs).
 */
const ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

export function extractYouTubeVideoId(rawInput: string): string {
  const input = rawInput.trim();
  if (!input || input.length > 500) {
    throw badRequest(ErrorCode.INVALID_YOUTUBE_LINK, 'Enter a valid YouTube link (youtube.com or youtu.be).');
  }

  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    throw badRequest(ErrorCode.INVALID_YOUTUBE_LINK, 'Enter a valid YouTube link starting with https://.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw badRequest(ErrorCode.INVALID_YOUTUBE_LINK, 'Only http/https YouTube links are allowed.');
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    throw badRequest(ErrorCode.INVALID_YOUTUBE_LINK, 'Only youtube.com and youtu.be links are accepted.');
  }

  let candidate: string | null = null;

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
    candidate = seg;
  } else {
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (parsed.pathname === '/watch') {
      candidate = parsed.searchParams.get('v');
    } else if (
      segments.length >= 2 &&
      (segments[0] === 'live' || segments[0] === 'embed' || segments[0] === 'shorts' || segments[0] === 'v')
    ) {
      candidate = segments[1] ?? null;
    } else {
      candidate = parsed.searchParams.get('v');
    }
  }

  if (!candidate || !VIDEO_ID_REGEX.test(candidate)) {
    throw badRequest(
      ErrorCode.INVALID_YOUTUBE_LINK,
      'Could not extract a valid 11-character YouTube video ID from the link.',
    );
  }

  return candidate;
}

export function toYouTubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

/**
 * D-14: Privacy-enhanced YouTube embed URL built strictly from a validated 11-char video ID,
 * with autoplay explicitly disabled (`autoplay=0`).
 */
export function toYouTubeNoCookieEmbedUrl(videoId: string): string {
  if (!VIDEO_ID_REGEX.test(videoId)) {
    throw badRequest(ErrorCode.INVALID_YOUTUBE_LINK, 'Invalid stored YouTube video ID.');
  }
  return `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=0&rel=0&modestbranding=1`;
}
