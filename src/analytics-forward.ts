/**
 * k9o-s3-bridge — analytics-forward path (bulk_load mode only).
 *
 * `runBulkLoadTick` (main.ts) already parses an S3 object into `ParsedRow[]`
 * for Stack-side document insertion; this forwards the SAME parsed rows into
 * a Pulse Analytics Dataset instead of/in addition to that, via
 * k9o.analytics.write() (the databridge/write_analytics grant). The bridge owns the external
 * protocol and the /write path owns governance — the analytics write path owns schema conformance against the target Dataset,
 * not this module.
 *
 * No CDC vehicle here (bulk_load is one-shot ingestion, not streaming change
 * capture — same posture as main.ts's own header comment), so there is no
 * op/table/commit metadata to attach the way the CDC-bridge variants of this
 * module do: rows are forwarded as parsed, unmodified. backup mode has no
 * analytics-forward path — a K9O-internal snapshot dump isn't source data to
 * bring INTO Pulse Analytics.
 */

import { createExtensionClient, type ExtensionClient } from "@k9o/extension-runtime";
import type { ParsedRow } from "./shared/index.ts";

export type AnalyticsForwardResult = {
  ingested: number;
  skipped: number;
  skippedDetails: ReadonlyArray<{ index: number; reason: string }>;
};

/**
 * forwardToAnalytics — send a batch of already-parsed bulk-load rows to the
 * named Pulse Analytics Dataset. `datasetSlug` must match a
 * `databridge`/`write_analytics` manifest grant for this bridge's install.
 * No-ops (returns zeros) on an empty batch rather than making a pointless call.
 */
export async function forwardToAnalytics(
  datasetSlug: string,
  rows: readonly ParsedRow[],
  onError: "skip" | "reject" = "skip",
  k9o: Pick<ExtensionClient, "analytics"> = createExtensionClient(),
): Promise<AnalyticsForwardResult> {
  if (rows.length === 0) return { ingested: 0, skipped: 0, skippedDetails: [] };
  const res = await k9o.analytics.write(datasetSlug, rows, { onError });
  return { ingested: res.ingested, skipped: res.skipped, skippedDetails: res.skippedDetails };
}
