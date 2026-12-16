import { ApiError, handleApiError, ok } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { isAllowedImageType, keyBelongsToUser, MAX_UPLOAD_BYTES, putObject } from "@/integrations/storage/s3";
import { inc } from "@/server/observability/metrics";

/**
 * PUT /api/uploads/proxy?key=...&contentType=...
 *
 * Server-side upload proxy. Used when the browser cannot PUT directly to the
 * object store (e.g. local MinIO without CORS). The key must belong to the
 * authenticated user (enforced by `keyBelongsToUser`) so this endpoint cannot
 * be abused as an arbitrary-write primitive.
 *
 * Body: raw image bytes (Content-Type = image/*).
 */
export async function PUT(request: Request) {
  try {
    await enforceRateLimit(request, "api:uploads:proxy", { limit: 30, windowMs: 60_000 });
    const user = await requireUser();

    const url = new URL(request.url);
    const key = url.searchParams.get("key") ?? "";
    const contentType = (url.searchParams.get("contentType") ?? request.headers.get("content-type") ?? "").toLowerCase();

    if (!key || !keyBelongsToUser(key, user.id)) {
      throw ApiError.forbidden("Upload key is invalid or does not belong to the current user.");
    }
    if (!isAllowedImageType(contentType)) {
      throw ApiError.badRequest("Unsupported image type.");
    }

    // Derive max size from the key prefix.
    const kind = key.startsWith("avatars/") ? "avatar" : key.startsWith("covers/") ? "cover" : null;
    if (!kind) throw ApiError.badRequest("Invalid upload key.");

    const contentLength = Number(request.headers.get("content-length") ?? "0");
    const maxBytes = MAX_UPLOAD_BYTES[kind];
    if (contentLength > maxBytes) {
      throw ApiError.badRequest(`File is too large. Max for ${kind} is ${Math.floor(maxBytes / 1024 / 1024)} MB.`);
    }

    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength === 0) throw ApiError.badRequest("Empty upload body.");
    if (bytes.byteLength > maxBytes) {
      throw ApiError.badRequest(`File is too large. Max for ${kind} is ${Math.floor(maxBytes / 1024 / 1024)} MB.`);
    }

    const result = await putObject({ key, contentType, body: bytes });
    if (!result) {
      throw new ApiError(503, "STORAGE_NOT_CONFIGURED", "File uploads are not configured on this server.");
    }

    inc("uploadsProxyTotal");
    return ok({ publicUrl: result.publicUrl, key });
  } catch (err) {
    return handleApiError(err);
  }
}
