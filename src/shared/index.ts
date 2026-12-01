export { type Position } from "./cdc-consumer.ts";

export { validateBridgeIdentifier } from "./bridge-credential.ts";

export { type WriteOutcome, type AuditLedgerRow, buildAuditLedgerRow } from "./audit-emit.ts";

export {
  type FileFormat,
  type ParsedRow,
  type ParseOptions,
  type ParseResult,
  parseByFormat,
} from "./file-format-parsers.ts";

export {
  type BackupHeader,
  type BackupSnapshot,
  encodeBackupSnapshot,
  decodeBackupSnapshot,
} from "./backup-format.ts";

export {
  type MigrationTableSpec,
  type DdlEmitter,
  BRIDGE_CONNECTIONS_SPEC,
  BRIDGE_SYNC_STATE_SPEC,
  BRIDGE_SCHEMA_MAPPINGS_SPEC,
  BRIDGE_CONFLICT_RESOLUTION_POLICIES_SPEC,
  BRIDGE_AUDIT_LEDGER_SPEC,
  ALL_BRIDGE_TABLES,
  PostgresDdlEmitter,
  emitAllBridgeTablesUp,
  emitAllBridgeTablesDown,
} from "./migration-ddl.ts";
