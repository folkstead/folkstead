# Nx cache server

A small server for Nx's self-hosted remote cache API
([self-hosted caching](https://nx.dev/docs/kb/self-hosted-caching)). CI's
checks job and browser journey shards share task results through it. See
[Slice 13](../../docs/plans/ci-and-monorepo-structure.md#remote-cache) for the
design, the accepted risk, and the resources it runs on.

- `GET /v1/cache/{hash}` returns the entry, or 404.
- `PUT /v1/cache/{hash}` stores a new entry and returns 200. An existing hash
  returns 409 and is never replaced. An upload that is empty, incomplete, or
  over 32 MiB (Cloud Run's request limit) is rejected and nothing is stored.
- A hash must be 1–128 letters or digits; anything else returns 400.
- Each entry is one object in the `folkstead-nx-cache` bucket, created with
  `ifGenerationMatch=0`. The service account can create and read objects but
  not delete them, so it cannot overwrite one. Objects are deleted after 7
  days.
- Authentication is Cloud Run's invoker check: only `folkstead-nx-cache-ci`
  may call the service, with a Google ID token whose audience is the service
  URL. The server does not check tokens itself.

It has no dependencies beyond Node. Node runs the TypeScript files directly.

## CI

`.github/workflows/ci.yml` signs in with `google-github-actions/auth` through
the `folkstead-ci-cache` workload identity pool, then passes the ID token to
Nx in `NX_SELF_HOSTED_REMOTE_CACHE_SERVER` and
`NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN`. It reads three repository
variables: `FOLKSTEAD_NX_CACHE_URL`, `FOLKSTEAD_NX_CACHE_WIF_PROVIDER`, and
`FOLKSTEAD_NX_CACHE_SERVICE_ACCOUNT`. Fork pull requests and runs without
the variables use no remote cache. Nx treats a failing cache as a miss, so
CI never fails because of it. The production release builds with
`--skip-nx-cache` and gets neither the variables nor `id-token: write`.

To run CI without the cache, delete `FOLKSTEAD_NX_CACHE_URL`.

## Deploy a new version

An operator step, after the change is merged. It needs `gcloud` signed in as
an operator and [crane](https://github.com/google/go-containerregistry) on
`PATH`. The image is assembled from the pinned distroless Node 24 base and
this folder, without Docker or Cloud Build, and pushed to the `folkstead-ci`
Artifact Registry repository:

```bash
PROJECT=<FOLKSTEAD_GCP_PROJECT> bash tools/nx-cache-server/publish.sh
```

Then check that an unauthenticated request is refused:

```bash
curl -s -o /dev/null -w '%{http_code}\n' "$FOLKSTEAD_NX_CACHE_URL/v1/cache/1"   # 403
```

To read the request log, with one JSON line per request (method, hash,
status, bytes, duration):

```bash
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="folkstead-nx-cache"' \
  --project=<FOLKSTEAD_GCP_PROJECT> --limit=50 --format='value(jsonPayload)'
```
