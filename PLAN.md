# Project Interview + Plan (Wizarr-with-authentik)

## Research (done)
- [x] Authentik invitation flows + invitation stage basics
- [x] Jellyfin SSO-Auth plugin OIDC integration notes
- [x] Wizarr overview and feature set

## Interview (please answer)
- [x] Domains/FQDNs: IP:port for now; configurable via env/config pages.
- [x] Reverse proxy: already have Nginx Proxy Manager; do not include in stack.
- [ ] Authentik tenant branding: Any logo/colors/wording for the enrollment flow?
- [x] Invite model: configurable (single-use or multi-use, with expiry).
- [x] Library access: per-invite direct library selection.
- [x] Admin UX: minimal UI (create invite + select libraries).
- [x] User UX: include a "What is Jellyfin?" explainer page editable by admin.
- [ ] SSO claims: Do you want roles/groups emitted in OIDC tokens for Jellyfin authorization?
- [x] Storage: PostgreSQL for the invite portal.
- [x] Authentik API: use API if feasible.
- [x] Jellyfin user creation: undecided; research feasibility.
- [x] Security: portal behind Authentik admin login.

## Plan (proposed)
- [ ] Define exact user journey + invite lifecycle
- [ ] Compose stack (authentik, postgres, redis, jellyfin, invite-portal, optional proxy)
- [ ] Authentik enrollment flow blueprint + branding
- [ ] Invite portal API (invites, library selection, provisioning)
- [ ] Vite/TanStack UI (admin + invite accept pages)
- [ ] Jellyfin SSO-Auth plugin config + role/group mapping
- [ ] Docs: setup steps, environment variables, and troubleshooting
