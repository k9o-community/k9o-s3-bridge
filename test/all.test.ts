import { describe, expect, test, beforeEach } from "bun:test";
import { validateAwsRegion, validateBucketName, validateKeyPrefix, validateBridgeConfig, redactAwsCredential } from "../src/auth.ts";
import { install, uninstall, resetAll, getMode, keyOffsetToPosition, runBulkLoadTick, runBackupTick, verifyBackup, setAnalyticsDataset, runAnalyticsForwardTick } from "../src/main.ts";

const config = {
  bridgeId: "b1", awsRegion: "us-east-1", bucket: "k9o-bridge-prod",
  keyPrefix: "bridge/data/", authMode: "iam_role" as const, mode: "bulk_load" as const,
};

const backupConfig = { ...config, mode: "backup" as const, keyPrefix: "bridge/backup/" };

describe("auth", () => {
  test("validateAwsRegion", () => {
    expect(() => validateAwsRegion("us-east-1")).not.toThrow();
    expect(() => validateAwsRegion("ap-southeast-2")).not.toThrow();
    expect(() => validateAwsRegion("")).toThrow();
    expect(() => validateAwsRegion("us-east")).toThrow();
  });

  test("validateBucketName AWS S3 rules", () => {
    expect(() => validateBucketName("my-bucket")).not.toThrow();
    expect(() => validateBucketName("k9o.data.lake")).not.toThrow();
    expect(() => validateBucketName("")).toThrow();
    expect(() => validateBucketName("ab")).toThrow(/3-63/);
    expect(() => validateBucketName("a".repeat(64))).toThrow(/3-63/);
    expect(() => validateBucketName("Bad-Case")).toThrow();
    expect(() => validateBucketName("-leading")).toThrow();
    expect(() => validateBucketName("trailing-")).toThrow();
    expect(() => validateBucketName("has..dots")).toThrow(/consecutive/);
    expect(() => validateBucketName("192.168.1.1")).toThrow(/IP/);
    expect(() => validateBucketName("xn--idn")).toThrow(/IDN/);
  });

  test("validateKeyPrefix", () => {
    expect(() => validateKeyPrefix("bridge/data/")).not.toThrow();
    expect(() => validateKeyPrefix("flat-key")).not.toThrow();
    expect(() => validateKeyPrefix("")).toThrow();
    expect(() => validateKeyPrefix("Has-Case")).toThrow();
    expect(() => validateKeyPrefix("a".repeat(1025))).toThrow(/1024/);
  });

  test("validateBridgeConfig + S3-compatible endpoint", () => {
    expect(() => validateBridgeConfig(config)).not.toThrow();
    expect(() => validateBridgeConfig({ ...config, endpoint: "https://r2.cloudflarestorage.com" })).not.toThrow();
    expect(() => validateBridgeConfig({ ...config, endpoint: "not-a-url" })).toThrow(/URL/);
  });

  test("redactAwsCredential masks secret + session token", () => {
    const r = redactAwsCredential({ accessKeyId: "AKIA", secretAccessKey: "s", sessionToken: "t", other: "o" });
    expect(r.accessKeyId).toBe("AKIA");
    expect(r.secretAccessKey).toBe("****");
    expect(r.sessionToken).toBe("****");
  });
});

describe("install + mode dispatcher", () => {
  beforeEach(() => resetAll());

  test("install + getMode", () => {
    install(config);
    expect(getMode("b1")).toBe("bulk_load");
    uninstall("b1");
    install(backupConfig);
    expect(getMode("b1")).toBe("backup");
  });

  test("getMode rejects unknown bridge", () => {
    expect(() => getMode("nope")).toThrow();
  });

  test("uninstall idempotent", () => {
    install(config);
    expect(uninstall("b1")).toBe(true);
    expect(uninstall("b1")).toBe(false);
  });
});

describe("keyOffsetToPosition", () => {
  test("packs key + offset monotone within same key", () => {
    const a = keyOffsetToPosition("data/file-001.csv", 0);
    const b = keyOffsetToPosition("data/file-001.csv", 100);
    expect(a.numeric < b.numeric).toBe(true);
    expect(a.kind).toBe("s3-key-offset");
    expect(a.raw).toBe("data/file-001.csv:0");
  });
});

describe("bulk_load mode — runBulkLoadTick", () => {
  beforeEach(() => resetAll());

  test("parses CSV via the file-format-parsers module", () => {
    install(config);
    const csv = "id,name\n1,Alice\n2,Bob";
    const r = runBulkLoadTick("b1", "data/file-001.csv", csv, "csv");
    expect(r.rows.length).toBe(2);
    expect(r.columns).toEqual(["id", "name"]);
    expect(r.rows[0]).toEqual({ id: "1", name: "Alice" });
    expect(r.format).toBe("csv");
    expect(r.position.kind).toBe("s3-key-offset");
  });

  test("parses JSON array", () => {
    install(config);
    const r = runBulkLoadTick("b1", "data/file.json", '[{"a":1},{"a":2}]', "json");
    expect(r.rows.length).toBe(2);
  });

  test("parses NDJSON", () => {
    install(config);
    const r = runBulkLoadTick("b1", "data/file.ndjson", '{"a":1}\n{"a":2}\n{"a":3}', "ndjson");
    expect(r.rows.length).toBe(3);
  });

  test("rejects when bridge is in backup mode", () => {
    install(backupConfig);
    expect(() => runBulkLoadTick("b1", "data/x.csv", "a\n1", "csv")).toThrow(/backup/);
  });

  test("rejects unknown bridge", () => {
    expect(() => runBulkLoadTick("nope", "x", "", "csv")).toThrow();
  });
});

describe("analytics-forward", () => {
  beforeEach(() => resetAll());
  test("no dataset configured -> null, no call made", async () => {
    install(config);
    const r = await runAnalyticsForwardTick("b1", "data/file-001.csv", "id,name\n1,Alice", "csv");
    expect(r).toBeNull();
  });
  test("backup mode -> null even with a dataset configured", async () => {
    install(backupConfig);
    setAnalyticsDataset("b1", "sales_import");
    const r = await runAnalyticsForwardTick("b1", "data/file-001.csv", "id,name\n1,Alice", "csv");
    expect(r).toBeNull();
  });
});

describe("backup mode — runBackupTick + verifyBackup round-trip", () => {
  beforeEach(() => resetAll());

  test("encode + verify round-trip with integrity valid", () => {
    install(backupConfig);
    const headerFields = {
      createdAtMs: 1700000000000, sourceVendor: "postgres", sourceFqn: "public.users",
      collectionSlug: "users", rowCount: 2, schemaHash: "abc123",
    };
    const rows = [{ id: 1, name: "Alice" }, { id: 2, name: "Bob" }];
    const tick = runBackupTick("b1", headerFields, rows, { role: "PROJECT_END_USER", endUserId: "u1" });
    expect(tick.s3Key).toContain("bridge/backup/users/snapshot-");
    expect(tick.byteSize).toBeGreaterThan(0);
    expect(tick.outcome.kind).toBe("built");
    expect(tick.outcome.rowsAffected).toBeUndefined();
    expect(tick.auditRow.bridge_id).toBe("b1");

    const verify = verifyBackup("b1", tick.s3Key, tick.encoded, { role: "PROJECT_END_USER", endUserId: "u1" });
    expect(verify.snapshot.integrityValid).toBe(true);
    expect(verify.snapshot.rows.length).toBe(2);
    expect(verify.auditRow.outcome_kind).toBe("verified");
  });

  test("verify detects tampered backup (integrityValid=false)", () => {
    install(backupConfig);
    const headerFields = {
      createdAtMs: 1700000000001, sourceVendor: "postgres", sourceFqn: "public.users",
      collectionSlug: "users", rowCount: 1, schemaHash: "abc",
    };
    const rows = [{ id: 1, name: "Alice" }];
    const tick = runBackupTick("b1", headerFields, rows, { role: "x", endUserId: "y" });
    const tampered = tick.encoded.replace("Alice", "Mallory");
    const verify = verifyBackup("b1", tick.s3Key, tampered, { role: "x", endUserId: "y" });
    expect(verify.snapshot.integrityValid).toBe(false);
    expect(verify.auditRow.outcome_kind).toBe("conflict_unresolved");
  });

  test("rejects when bridge is in bulk_load mode", () => {
    install(config);
    expect(() => runBackupTick("b1", {
      createdAtMs: 1700000000000, sourceVendor: "x", sourceFqn: "y.z",
      collectionSlug: "u", rowCount: 0, schemaHash: "h",
    }, [], { role: "x", endUserId: "y" })).toThrow(/bulk_load/);
  });
});
