#!/usr/bin/env bash
# Builds the Nx cache server image from this checkout without Docker or Cloud
# Build, pushes it to Artifact Registry, and deploys it to Cloud Run.
# Operator step; see README.md. Needs gcloud signed in as an operator and
# crane (https://github.com/google/go-containerregistry) on PATH.
set -euo pipefail

project=${PROJECT:?Set PROJECT to the Google Cloud project ID}
region=us-west1
service=folkstead-nx-cache
repository="$region-docker.pkg.dev/$project/folkstead-ci/nx-cache-server"
# Distroless Node 24, linux/amd64, non-root. Update deliberately.
base=gcr.io/distroless/nodejs24-debian13@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe

here=$(cd "$(dirname "$0")" && pwd)
[[ -z "$(git -C "$here" status --porcelain -- .)" ]] || { echo "Commit tools/nx-cache-server first." >&2; exit 1; }
revision=$(git -C "$here" rev-parse --short=12 HEAD)

stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
mkdir -p "$stage/app"
cp "$here/cache-server.ts" "$here/gcs-store.ts" "$here/main.ts" "$stage/app/"
printf '{ "type": "module" }\n' > "$stage/app/package.json"
tar -cf "$stage/layer.tar" --owner=0 --group=0 --numeric-owner --mode='a+rX,go-w' -C "$stage" app

gcloud auth print-access-token | crane auth login "$region-docker.pkg.dev" -u oauth2accesstoken --password-stdin
# The intermediate manifest is left untagged; the repository's cleanup policy removes it.
crane append --platform linux/amd64 --base "$base" --new_layer "$stage/layer.tar" --new_tag "$repository:$revision"
# MSYS_NO_PATHCONV stops Git Bash on Windows rewriting /app into a Windows path.
image=$(MSYS_NO_PATHCONV=1 crane mutate "$repository:$revision" --workdir /app --cmd /app/main.ts --tag "$repository:$revision")
digest=$(crane digest "$repository:$revision")
echo "Pushed $image ($digest)"

gcloud run deploy "$service" --project="$project" --region="$region" \
  --image="$repository@$digest" \
  --service-account="folkstead-nx-cache-server@$project.iam.gserviceaccount.com" \
  --no-allow-unauthenticated --min-instances=0 --max-instances=2 \
  --set-env-vars=NX_CACHE_BUCKET=folkstead-nx-cache
