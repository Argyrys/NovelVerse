import { S3Client, PutObjectCommand, HeadBucketCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * S3-compatible object storage (Cloudflare R2 in production, MinIO locally).
 *
 * Honest degradation: when storage is not configured, `getStorageConfig()`
 * returns null and the upload API responds with a clear `STORAGE_NOT_CONFIGURED`
 * error instead of pretending an upload succeeded. The rest of the app keeps
 * working — cover/avatar URL fields still accept manual URLs.
 */

export type StorageConfig = {
  bucket: string;
  region: string;
  endpoint: string | null; // null => real AWS/R2 virtual-host style via accountId
  forcePathStyle: boolean;
  publicBaseUrl: string; // no trailing slash
  accessKeyId: string;
  secretAccessKey: string;
};

export type UploadKind = "avatar" | "cover";

export const UPLOAD_KINDS: readonly UploadKind[] = ["avatar", "cover"] as const;

export const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

export const MAX_UPLOAD_BYTES: Record<UploadKind, number> = {
  avatar: 2 * 1024 * 1024, // 2 MB
  cover: 5 * 1024 * 1024, // 5 MB
};

function trimSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

/**
 * Resolve storage configuration from env. Supports two naming styles:
 *  - S3_* (generic / local MinIO)
 *  - R2_* (Cloudflare R2) — used when S3_* is absent
 */
export function getStorageConfig(): StorageConfig | null {
  const accessKeyId = env("S3_ACCESS_KEY_ID") ?? env("R2_ACCESS_KEY_ID");
  const secretAccessKey = env("S3_SECRET_ACCESS_KEY") ?? env("R2_SECRET_ACCESS_KEY");
  const bucket = env("S3_BUCKET") ?? env("R2_BUCKET");
  if (!accessKeyId || !secretAccessKey || !bucket) return null;

  const explicitEndpoint = env("S3_ENDPOINT");
  const accountId = env("R2_ACCOUNT_ID");
  const endpoint = explicitEndpoint ?? (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : null);

  // R2 needs an endpoint or account id; a bare access key with no endpoint is
  // not enough to address a bucket.
  if (!endpoint && !accountId) return null;

  const region = env("S3_REGION") ?? (accountId ? "auto" : "us-east-1");
  const forcePathStyle = (env("S3_FORCE_PATH_STYLE") ?? "").toLowerCase() === "true" || !!explicitEndpoint;

  const publicBase =
    env("S3_PUBLIC_BASE_URL") ??
    env("R2_PUBLIC_URL") ??
    (explicitEndpoint ? `${trimSlash(explicitEndpoint)}/${bucket}` : accountId ? `https://${bucket}.${accountId}.r2.cloudflarestorage.com` : null);

  if (!publicBase) return null;

  return {
    bucket,
    region,
    endpoint,
    forcePathStyle,
    publicBaseUrl: trimSlash(publicBase),
    accessKeyId,
    secretAccessKey,
  };
}

export function isStorageConfigured(): boolean {
  return getStorageConfig() !== null;
}

let cachedClient: S3Client | null = null;
let cachedKey: string | null = null;

function configKey(config: StorageConfig): string {
  return [config.endpoint, config.region, config.bucket, config.accessKeyId, config.forcePathStyle].join("|");
}

export function getS3Client(config = getStorageConfig()): S3Client | null {
  if (!config) return null;
  const key = configKey(config);
  if (cachedClient && cachedKey === key) return cachedClient;
  cachedClient = new S3Client({
    region: config.region,
    endpoint: config.endpoint ?? undefined,
    forcePathStyle: config.forcePathStyle,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  });
  cachedKey = key;
  return cachedClient;
}

export function extForContentType(contentType: string): string | null {
  return ALLOWED_IMAGE_TYPES[contentType.toLowerCase()] ?? null;
}

export function isAllowedImageType(contentType: string): boolean {
  return Object.hasOwn(ALLOWED_IMAGE_TYPES, contentType.toLowerCase());
}

function randomId(): string {
  // 16 bytes of randomness, url-safe.
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function buildObjectKey(kind: UploadKind, userId: string, contentType: string): string {
  const ext = extForContentType(contentType);
  if (!ext) throw new Error(`Unsupported content type: ${contentType}`);
  const date = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  return `${kind}s/${userId}/${date}/${randomId()}.${ext}`;
}

export function publicUrlForKey(config: StorageConfig, key: string): string {
  return `${config.publicBaseUrl}/${key}`;
}

/**
 * Verify a key belongs to the authenticated user and has an expected shape.
 * Prevents the proxy endpoint from being used as an arbitrary-write primitive.
 */
export function keyBelongsToUser(key: string, userId: string): boolean {
  const safeUser = userId.replace(/[^a-zA-Z0-9-]/g, "");
  if (!safeUser) return false;
  const re = new RegExp(`^(avatar|cover)s/${safeUser}/\\d{4}-\\d{2}-\\d{2}/[a-f0-9]{32}\\.(jpg|png|webp|gif|avif)$`);
  return re.test(key);
}

export type PresignedUpload = {
  method: "PUT";
  uploadUrl: string;
  publicUrl: string;
  key: string;
  headers: { "Content-Type": string };
  expiresInSeconds: number;
};

export async function createPresignedUpload(opts: {
  kind: UploadKind;
  userId: string;
  contentType: string;
}): Promise<PresignedUpload | null> {
  const config = getStorageConfig();
  const client = getS3Client(config ?? undefined);
  if (!config || !client) return null;

  const key = buildObjectKey(opts.kind, opts.userId, opts.contentType);
  const command = new PutObjectCommand({
    Bucket: config.bucket,
    Key: key,
    ContentType: opts.contentType,
    // Public-read is handled by bucket policy / R2 public bucket; no ACL.
  });
  const expiresInSeconds = 300;
  const uploadUrl = await getSignedUrl(client, command, { expiresIn: expiresInSeconds });

  return {
    method: "PUT",
    uploadUrl,
    publicUrl: publicUrlForKey(config, key),
    key,
    headers: { "Content-Type": opts.contentType },
    expiresInSeconds,
  };
}

/** Server-side upload (proxy path). Used when direct browser PUT is not viable. */
export async function putObject(opts: {
  key: string;
  contentType: string;
  body: Uint8Array;
}): Promise<{ publicUrl: string } | null> {
  const config = getStorageConfig();
  const client = getS3Client(config ?? undefined);
  if (!config || !client) return null;

  await client.send(
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: opts.key,
      Body: opts.body,
      ContentType: opts.contentType,
    }),
  );
  return { publicUrl: publicUrlForKey(config, opts.key) };
}

/** Cheap liveness probe for /api/health. Never throws. */
export async function probeStorage(): Promise<"ok" | "degraded" | "not_configured"> {
  const config = getStorageConfig();
  const client = getS3Client(config ?? undefined);
  if (!config || !client) return "not_configured";
  try {
    await client.send(new HeadBucketCommand({ Bucket: config.bucket }));
    return "ok";
  } catch {
    return "degraded";
  }
}
