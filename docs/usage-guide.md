# S3 Bridge usage guide

For integrators and operators. Each task starts from a project and ends in a result you can check. The bridge has no route and no Console page: the platform runs the two data surfaces, and the install's binding configures them. The [README](README.md) has the settings, limits and placeholders. The [API reference](api-reference.md) has the surfaces and grants.

## Contents

1. [Bind the bridge to a bucket](#1-bind-the-bridge-to-a-bucket)
2. [Follow the data from end to end](#2-follow-the-data-from-end-to-end)
3. [Change the connection or rotate the credential](#3-change-the-connection-or-rotate-the-credential)
4. [Stop the bridge and remove its data](#4-stop-the-bridge-and-remove-its-data)

## 1. Bind the bridge to a bucket

**Goal:** Connect a project to a bucket.

**Before you start**

- An S3 bucket, or an S3-compatible store, and the account and permissions your authentication mode needs.
- The AWS region, the bucket name, a key prefix such as `k9o/imports/` and, for an S3-compatible store, the endpoint URL.
- A project admin, and permission to install an extension in the project.

**Steps**

1. Install S3 Bridge (`s3-bridge`) from the catalogue.
2. Bind it to your bucket with the region, bucket, key prefix and authentication mode (`access_key`, `iam_role`, `workload_identity` or `sso`). The extension has no other setting.
3. If your deployment restricts outbound traffic, allow the endpoint the binding names.

**Check**

- The binding shows the region, bucket, key prefix and authentication mode you gave.

**When it goes wrong**

- The bridge cannot find the bucket: write the region as `us-east-1`, and use a bucket name of lowercase letters, digits, `.` and `-` that starts and ends with a letter or digit.
- The bridge reads or writes no objects: the key prefix allows lowercase letters, digits, `_`, `/`, `.` and `-`.

**Next:** [Follow the data from end to end](#2-follow-the-data-from-end-to-end).

## 2. Follow the data from end to end

**Goal:** Know what arrives, where it is stored and what leaves.

| Direction | Surface | What arrives | Where it is stored | What leaves |
|---|---|---|---|---|
| S3 into a dataset | `analytics_write`, source vendor `s3` | Objects under the key prefix | As rows in the dataset that receives them | Nothing leaves S3 except the reads |
| A dataset out to S3 | `analytics_read`, sink vendor `s3` | Rows from the dataset | In S3, under the key prefix | Row data goes to the endpoint in the binding |

The extension holds nothing in between: it has no table.

**Check:** The manifest requests no `egress` grant. The host the bridge reaches is the one the binding names.

**Next:** [Change the connection or rotate the credential](#3-change-the-connection-or-rotate-the-credential).

## 3. Change the connection or rotate the credential

**Goal:** Point the bridge at another bucket, or use a new credential.

**Steps**

1. Change the region, bucket, key prefix or endpoint in the install's binding, or enter the new credential for the authentication mode you use.
2. Keep credential values in the platform's credential custody, never in a file or a log.

**Check:** The binding shows the new values.

**When it goes wrong:** See task 1.

**Next:** [Stop the bridge and remove its data](#4-stop-the-bridge-and-remove-its-data).

## 4. Stop the bridge and remove its data

**Goal:** Remove the bridge cleanly.

**Steps**

1. Remove the install from the project.

**Check:** The extension holds no data, so removing the install leaves nothing behind in it. Objects already written to S3 stay there; delete them in S3.
