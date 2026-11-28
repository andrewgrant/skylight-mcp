#!/usr/bin/env bash
# Fork addition: build the Docker image and (re)start the service via docker compose.
set -euo pipefail

cd "$(dirname "$0")/.."

if ! command -v docker >/dev/null 2>&1; then
  echo "error: docker is not installed" >&2
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "error: 'docker compose' plugin is not available" >&2
  exit 1
fi
if [[ ! -f .env ]]; then
  echo "error: .env is required (SKYLIGHT_EMAIL, SKYLIGHT_PASSWORD, MCP_HTTP_TOKEN); see DOCKER.md" >&2
  exit 1
fi

echo "==> building image"
docker compose build

echo
echo "==> starting service"
docker compose up -d

echo
echo "==> waiting for healthcheck"
TIMEOUT=60
status="starting"
while (( TIMEOUT > 0 )); do
  status=$(docker inspect --format '{{.State.Health.Status}}' skylight-mcp 2>/dev/null || echo "starting")
  if [[ "$status" == "healthy" ]]; then
    echo "==> healthy"
    break
  fi
  sleep 2
  TIMEOUT=$((TIMEOUT - 2))
done

if [[ "$status" != "healthy" ]]; then
  echo "warning: container did not report healthy within 60s (status=$status)" >&2
  echo "recent logs:" >&2
  docker compose logs --tail=30 skylight-mcp >&2 || true
fi

echo
echo "MCP endpoint: http://$(hostname):3104/mcp  (Authorization: Bearer \$MCP_HTTP_TOKEN)"
echo "health:       http://$(hostname):3104/health"
echo
echo "logs:         docker compose logs -f skylight-mcp"
echo "stop:         docker compose down"
