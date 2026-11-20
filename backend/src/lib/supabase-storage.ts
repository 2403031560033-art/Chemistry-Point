import type { Env } from '../config/env.js';
import { AppError, ErrorCode } from './errors.js';
import { SIGNED_URL_EXPIRES_IN_SECONDS } from './file-validation.js';

export interface StorageProvider {
  readonly bucket: string;
  uploadObject(path: string, body: Buffer, mimeType: string): Promise<void>;
  deleteObject(path: string): Promise<void>;
  createSignedDownloadUrl(path: string, expiresInSeconds?: number, downloadFileName?: string): Promise<{
    signedUrl: string;
    expiresInSeconds: number;
  }>;
}

function encodeStoragePath(objectPath: string): string {
  return objectPath
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

/**
 * Private Supabase Storage REST client (D-21 to D-23).
 * Uses ONLY the backend SUPABASE_SERVICE_ROLE_KEY over HTTPS.
 * The service-role key is never returned or logged.
 */
export class SupabaseStorageClient implements StorageProvider {
  public readonly bucket: string;
  private readonly baseUrl: string;
  private readonly serviceKey: string;
  private bucketEnsured = false;

  constructor(opts: { url: string; serviceRoleKey: string; bucket: string }) {
    this.baseUrl = opts.url
      .replace(/#.*$/, '')
      .trim()
      .replace(/^[<'"\s]+|[>'"\s/]+$/g, '');
    this.serviceKey = opts.serviceRoleKey
      .replace(/#.*$/, '')
      .trim()
      .replace(/^[<'"\s]+|[>'"\s]+$/g, '');
    this.bucket = opts.bucket
      .replace(/#.*$/, '')
      .trim()
      .replace(/^[<'"\s]+|[>'"\s]+$/g, '');
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      Authorization: `Bearer ${this.serviceKey}`,
      apikey: this.serviceKey,
      ...extra,
    };
  }

  /** Ensure the configured private bucket exists (idempotent; creates it with public:false if missing). */
  async ensurePrivateBucket(): Promise<void> {
    if (this.bucketEnsured) return;
    const getRes = await fetch(
      `${this.baseUrl}/storage/v1/bucket/${encodeURIComponent(this.bucket)}`,
      {
        method: 'GET',
        headers: this.headers({ Accept: 'application/json' }),
      },
    );

    if (getRes.ok) {
      const info = (await getRes.json().catch(() => null)) as { public?: boolean } | null;
      if (info && info.public === true) {
        // Force bucket to private per Global Rules & D-22
        await fetch(`${this.baseUrl}/storage/v1/bucket/${encodeURIComponent(this.bucket)}`, {
          method: 'PUT',
          headers: this.headers({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ id: this.bucket, name: this.bucket, public: false }),
        });
      }
      this.bucketEnsured = true;
      return;
    }

    if (getRes.status === 404 || getRes.status === 400) {
      const createRes = await fetch(`${this.baseUrl}/storage/v1/bucket`, {
        method: 'POST',
        headers: this.headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          id: this.bucket,
          name: this.bucket,
          public: false,
        }),
      });
      if (!createRes.ok && createRes.status !== 409) {
        throw new AppError(
          502,
          ErrorCode.STORAGE_ERROR,
          `Supabase Storage bucket setup failed (HTTP ${createRes.status}).`,
        );
      }
      this.bucketEnsured = true;
      return;
    }

    throw new AppError(
      502,
      ErrorCode.STORAGE_ERROR,
      `Supabase Storage bucket check failed (HTTP ${getRes.status}).`,
    );
  }

  async uploadObject(objectPath: string, body: Buffer, mimeType: string): Promise<void> {
    await this.ensurePrivateBucket();
    const encodedPath = encodeStoragePath(objectPath);
    const res = await fetch(
      `${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.bucket)}/${encodedPath}`,
      {
        method: 'POST',
        headers: this.headers({
          'Content-Type': mimeType,
          'x-upsert': 'true',
        }),
        body: new Uint8Array(body),
      },
    );
    if (!res.ok) {
      throw new AppError(
        502,
        ErrorCode.STORAGE_ERROR,
        `Failed to upload file to private storage (HTTP ${res.status}).`,
      );
    }
  }

  async deleteObject(objectPath: string): Promise<void> {
    const encodedPath = encodeStoragePath(objectPath);
    await fetch(
      `${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.bucket)}/${encodedPath}`,
      {
        method: 'DELETE',
        headers: this.headers(),
      },
    ).catch(() => undefined);
  }

  async createSignedDownloadUrl(
    objectPath: string,
    expiresInSeconds = SIGNED_URL_EXPIRES_IN_SECONDS,
    downloadFileName?: string,
  ): Promise<{ signedUrl: string; expiresInSeconds: number }> {
    const encodedPath = encodeStoragePath(objectPath);
    const res = await fetch(
      `${this.baseUrl}/storage/v1/object/sign/${encodeURIComponent(this.bucket)}/${encodedPath}`,
      {
        method: 'POST',
        headers: this.headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ expiresIn: expiresInSeconds }),
      },
    );
    if (!res.ok) {
      throw new AppError(
        502,
        ErrorCode.STORAGE_ERROR,
        `Failed to generate signed download link (HTTP ${res.status}).`,
      );
    }
    const payload = (await res.json()) as { signedURL?: string; signedUrl?: string };
    const relativeOrFull = payload.signedURL ?? payload.signedUrl;
    if (!relativeOrFull) {
      throw new AppError(502, ErrorCode.STORAGE_ERROR, 'Storage provider returned an invalid signed link.');
    }

    let signedUrl = relativeOrFull.startsWith('http')
      ? relativeOrFull
      : relativeOrFull.startsWith('/storage/v1')
        ? `${this.baseUrl}${relativeOrFull}`
        : `${this.baseUrl}/storage/v1${relativeOrFull.startsWith('/') ? '' : '/'}${relativeOrFull}`;

    if (downloadFileName) {
      const sep = signedUrl.includes('?') ? '&' : '?';
      signedUrl = `${signedUrl}${sep}download=${encodeURIComponent(downloadFileName)}`;
    }

    return { signedUrl, expiresInSeconds };
  }
}

export function createStorageFromEnv(env: Env): StorageProvider {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_BUCKET_MATERIALS) {
    return {
      bucket: env.SUPABASE_BUCKET_MATERIALS ?? 'unconfigured',
      async uploadObject() {
        throw new AppError(
          503,
          ErrorCode.STORAGE_NOT_CONFIGURED,
          'File storage is not configured on this server (missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or SUPABASE_BUCKET_MATERIALS).',
        );
      },
      async deleteObject() {
        /* no-op when unconfigured */
      },
      async createSignedDownloadUrl() {
        throw new AppError(
          503,
          ErrorCode.STORAGE_NOT_CONFIGURED,
          'File storage is not configured on this server.',
        );
      },
    };
  }

  return new SupabaseStorageClient({
    url: env.SUPABASE_URL,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    bucket: env.SUPABASE_BUCKET_MATERIALS,
  });
}
