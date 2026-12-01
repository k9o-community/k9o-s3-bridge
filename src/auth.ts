/**
 * k9o-s3-bridge — S3 auth + bucket config.
 *
 * Auth modes:
 *   - access_key: static AWS access key + secret access key
 *   - iam_role: IAM role assumption via STS AssumeRole (preferred for production)
 *   - workload_identity: K8s/EKS Pod Identity / IRSA / IMDSv2
 *   - sso: AWS SSO + temporary session token
 *
 * Mode dispatcher:
 *   - bulk_load: ingest files from S3 (CSV/JSON/NDJSON/Parquet/Avro via the parsers in src/shared)
 *   - backup: dump K9O collections to S3 in k9o-backup-v1 snapshot format
 */

import { validateBridgeIdentifier } from "./shared/index.ts";

export type AuthMode = "access_key" | "iam_role" | "workload_identity" | "sso";
export type Mode = "bulk_load" | "backup";

export type BridgeConnectionConfig = {
  /** AWS region (e.g. "us-east-1") */
  awsRegion: string;
  /** S3 bucket name */
  bucket: string;
  /** S3 key prefix for bridge-controlled objects */
  keyPrefix: string;
  /** Auth mode */
  authMode: AuthMode;
  /** Mode dispatcher */
  mode: Mode;
  /** S3-compatible endpoint URL (for MinIO / Cloudflare R2 / Backblaze B2) */
  endpoint?: string;
  /** SSE algorithm (server-side encryption) */
  sseAlgorithm?: "AES256" | "aws:kms";
  /** Bridge identifier */
  bridgeId: string;
};

export function validateAwsRegion(s: string): void {
  if (!s) throw new Error("awsRegion is empty.");
  if (!/^[a-z]{2,3}-[a-z]+-[0-9]+$/.test(s)) {
    throw new Error(`awsRegion must match "<area>-<sub>-<digit>" (e.g. us-east-1): got "${s}".`);
  }
}

/**
 * validateBucketName — AWS S3 bucket naming rules.
 *
 * 3-63 chars; lowercase letters / digits / dot / hyphen; must start + end with
 * letter or digit; no consecutive dots; no IP-address shape; no `xn--` prefix
 * (reserved for IDN).
 */
export function validateBucketName(s: string): void {
  if (!s) throw new Error("bucket is empty.");
  if (s.length < 3 || s.length > 63) throw new Error(`bucket must be 3-63 chars: got ${s.length}.`);
  if (!/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(s)) {
    throw new Error(`bucket must be lowercase letters/digits/dot/hyphen, start+end alphanumeric: got "${s}".`);
  }
  if (s.includes("..")) {
    throw new Error(`bucket cannot contain consecutive dots: got "${s}".`);
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(s)) {
    throw new Error(`bucket cannot be IP-address shape: got "${s}".`);
  }
  if (s.startsWith("xn--")) {
    throw new Error(`bucket cannot start with "xn--" (reserved for IDN): got "${s}".`);
  }
}

export function validateKeyPrefix(s: string): void {
  if (!s) throw new Error("keyPrefix is empty.");
  if (s.length > 1024) throw new Error("keyPrefix exceeds 1024-byte limit.");
  // S3 keys can contain most chars; bridge enforces a conservative subset
  if (!/^[a-z0-9_/.-][a-z0-9_/.\-]*$/.test(s)) {
    throw new Error(`keyPrefix must be lowercase letters/digits/underscore/slash/dot/hyphen: got "${s}".`);
  }
}

export function validateBridgeConfig(c: Partial<BridgeConnectionConfig>): asserts c is BridgeConnectionConfig {
  if (!c.bridgeId) throw new Error("bridgeId is required.");
  validateBridgeIdentifier(c.bridgeId, "bridgeId");
  validateAwsRegion(c.awsRegion ?? "");
  validateBucketName(c.bucket ?? "");
  validateKeyPrefix(c.keyPrefix ?? "");
  c.authMode = c.authMode ?? "iam_role";
  c.mode = c.mode ?? "bulk_load";
  // S3-compatible endpoint URL validation (when set)
  if (c.endpoint) {
    try {
      new URL(c.endpoint);
    } catch {
      throw new Error(`endpoint not a valid URL: ${c.endpoint}`);
    }
  }
}

export function redactAwsCredential(blob: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...blob };
  for (const k of ["secretAccessKey", "secret_access_key", "sessionToken", "session_token"]) {
    if (typeof out[k] === "string" && (out[k] as string).length > 0) out[k] = "****";
  }
  return out;
}
