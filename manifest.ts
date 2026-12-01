/**
 * k9o-s3-bridge — S3 data bridge for K9O Extensions.
 *
 * Declares two analytics data-bridge surfaces, one with S3 as a source and one with
 * S3 as a sink, bound to a connection at install time. The extension is
 * manifest-only and ships no function. The
 * bridge-state migration helpers are in src/migrations.ts and the vendored
 * shared modules are in src/shared.
 */

import type { Manifest } from "@k9o/extension-manifest";
import { MANIFEST_VERSION_V2_LAUNCH } from "@k9o/extension-manifest";

export const manifest: Manifest = {
  manifest_version: MANIFEST_VERSION_V2_LAUNCH,
  slug: "s3-bridge",
  name: "S3 Bridge",
  version: "1.0.9",
  publisher: {
    name: "Kilimanjaro",
    url: "https://kilimanjaro.dev"
  },
  description:
    "Declares two analytics data-bridge surfaces for S3, bound to an S3 connection at install time: one with S3 as a source and one with S3 as a sink.",
  permissions: [
    // No documents, collections, attributes or webhooks grants. This release ships no function, so nothing calls them; a webhook subscription needs a declared verification scheme and a handler first.
    // The databridge grants name the two surfaces; there is no extension code and no state table (a surface-only release ships the canonical empty bundle), and egress hosts come from the operator binding.
    { domain: "databridge", action: "write_analytics", qualifier: "*" },
    { domain: "databridge", action: "read_analytics", qualifier: "*" },
  ],
  surfaces: {
    // No extension code: a platform driver runs this bridge. Direction is the surface; the kind is the vendor field.
    console: null,
    runtime_api: null,
    background_logic: null,
    analytics_write: { target: "install-bound", source_vendor: "s3" },
    analytics_read: { target: "install-bound", sink_vendor: "s3" },
  },
  attribution: {
    built_by: "kilimanjaro",
    function_category: "data-bridge",
  },
  listing: {
    tagline: "Connect K9O to Amazon S3",
    long_description:
      "**S3 Bridge for K9O.** Declares two analytics data-bridge surfaces, one with S3 as a source and one with S3 as a sink, both bound to a connection at install time. It requests the databridge analytics read and write grants and no document, collection or table access. It has no Console, runtime API or background logic of its own.",
    categories_secondary: ["data-bridge", "analytics", "s3"],
    keywords: ["s3", "data-bridge", "analytics", "source", "sink", "object-store"],
  } as Manifest["listing"] & {
    readonly appIconUrl?: string;
    readonly bannerUrl?: string;
    readonly previewUrls?: readonly string[];
  },
};
