# S3 Bridge

The S3 Bridge (slug `s3-bridge`) connects K9O datasets to Amazon S3 and to S3-compatible stores: it declares one analytics surface with S3 as a source and one with S3 as a sink, both bound to a connection when the extension is installed. The platform runs both surfaces itself. The extension ships a declaration, not a function: it has no Console page, no runtime API, no background logic and no tables, and it requests the `databridge` analytics read and write grants and nothing else.

This page is for evaluators and integrators. The [usage guide](usage-guide.md) walks through the tasks and the [API reference](api-reference.md) lists everything the extension exposes.

## Contents

1. [Quick start](#1-quick-start)
2. [What it does and does not do](#2-what-it-does-and-does-not-do)
3. [Requirements](#3-requirements)
4. [Install and configure](#4-install-and-configure)
5. [Troubleshooting](#5-troubleshooting)
6. [What it stores and where it sends data](#6-what-it-stores-and-where-it-sends-data)
7. [Limits](#7-limits)
8. [Placeholders](#8-placeholders)
9. [Where to go next](#9-where-to-go-next)

## 1. Quick start

1. Install S3 Bridge from the catalogue ([section 4](#4-install-and-configure)).
2. Bind it to your bucket: give the AWS region, the bucket name, the key prefix and the authentication mode, and for an S3-compatible store the endpoint URL ([section 4](#4-install-and-configure)).
3. If your deployment restricts outbound traffic, allow the platform to reach the S3 or S3-compatible endpoint the binding names ([section 3](#3-requirements)).

Once the bridge is bound, a dataset the binding feeds or reads is queried with SQL through the SDK (`@k9o/core`, `K9O_API_KEY` in the environment):

`snippets/illustrative/query-the-dataset.ts`

Illustrative: shows the shape of the call. Replace the placeholders for your project.

```ts
import { createClient, KError } from "@k9o/core";

const k9o = createClient({
  orgSlug: "<org-slug>",
  projectSlug: "<project-slug>",
  apiKey: process.env.K9O_API_KEY,
});

try {
  const { data, meta } = await k9o.query("SELECT * FROM dataset.<dataset-slug> LIMIT 10");
  console.log(data, meta.truncated);
} catch (e) {
  if (e instanceof KError) console.error(e.code, e.message);
  else throw e;
}
```

`query` returns `{ data, meta }`: `data` is the array of rows and `meta.truncated` is `true` when the row cap cut the result short. A failure throws `KError`, and the catch block prints its `code` and `message`.

The [usage guide](usage-guide.md) walks through the tasks. The `<org-slug>`, `<project-slug>` and `<dataset-slug>` placeholders are listed in [section 8](#8-placeholders).

## 2. What it does and does not do

**It does**

- Declare the surface `analytics_write` (target `install-bound`, source vendor `s3`), which brings S3 data into a dataset, and the surface `analytics_read` (target `install-bound`, sink vendor `s3`), which sends a dataset out to S3.
- Request two grants, `databridge` `write_analytics` and `databridge` `read_analytics`, each with qualifier `*`.

**It does not**

- Ship a function. The manifest sets `console`, `runtime_api` and `background_logic` to `null`.
- Request a grant on documents, collections, tables, attributes or webhooks. It requests no `egress` grant.
- Hold, show or log an S3 credential.
- Declare a schema, a migration or a pricing block.

## 3. Requirements

| Need | Detail |
|---|---|
| S3 bucket | An Amazon S3 bucket, or an S3-compatible store such as MinIO, with the account and permissions your authentication mode needs. |
| Binding | The AWS region, bucket, key prefix and authentication mode (`access_key`, `iam_role`, `workload_identity` or `sso`), set when the bridge is bound to a project. For an S3-compatible store, also the endpoint URL. |
| Network | Allow outbound traffic from the platform to the S3 or S3-compatible endpoint the binding names if your deployment restricts it. |
| Grants | `databridge` `write_analytics` and `read_analytics`, qualifier `*`. |

## 4. Install and configure

Install the bridge in the project from the catalogue, then bind it to your bucket. The manifest declares no install settings. The binding carries the values below.

| Setting | Type | Default | Allowed values | Effect |
|---|---|---|---|---|
| `awsRegion` | string | required | Matches `<area>-<sub>-<digit>`, such as `us-east-1` | The region of the bucket. |
| `bucket` | string | required | 3 to 63 characters; lowercase letters, digits, `.` and `-`; starts and ends with a letter or digit; no `..`; not shaped like an IP address; no `xn--` prefix | The bucket name. |
| `keyPrefix` | string | required | 1 to 1024 characters; lowercase letters, digits, `_`, `/`, `.` and `-` | Prefix of every object the bridge reads or writes. |
| `authMode` | string | required | `access_key`, `iam_role`, `workload_identity`, `sso` | Chooses how the bridge authenticates. |
| `endpoint` | string | none | A URL | The endpoint of an S3-compatible store. |

## 5. Troubleshooting

| You see | Cause | Fix |
|---|---|---|
| The bridge cannot find the bucket | The region is not written like `us-east-1`, or the bucket name breaks the S3 naming rules (3 to 63 characters, lowercase, no consecutive dots, not an IP address shape, no `xn--` prefix). | Use the region code and a valid bucket name. |
| The bridge reads or writes no objects | The key prefix has an upper-case letter or a character outside `_ / . -`. | Use the allowed characters. |
| The bridge cannot reach an S3-compatible store | The endpoint is not a full URL. | Give a full URL with its scheme. |
| The bridge cannot reach S3 | Outbound traffic to the endpoint is blocked. | Allow the endpoint in your network rules. |

## 6. What it stores and where it sends data

**Stores.** The extension creates no table and holds no data.

**Sends.** Data moves between the platform and the S3 or S3-compatible endpoint the binding names, and to no other host.

## 7. Limits

| Limit | Value |
|---|---|
| Bucket name | 3 to 63 characters |
| Key prefix | 1024 characters |
| Request body size, rate, timeout | none set by the extension; the platform applies its own |

## 8. Placeholders

| Placeholder | Stands for | Where to find it |
|---|---|---|
| `<org-slug>` | Your organization slug. | The Console, in the organization settings. |
| `<project-slug>` | The slug of the project the extension is installed in. | The Console, in the project settings. |
| `<dataset-slug>` | The dataset the binding reads from or writes to. | The operator who created the binding, or the Datasets page in the Console. |

## 9. Where to go next

- [usage-guide.md](usage-guide.md): bind the bridge, follow the data, change the connection, remove the bridge.
- [api-reference.md](api-reference.md): the surfaces and the grants.
