import { afterEach, describe, expect, it } from "vitest";
import { buildObjectKey, extForContentType, getStorageConfig, isAllowedImageType, keyBelongsToUser, MAX_UPLOAD_BYTES, publicUrlForKey } from "@/integrations/storage/s3";

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  // Restore env keys the tests mutate.
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL_ENV)) delete process.env[key];
  }
  Object.assign(process.env, ORIGINAL_ENV);
});

describe("storage config", () => {
  it("returns null when credentials are missing", () => {
    delete process.env.S3_ACCESS_KEY_ID;
    delete process.env.S3_SECRET_ACCESS_KEY;
    delete process.env.R2_ACCESS_KEY_ID;
    delete process.env.R2_SECRET_ACCESS_KEY;
    expect(getStorageConfig()).toBeNull();
  });

  it("resolves local MinIO config from S3_* env", () => {
    process.env.S3_ENDPOINT = "http://localhost:9000";
    process.env.S3_REGION = "us-east-1";
    process.env.S3_BUCKET = "novelverse";
    process.env.S3_ACCESS_KEY_ID = "minioadmin";
    process.env.S3_SECRET_ACCESS_KEY = "minioadmin";
    process.env.S3_FORCE_PATH_STYLE = "true";
    process.env.S3_PUBLIC_BASE_URL = "http://localhost:9000/novelverse";

    const cfg = getStorageConfig();
    expect(cfg).not.toBeNull();
    expect(cfg?.endpoint).toBe("http://localhost:9000");
    expect(cfg?.forcePathStyle).toBe(true);
    expect(cfg?.publicBaseUrl).toBe("http://localhost:9000/novelverse");
  });
});

describe("storage key/validation", () => {
  it("accepts allowed image types and rejects others", () => {
    expect(isAllowedImageType("image/png")).toBe(true);
    expect(isAllowedImageType("image/webp")).toBe(true);
    expect(extForContentType("image/jpeg")).toBe("jpg");
    expect(isAllowedImageType("image/svg+xml")).toBe(false);
    expect(isAllowedImageType("application/pdf")).toBe(false);
  });

  it("builds a user-scoped object key", () => {
    const key = buildObjectKey("cover", "user-123", "image/png");
    expect(key).toMatch(/^covers\/user-123\/\d{4}-\d{2}-\d{2}\/[a-f0-9]{32}\.png$/);
  });

  it("validates key ownership", () => {
    const key = "avatars/user-123/2026-12-15/0123456789abcdef0123456789abcdef.png";
    expect(keyBelongsToUser(key, "user-123")).toBe(true);
    expect(keyBelongsToUser(key, "other-user")).toBe(false);
    expect(keyBelongsToUser("../avatars/user-123/x.png", "user-123")).toBe(false);
  });

  it("builds a public URL", () => {
    const url = publicUrlForKey(
      {
        bucket: "novelverse",
        region: "us-east-1",
        endpoint: "http://localhost:9000",
        forcePathStyle: true,
        publicBaseUrl: "http://localhost:9000/novelverse",
        accessKeyId: "x",
        secretAccessKey: "y",
      },
      "covers/u/2026-12-15/abc.png",
    );
    expect(url).toBe("http://localhost:9000/novelverse/covers/u/2026-12-15/abc.png");
  });

  it("exposes upload limits", () => {
    expect(MAX_UPLOAD_BYTES.avatar).toBe(2 * 1024 * 1024);
    expect(MAX_UPLOAD_BYTES.cover).toBe(5 * 1024 * 1024);
  });
});
