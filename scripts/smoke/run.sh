#!/usr/bin/env bash
# Live smoke test of the packed node inside a throwaway n8n (Docker or Podman), bound to 127.0.0.1.
#
#   WATCHFOR_API_KEY=wf_live_...                 key of a test organization (write scope for writes)
#   WATCHFOR_BASE_URL=https://watchfor.io/api/v1 (optional) another API address, e.g. staging
#   SMOKE_WRITES=1                               (optional) also run create/update/delete with cleanup
#   SMOKE_MOCK=1                                 run every operation against the bundled mock API instead
#   N8N_IMAGE=docker.io/n8nio/n8n:2.50.7         (optional) n8n version to test
#
# It packs the node, installs the tarball into ~/.n8n/nodes the way a manual community-node install
# does, imports a credential and the smoke workflows, runs them with `n8n execute` and prints one
# line per step. The container is removed at the end; the volume is kept for inspection.
set -euo pipefail
cd "$(dirname "$0")/../.."

ENGINE="${CONTAINER_ENGINE:-$(command -v podman || command -v docker)}"
IMAGE="${N8N_IMAGE:-docker.io/n8nio/n8n:2.50.7}"
NAME="n8n-watchfor-smoke"
PORT="${SMOKE_PORT:-5679}"
BASE_URL="${WATCHFOR_BASE_URL:-https://watchfor.io/api/v1}"

if [[ -z "${SMOKE_MOCK:-}" && -z "${WATCHFOR_API_KEY:-}" ]]; then
	echo "Set WATCHFOR_API_KEY (or SMOKE_MOCK=1)" >&2
	exit 1
fi

npm run build >/dev/null
rm -f n8n-nodes-watchfor-*.tgz
npm pack --silent >/dev/null
TARBALL="$(ls n8n-nodes-watchfor-*.tgz)"

"$ENGINE" rm -f "$NAME" >/dev/null 2>&1 || true
"$ENGINE" run -d --name "$NAME" -p "127.0.0.1:${PORT}:5678" -v "${NAME}-data:/home/node/.n8n" \
	-e N8N_SECURE_COOKIE=false -e N8N_DIAGNOSTICS_ENABLED=false "$IMAGE" >/dev/null
trap '"$ENGINE" rm -f "$NAME" >/dev/null 2>&1 || true' EXIT

"$ENGINE" cp "$TARBALL" "$NAME:/tmp/node.tgz"
"$ENGINE" exec "$NAME" sh -c 'mkdir -p ~/.n8n/nodes && cd ~/.n8n/nodes && npm install /tmp/node.tgz --omit=peer --ignore-scripts --no-audit --no-fund >/dev/null'
"$ENGINE" restart "$NAME" >/dev/null
for _ in $(seq 1 60); do
	curl -sf "http://127.0.0.1:${PORT}/healthz" >/dev/null && break
	sleep 1
done

if [[ -n "${SMOKE_MOCK:-}" ]]; then
	"$ENGINE" exec "$NAME" mkdir -p /tmp/mock/fixtures
	"$ENGINE" cp test/mock-server/server.mjs "$NAME:/tmp/mock/server.mjs"
	"$ENGINE" cp test/fixtures/openapi.json "$NAME:/tmp/mock/openapi.json"
	for f in test/mock-server/fixtures/*.json; do "$ENGINE" cp "$f" "$NAME:/tmp/mock/fixtures/"; done
	"$ENGINE" exec -d "$NAME" node /tmp/mock/server.mjs /tmp/mock/openapi.json 4010
	BASE_URL="http://127.0.0.1:4010/api/v1"
	WATCHFOR_API_KEY="wf_live_mock_key"
fi

node scripts/smoke/workflows.mjs "$BASE_URL" "${SMOKE_WRITES:-}${SMOKE_MOCK:+1}" > /tmp/watchfor-smoke.json
WATCHFOR_API_KEY="$WATCHFOR_API_KEY" WATCHFOR_BASE_URL="$BASE_URL" node -e '
	const fs = require("fs");
	fs.writeFileSync("/tmp/watchfor-smoke-cred.json", JSON.stringify([{ id: "watchforSmoke", name: "WatchFor smoke", type: "watchForApi", data: { apiKey: process.env.WATCHFOR_API_KEY, baseUrl: process.env.WATCHFOR_BASE_URL } }]));
'
"$ENGINE" cp /tmp/watchfor-smoke-cred.json "$NAME:/tmp/cred.json"
rm -f /tmp/watchfor-smoke-cred.json
"$ENGINE" cp /tmp/watchfor-smoke.json "$NAME:/tmp/workflows.json"
"$ENGINE" exec "$NAME" sh -c 'n8n import:credentials --input=/tmp/cred.json >/dev/null && rm /tmp/cred.json && n8n import:workflow --input=/tmp/workflows.json >/dev/null'

status=0
for id in watchforSmokeRead watchforSmokeWrite; do
	if ! grep -q "\"$id\"" /tmp/watchfor-smoke.json; then continue; fi
	"$ENGINE" exec -e N8N_RUNNERS_BROKER_PORT=5690 -e N8N_PORT=5699 "$NAME" n8n execute --id="$id" --rawOutput > "/tmp/$id.out" 2>/dev/null || true
	node scripts/smoke/report.mjs "/tmp/$id.out" || status=1
done
exit $status
