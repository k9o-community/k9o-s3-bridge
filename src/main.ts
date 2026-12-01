/**
 * k9o-s3-bridge — unified S3 bridge.
 *
 * Mode dispatcher:
 *   - bulk_load mode: consume files from S3 (per-extension key prefix) +
 *     parse via the file-format-parsers module in src/shared (CSV/JSON/NDJSON
 *     + Parquet/Avro stubs); each row becomes a Stack-side document.
 *   - backup mode: dump K9O collections to S3 in k9o-backup-v1 snapshot
 *     format (NDJSON body + integrity-hash footer) via the shared
 *     backup-format encodeBackupSnapshot.
 *
 * No CDC vehicle (this is one-shot ingestion / dump, not streaming change
 * capture). Position cursor is per-object S3 key (lexicographic) + per-row
 * offset within a file (numeric). Caller resumes from (last_key, last_offset).
 */

import {
  type Position,
  parseByFormat, type FileFormat, type ParsedRow, type ParseResult, type ParseOptions,
  encodeBackupSnapshot, decodeBackupSnapshot, type BackupHeader, type BackupSnapshot,
  buildAuditLedgerRow, type AuditLedgerRow, type WriteOutcome,
} from "./shared/index.ts";
import { type BridgeConnectionConfig, type Mode, validateBridgeConfig, redactAwsCredential } from "./auth.ts";
import { forwardToAnalytics, type AnalyticsForwardResult } from "./analytics-forward.ts";

export type InstalledBridge = {
  config: BridgeConnectionConfig;
  lastConfirmedPosition: Position;
  /** target Pulse Analytics Dataset slug for runAnalyticsForwardTick (bulk_load mode only). null = not configured. */
  analyticsDatasetSlug: string | null;
};

const installed = new Map<string, InstalledBridge>();

export function install(config: Partial<BridgeConnectionConfig>): InstalledBridge {
  validateBridgeConfig(config);
  const bridge: InstalledBridge = {
    config,
    lastConfirmedPosition: { kind: "s3-key-offset", raw: "", numeric: 0n },
    analyticsDatasetSlug: null,
  };
  installed.set(config.bridgeId, bridge);
  return bridge;
}

/** setAnalyticsDataset — configure (or clear, with null) the analytics forward target. */
export function setAnalyticsDataset(bridgeId: string, datasetSlug: string | null): void {
  const bridge = installed.get(bridgeId);
  if (!bridge) throw new Error(`bridge "${bridgeId}" not installed`);
  bridge.analyticsDatasetSlug = datasetSlug;
}

export function uninstall(bridgeId: string): boolean {
  return installed.delete(bridgeId);
}

export function resetAll(): void {
  installed.clear();
}

export function getMode(bridgeId: string): Mode {
  const bridge = installed.get(bridgeId);
  if (!bridge) throw new Error(`bridge "${bridgeId}" not installed`);
  return bridge.config.mode;
}

/**
 * keyOffsetToPosition — pack (S3 key + row offset) into Position.
 *
 * Composite ordering scheme: hash the key prefix (last 16 chars for entropy)
 * + use row offset in low 32 bits. Within a single key, ordering by offset
 * is monotone; across keys, ordering is by hash (not strictly lexicographic).
 * Caller stores (key, offset) tuple in bridge_sync_state for true resume.
 */
export function keyOffsetToPosition(s3Key: string, rowOffset: number): Position {
  let h = 0n;
  // Hash the last 16 chars (or all if shorter) for distinguishing recent keys
  const tail = s3Key.slice(-16);
  for (let i = 0; i < tail.length; i++) {
    h = ((h << 5n) - h + BigInt(tail.charCodeAt(i))) & 0xFFFFFFFFn;
  }
  const numeric = (h << 32n) | BigInt(rowOffset);
  return { kind: "s3-key-offset", raw: `${s3Key}:${rowOffset}`, numeric };
}

/**
 * BulkLoadTickResult — outcome of a single bulk-load tick.
 */
export type BulkLoadTickResult = {
  rows: ParsedRow[];
  columns: string[];
  truncated: boolean;
  position: Position;
  format: FileFormat;
};

/**
 * runBulkLoadTick — bulk-load mode: parse a single S3 object into rows.
 *
 * Caller fetched the object content + filename; this fn dispatches to the
 * appropriate parser via parseByFormat + returns rows for
 * insertion into K9O collections.
 */
export function runBulkLoadTick(
  bridgeId: string, s3Key: string, content: string | Uint8Array, format: FileFormat,
  opts: ParseOptions = {},
): BulkLoadTickResult {
  const bridge = installed.get(bridgeId);
  if (!bridge) throw new Error(`bridge "${bridgeId}" not installed`);
  if (bridge.config.mode !== "bulk_load") {
    throw new Error(`bridge "${bridgeId}" is in mode "${bridge.config.mode}"; expected "bulk_load"`);
  }
  const result: ParseResult = parseByFormat(format, content, opts);
  const position = keyOffsetToPosition(s3Key, result.rows.length);
  if (position.numeric > bridge.lastConfirmedPosition.numeric) {
    bridge.lastConfirmedPosition = position;
  }
  return { rows: result.rows, columns: result.columns, truncated: result.truncated, position, format };
}

/**
 * runAnalyticsForwardTick — parse the S3 object exactly like
 * runBulkLoadTick does, then forward the resulting rows to this bridge's
 * configured analytics Dataset. Returns null (no call made) when no Dataset
 * is configured, or when this bridge isn't in bulk_load mode — same
 * "nothing to do" shape as an empty tick, not an error. rows/columns/
 * truncated/position/format are included so the caller can also do the
 * ordinary Stack-side insertion from the SAME parse (no double-parse).
 */
export async function runAnalyticsForwardTick(
  bridgeId: string, s3Key: string, content: string | Uint8Array, format: FileFormat,
  opts: ParseOptions = {},
): Promise<(BulkLoadTickResult & { forward: AnalyticsForwardResult }) | null> {
  const bridge = installed.get(bridgeId);
  if (!bridge) throw new Error(`bridge "${bridgeId}" not installed`);
  if (!bridge.analyticsDatasetSlug || bridge.config.mode !== "bulk_load") return null;
  const tick = runBulkLoadTick(bridgeId, s3Key, content, format, opts);
  const forward = await forwardToAnalytics(bridge.analyticsDatasetSlug, tick.rows);
  return { ...tick, forward };
}

/**
 * BackupTickResult — outcome of a single backup-mode dump.
 */
export type BackupTickResult = {
  encoded: string;
  s3Key: string;
  byteSize: number;
  position: Position;
  outcome: WriteOutcome;
  auditRow: AuditLedgerRow;
};

/**
 * runBackupTick — backup mode: encode a snapshot of K9O collection rows.
 *
 * Output is the encoded snapshot string ready for S3 PutObject by the
 * gateway driver. Audit ledger row included for transparency-anchor inclusion.
 */
export function runBackupTick(
  bridgeId: string, header: Omit<BackupHeader, "format">, rows: readonly Record<string, unknown>[],
  actor: { role: string; endUserId: string },
): BackupTickResult {
  const bridge = installed.get(bridgeId);
  if (!bridge) throw new Error(`bridge "${bridgeId}" not installed`);
  if (bridge.config.mode !== "backup") {
    throw new Error(`bridge "${bridgeId}" is in mode "${bridge.config.mode}"; expected "backup"`);
  }
  const encoded = encodeBackupSnapshot(header, rows);
  const s3Key = `${bridge.config.keyPrefix.replace(/\/$/, "")}/${header.collectionSlug}/snapshot-${header.createdAtMs}.k9o-backup-v1`;
  const position = keyOffsetToPosition(s3Key, rows.length);
  if (position.numeric > bridge.lastConfirmedPosition.numeric) {
    bridge.lastConfirmedPosition = position;
  }
  const outcome: WriteOutcome = { kind: "built", statement: `S3 PUT ${s3Key}` };
  const auditRow = buildAuditLedgerRow(
    bridgeId, header.sourceFqn, "backup", outcome, "stack_won",
    actor, { vendorPosition: position.raw, notes: `bytes=${encoded.length} rows=${rows.length}` },
  );
  return { encoded, s3Key, byteSize: encoded.length, position, outcome, auditRow };
}

/**
 * verifyBackup — decode + integrity-check a backup snapshot fetched from S3.
 *
 * Delegates to decodeBackupSnapshot which returns integrityValid
 * flag; this fn re-emits an audit row recording the verify outcome.
 */
export function verifyBackup(
  bridgeId: string, s3Key: string, encodedContent: string,
  actor: { role: string; endUserId: string },
): { snapshot: BackupSnapshot; auditRow: AuditLedgerRow } {
  const bridge = installed.get(bridgeId);
  if (!bridge) throw new Error(`bridge "${bridgeId}" not installed`);
  const snapshot = decodeBackupSnapshot(encodedContent);
  // Nothing is written: a match is "verified", a mismatch stays "conflict_unresolved".
  // Neither carries rows_affected; the rows read are in `notes`.
  const outcome: WriteOutcome = snapshot.integrityValid
    ? { kind: "verified", reason: "integrity hash matched" }
    : { kind: "conflict_unresolved", reason: "integrity hash MISMATCH" };
  const auditRow = buildAuditLedgerRow(
    bridgeId, snapshot.header.sourceFqn, "verify", outcome,
    snapshot.integrityValid ? "stack_won" : "no_conflict",
    actor, { vendorPosition: s3Key, notes: `rows=${snapshot.rows.length}` },
  );
  return { snapshot, auditRow };
}

export { redactAwsCredential };
