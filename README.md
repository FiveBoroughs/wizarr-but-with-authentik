# Wizarr-style Invite Portal (Authentik + Jellyfin)

This repo scaffolds a minimal “Wizarr‑but‑with‑Authentik” stack:
- Authentik handles invite‑only enrollment and OIDC.
- The portal creates Authentik invitations via API and records per‑invite Jellyfin library access.
- Jellyfin SSO‑Auth plugin handles OIDC login and the portal applies per‑user library policies.

## Quick start (dev)

1) Copy envs:

```bash
cp .env.example .env
```

2) Fill values in `.env`.

3) Start services with Podman:

```bash
podman compose up -d
```

4) Visit Authentik at `http://localhost:9000`.

## Authentik setup (required)

1) Create an **Enrollment flow** for invitations. Add an **Invitation stage** near the top and set it to *not* continue without invitation. Add Identification, Password, and User Write stages after it.
2) Create an **Invitation flow slug** (used for `AUTHENTIK_FLOW_SLUG`).
3) Copy the Enrollment flow UUID into `AUTHENTIK_FLOW_UUID`.

4) Create a **service account** or API token for the portal with permissions to create invitations.
5) Create an **OIDC provider** and application for the portal:
   - Redirect URI: `http://localhost:3001/auth/callback`
   - Set `AUTHENTIK_ISSUER` to the provider’s issuer URL.
   - Add a property mapping to include group names in a `groups` claim if you want admin gating via groups.

6) Create an Authentik group named `portal-admins` (or update `AUTHENTIK_ADMIN_GROUP`) and add your admin user.

## Plex OAuth + identity matching

If you enable Plex OAuth in Authentik, set a canonical identity key for matching:

- `PORTAL_CANONICAL_IDENTITY_KEY=email` (default) or `username`

Make sure Plex returns the same value (email or username) as the Authentik account so the portal maps users correctly.

Optional: import the official invitation enrollment blueprint:

```bash
./scripts/fetch-authentik-blueprints.sh
```

Then import `blueprints/flows-invitation-enrollment.yaml` in Authentik.

## Jellyfin setup (dev)

1) Install the **SSO-Auth** plugin in Jellyfin.
2) Configure the plugin to use Authentik’s OIDC discovery URL and the client ID/secret.
3) Add a “Sign in with SSO” button under **Dashboard → General → Branding**.
4) Create a Jellyfin API key for the portal admin user and set `JELLYFIN_API_KEY`.

## Invite flow

- Admin creates an invite and selects Jellyfin libraries.
- The invite page generates a **single‑use Authentik invitation** just‑in‑time and links to the enrollment flow.
- After enrollment, the user signs into the portal and clicks **Claim invite**.
- The portal creates or updates the Jellyfin user and applies library access.

## Production notes

- You said you already run Nginx Proxy Manager. The stack assumes you will proxy Authentik (9000/9443), the portal (3000), and the portal API (3001).
- Jellyfin can be run externally; if so, remove the `jellyfin` service and set `JELLYFIN_BASE_URL` to your existing server.
- The portal uses Redis-backed sessions via `PORTAL_REDIS_URL`.

## What's next

- Wire an Authentik blueprint for the enrollment flow so it’s one‑click reproducible.
- Add “request apps” and client‑download links to the explainer page.
- Add audit/event webhooks for provisioning failures.
