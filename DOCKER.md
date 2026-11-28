# Running skylight-mcp in Docker (fork addition)

This fork (`andrewgrant/skylight-mcp`) adds an HTTP mode and Docker packaging to
upstream [chrischall/skylight-mcp](https://github.com/chrischall/skylight-mcp),
so it can run on doghouse like the other home services. Everything else is
upstream code. Setup notes and decisions live in `andrewgrant/home-infra`
(`docs/plans/skylight-access.md`, BL-21).

## What the fork adds

- `src/http.ts`: when `MCP_HTTP_PORT` is set, `src/index.ts` serves streamable
  HTTP instead of stdio. `/mcp` needs `Authorization: Bearer $MCP_HTTP_TOKEN`
  (32+ characters; the server won't start without it). `/health` is open and
  doesn't call Skylight. Tested in `tests/http.test.ts`.
- `Dockerfile` (node:22-alpine, tini, runs as `node`, health check on `/health`),
  `.dockerignore`, `docker-compose.yml` and `scripts/deploy.sh`, following
  `litter-robot-dashboard`.

## Run

1. Create `.env` next to `docker-compose.yml` (never commit it):

   ```sh
   SKYLIGHT_EMAIL=...          # 1Password "Skylight Calendar", vault Bitzer
   SKYLIGHT_PASSWORD=...
   MCP_HTTP_TOKEN=...          # openssl rand -hex 32; store it in 1Password too
   ```

2. `scripts/deploy.sh` builds the image, starts container `skylight-mcp` on host
   port 3105 and waits for it to report healthy.

The Skylight token cache is kept in the named volume `skylight-mcp-data`
(`/app/data`), so restarts don't log in again (Skylight's login endpoint is
rate-limited). If Skylight emails a 6-digit login code, call the
`skylight_submit_login_code` tool.

With Mini Deploy, point it at this repo's `Dockerfile`, map 127.0.0.1:3105 to 3000,
mount the named volume `skylight-mcp-data` at `/app/data`, set the three
environment variables in its runtime settings, and use `/health` as the health
URL.

## Keeping up with upstream

Changes are kept small so upstream merges stay easy: one block at the end of
`src/index.ts`, plus new files. To update:

```sh
git remote add upstream https://github.com/chrischall/skylight-mcp.git  # once
git fetch upstream && git merge upstream/main
npm ci --ignore-scripts && npm run build && npx vitest run
```
