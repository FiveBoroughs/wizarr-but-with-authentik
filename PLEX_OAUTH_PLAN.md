# Plex OAuth + Authentik Account Unification Plan

Goal: allow users to authenticate with either Authentik local login or Plex OAuth and end up with the same Authentik account (shared identity), so Jellyfin can rely on Authentik OIDC while Plex continues to use its own login.

## Assumptions
- Authentik remains the IdP for this portal and Jellyfin.
- Plex remains the IdP for Plex (no SSO into Plex).
- Identity matching uses email whenever possible.

## Plan (with progress)

### Phase 1 — Define identity strategy
- [ ] Decide the canonical identifier: email (preferred) or username
- [ ] Decide whether Plex logins may create new Authentik users or must link to existing users only
- [ ] Decide whether to normalize usernames from Plex into Authentik on first login
- [ ] Record required Plex profile fields for mapping (email, username, display name)

### Phase 2 — Authentik configuration design
- [ ] Identify Plex OAuth source type to use (native or generic OAuth source)
- [ ] Draft user matching/creation rules (match by email/username, link to existing users)
- [ ] Draft property mappings from Plex profile to Authentik user fields
- [ ] Decide if a custom enrollment/login flow is needed to capture missing email or force linking
- [ ] Define audit/log queries to verify Plex logins are linking as expected

### Phase 2a — Authentik UI steps (concrete)
- [ ] Admin UI: Directory → Sources → Create
- [ ] Choose source type: OAuth2/OpenID Connect (if Plex is not listed as native)
- [ ] Name: `Plex` (or similar); Slug: `plex`
- [ ] Client ID/Secret: paste Plex OAuth credentials
- [ ] Authorization / Token / Userinfo URLs: fill from Plex OAuth docs or existing integration
- [ ] Scopes: request email and profile identifiers (email preferred)
- [ ] User matching: set to match by email (or username if required)
- [ ] Linking: enable “link to existing user” and optionally disable “create users” if you want no-duplicates
- [ ] Property mappings: map Plex email → user.email; Plex username → user.username; display name → user.name
- [ ] Save source
- [ ] Admin UI: Flows and Stages → Flows → edit the login/enrollment flow
- [ ] Add “Plex” source to the login stage (or source stage) so it appears as a login option
- [ ] Optional: add a prompt stage to capture missing email and store it as a user attribute
- [ ] Save flow and test login from the portal

### Phase 3 — Portal/Jellyfin alignment
- [ ] Ensure portal/Jellyfin user creation uses the same canonical identifier (email/username)
- [ ] Add validation to prevent duplicates if identifier is missing
- [ ] Update invite claim logic to prefer email match when creating Jellyfin users
- [ ] Add admin UI note explaining identity matching requirement

### Phase 4 — Implementation work (repo changes)
- [ ] Add config setting for canonical identity key (email vs username)
- [ ] Update API claim flow to resolve user by canonical identifier
- [ ] Add guardrails/logging for mismatched Plex/Auth user identity
- [ ] Update explainer copy to instruct Plex users to use matching email/username
- [ ] Add optional “link Plex account” instructions in admin dashboard

### Phase 5 — Verification
- [ ] Test login via Authentik local account, then Plex OAuth — confirm same user
- [ ] Test Plex OAuth first, then local login — confirm same user
- [ ] Verify Jellyfin user creation/policy update uses correct identifier
- [ ] Check Authentik event logs for Plex login and linkage actions

## Notes / Open Questions
- Plex OAuth source availability in your Authentik version
- Whether Plex reliably returns email for all accounts
- Whether to enforce email verification before linking
