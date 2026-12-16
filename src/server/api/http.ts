import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { inc } from "@/server/observability/metrics";
import { logger } from "@/server/observability/logger";

/**
 * Consistent REST envelope:
 *   success: { success: true,  data: T }
 *   failure: { success: false, error: { code, message, details? } }
 */

export type ApiErrorBody = {
  success: false;
  error: { code: string; message: string; details?: unknown };
};

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }

  static unauthorized(message = "Authentication required.") {
    return new ApiError(401, "UNAUTHORIZED", message);
  }

  static forbidden(message = "You do not have permission to perform this action.") {
    return new ApiError(403, "FORBIDDEN", message);
  }

  static notFound(message = "Resource not found.") {
    return new ApiError(404, "NOT_FOUND", message);
  }

  static badRequest(message: string, details?: unknown) {
    return new ApiError(400, "VALIDATION_ERROR", message, details);
  }

  static conflict(message: string, details?: unknown) {
    return new ApiError(409, "CONFLICT", message, details);
  }

  static tooMany(message = "Too many requests. Please slow down.", retryAfterSeconds = 60) {
    return new ApiError(429, "RATE_LIMITED", message, { retryAfterSeconds });
  }

  static internal(message = "Something went wrong on our side.") {
    return new ApiError(500, "INTERNAL_ERROR", message);
  }
}

export function ok<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json({ success: true, data }, init);
}

export function fail(error: ApiErrorBody["error"], init?: ResponseInit): NextResponse {
  const status = init?.status ?? 500;
  return NextResponse.json({ success: false, error }, { ...init, status });
}

/** Convert any thrown value into a consistent JSON error response. */
export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ZodError) {
    return fail(
      {
        code: "VALIDATION_ERROR",
        message: "The submitted data is invalid.",
        details: err.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 },
    );
  }

  if (err instanceof ApiError) {
    const headers: Record<string, string> = {};
    if (err.status === 429 && err.details && typeof err.details === "object") {
      const { retryAfterSeconds } = err.details as { retryAfterSeconds?: number };
      if (typeof retryAfterSeconds === "number") headers["Retry-After"] = String(retryAfterSeconds);
      inc("httpRateLimitedTotal");
    }
    if (err.status >= 500) {
      inc("httpErrorsTotal");
      logger.error("api_error", { code: err.code, status: err.status, message: err.message });
    }
    return fail(
      { code: err.code, message: err.message, details: err.details },
      { status: err.status, headers },
    );
  }

  // Never leak internals to the client.
  inc("httpErrorsTotal");
  logger.error("unhandled_api_error", { error: err instanceof Error ? err.message : String(err) });
  return fail({ code: "INTERNAL_ERROR", message: "Something went wrong on our side." }, { status: 500 });
}

/** Parse and validate a JSON request body against a Zod schema. */
export async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw ApiError.badRequest("Request body must be valid JSON.");
  }
  return schema.parse(raw);
}

/** Validate search params (GET) against a Zod schema. */
export function parseSearchParams<T>(request: Request, schema: ZodType<T>): T {
  const url = new URL(request.url);
  return schema.parse(Object.fromEntries(url.searchParams));
}

export type Pagination = { page: number; pageSize: number; skip: number; take: number };

export const paginationSchemaShape = {
  page: 1,
  pageSize: 24,
  maxPageSize: 60,
};

export function paginationMeta(page: number, pageSize: number, total: number) {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    hasNext: page * pageSize < total,
    hasPrev: page > 1,
  };
}

export type PaginationMeta = ReturnType<typeof paginationMeta>;
