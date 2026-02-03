# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Wizarr-style invite portal that integrates Authentik (OIDC identity provider) with Jellyfin (media server). Admins create invite codes; users redeem them to get Authentik accounts and per-library Jellyfin access.

## Development Commands

```bash
# Start all services (Authentik, portal, databases, Redis)
podman compose up -d

# Rebuild and restart a specific service after code changes
podman compose up -d --build portal-api
podman compose up -d --build portal-web

# Start Jellyfin for local dev
podman compose --profile dev up -d jellyfin

# View logs
podman compose logs -f portal-api
podman compose logs -f portal-web

# Import Authentik enrollment blueprint
./scripts/fetch-authentik-blueprints.sh
```

There are no test suites, linters, or CI pipelines configured. The project uses Podman Compose (not Docker Compose) — all `docker compose` equivalents use `podman compose`.

## Architecture

### Monolith API + React SPA

Two apps in `apps/`, both run in Docker containers with hot-reload in dev via `Dockerfile.dev` and volume mounts in `docker-compose.override.yml`.

**API** (`apps/api/src/index.ts`) — single-file Fastify server (~850 lines):
- Raw SQL queries via `pg` Pool (no ORM)
- Redis-backed sessions via `@fastify/session`
- OIDC auth flow via `openid-client` against Authentik
- Jellyfin user provisioning via `@jellyfin/sdk`
- Admin gating via Authentik group membership (`AUTHENTIK_ADMIN_GROUP`)

**Web** (`apps/web/src/`) — React 18 SPA:
- TanStack Router (file-based routes defined in `router.tsx`)
- TanStack React Query for all data fetching
- MDXEditor for admin markdown editing, `@mdx-js/mdx` evaluate() for runtime rendering on invite pages
- Two routes: `/` (AdminDashboard) and `/invite/$code` (InvitePage)
- API helpers in `lib/api.ts`: `apiFetch`, `apiPost`, `apiPut`, `apiDelete`

### Database

Schema lives in `docker/portal-db-init.sql` (mounted as init script). No migration framework — the file uses `IF NOT EXISTS` / `ON CONFLICT DO NOTHING` for idempotency. Tables: `flows`, `flow_steps`, `invites`, `invite_claims`, `settings`.

### Key Concepts

- **Flows** are containers with a name and background image. Each flow has ordered **flow_steps** with markdown content supporting widget syntax (`{{ widget:server_url }}`, `{{ widget:invite_code }}`, etc.).
- **Invites** reference a flow and specify library access (specific IDs or all). They track `issued_count` (Authentik invitations created) and `claimed_count` (Jellyfin access granted).
- **Canonical identity key** (`PORTAL_CANONICAL_IDENTITY_KEY`): either `email` or `username`. Used to match Authentik/Plex users to Jellyfin accounts during claim.

### Service Dependencies

```
portal-web (React, port 3002 dev) → portal-api (Fastify, port 3001)
portal-api → portal-db (Postgres), portal-redis (Redis), Authentik API, Jellyfin API
Authentik → authentik-postgres, authentik-redis
```

### Environment

All config is via environment variables passed through `docker-compose.override.yml`. See `.env.example` for the full list. Key ones:
- `PORTAL_CANONICAL_IDENTITY_KEY` — `email` (default) or `username`
- `AUTHENTIK_FLOW_UUID` / `AUTHENTIK_FLOW_SLUG` — the enrollment flow for just-in-time invitation creation
- `AUTHENTIK_ADMIN_GROUP` — Authentik group name that grants admin access to the portal

### Blueprints

`blueprints/` contains Authentik YAML blueprints for the enrollment flow. Import them via the Authentik admin UI under **System → Blueprints**.
