import { z } from "zod";
import { handleApiError, ok, parseBody, ApiError } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import {
  ALLOWED_IMAGE_TYPES,
  MAX_UPLOAD_BYTES,
  UPLOAD_KINDS,
  createPresignedUpload,
  getStorageConfig,
  isAllowedImageType,
} from "@/integrations/storage/s3";
import { inc } from "@/server/observability/metrics";

const bodySchema = z.object({
  kind: z.enum(UPLOAD_KINDS),
  contentType: z.string().trim().min(1).max(100),
  size: z.number().int().positive(),
});

/**
 * POST /api/uploads/presign
 *
 * Returns a short-lived upload target for an avatar or cover image.
 *
 * - When object storage is configured for a real (CORS-capable) S3/R2
 *   endpoint, returns a presigned PUT URL the browser can upload to directly.
 * - When the endpoint is a local/loopback S3 (e.g. MinIO dev) where browser
 *   CORS may not be available, returns the server-proxy upload URL instead.
 * - When storage is not configured, returns 503 STORAGE_NOT_CONFIGURED so the
 *   UI can fall back to a manual URL (no silent failure).
 */
export async function POST(request: Request) {
  try {
    await enforceRateLimit(request, "api:uploads", { limit: 30, windowMs: 60_000 });
    const user = await requireUser();
    const body = await parseBody(request, bodySchema);

    const contentType = body.contentType.toLowerCase();
    if (!isAllowedImageType(contentType)) {
      throw ApiError.badRequest(
        `Unsupported image type "${body.contentType}". Allowed: ${Object.keys(ALLOWED_IMAGE_TYPES).join(", ")}.`,
      );
    }

    const maxBytes = MAX_UPLOAD_BYTES[body.kind];
    if (body.size > maxBytes) {
      throw ApiError.badRequest(
        `File is too large (${Math.ceil(body.size / 1024 / 1024)} MB). Max for ${body.kind} is ${Math.floor(maxBytes / 1024 / 1024)} MB.`,
      );
    }

    const config = getStorageConfig();
    if (!config) {
      throw new ApiError(
        503,
        "STORAGE_NOT_CONFIGURED",
        "File uploads are not configured on this server. Paste an image URL instead, or configure S3/R2 env vars (see .env.example).",
      );
    }

    const presigned = await createPresignedUpload({
      kind: body.kind,
      userId: user.id,
      contentType,
    });
    if (!presigned) {
      throw new ApiError(503, "STORAGE_NOT_CONFIGURED", "File uploads are not configured on this server.");
    }

    // Local/loopback endpoints (MinIO dev) often lack browser CORS config.
    // Route those through the server proxy so uploads work out of the box.
    const proxyMode = isLoopbackEndpoint(config.endpoint);
    if (proxyMode) {
      const params = new URLSearchParams({ key: presigned.key, contentType });
      inc("uploadsPresignedTotal");
      return ok({
        mode: "proxy" as const,
        uploadUrl: `/api/uploads/proxy?${params.toString()}`,
        publicUrl: presigned.publicUrl,
        key: presigned.key,
        method: "PUT" as const,
        headers: { "Content-Type": contentType },
        maxBytes,
        expiresInSeconds: presigned.expiresInSeconds,
      });
    }

    inc("uploadsPresignedTotal");
    return ok({
      mode: "presigned" as const,
      uploadUrl: presigned.uploadUrl,
      publicUrl: presigned.publicUrl,
      key: presigned.key,
      method: "PUT" as const,
      headers: presigned.headers,
      maxBytes,
      expiresInSeconds: presigned.expiresInSeconds,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

function isLoopbackEndpoint(endpoint: string | null): boolean {
  if (!endpoint) return false;
  try {
    const host = new URL(endpoint).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}
