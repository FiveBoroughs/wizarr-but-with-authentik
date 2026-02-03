# Setup Notes (Portal + Authentik)

## Authentik OIDC Provider (Portal)
1) Create OAuth2/OpenID Provider (Confidential)
2) Redirect URI: `http://localhost:3001/auth/callback`
3) Create Application and attach provider

## Property Mapping for Groups (OIDC)
Path: **Customization → Property Mappings → Create → Scope Mapping**

- Name: `groups-claim`
- Scope name: `profile`
- Expression:

```
return [group.name for group in user.ak_groups.all()]
```

If the provider UI does not show Property Mappings, attach via API:

```bash
curl -s -X PATCH \
  -H "Authorization: Bearer $AUTHENTIK_API_TOKEN" \
  -H "Content-Type: application/json" \
  http://localhost:9000/api/v3/providers/oauth2/${PROVIDER_ID}/ \
  -d '{"property_mappings":[ "${MAPPING_ID}" ]}'
```

## Admin Group
1) Create group `portal-admins`
2) Add your user to `portal-admins`

## Portal env
Set in `.env`:
- `AUTHENTIK_CLIENT_ID`
- `AUTHENTIK_CLIENT_SECRET`
- `AUTHENTIK_ISSUER=http://authentik-server:9000/application/o/portal/`
- `AUTHENTIK_FLOW_UUID`
- `AUTHENTIK_FLOW_SLUG=portal-invite-enrollment`
- `AUTHENTIK_ADMIN_GROUP=portal-admins`
- `PORTAL_CANONICAL_IDENTITY_KEY=email` (use `username` if that is your canonical identifier)
- `JELLYFIN_BASE_URL=http://jellyfin:8096` (compose dev) or your external Jellyfin URL
- `JELLYFIN_API_KEY=<jellyfin api key>`

Restart portal API:

```bash
podman compose up -d --build portal-api
```

If you change the web frontend (logout fixes, etc), rebuild it too:

```bash
podman compose up -d --build portal-web
```

## Jellyfin dev media (optional)
The dev compose profile includes a Jellyfin container and a media mount at `/media`.

1) Create a local media folder and download a sample video:

```bash
mkdir -p docker/jellyfin-media/movies/'Test Jellyfin 1080p AVC 3M'
curl -L --fail -o \"docker/jellyfin-media/movies/Test Jellyfin 1080p AVC 3M/Test Jellyfin 1080p AVC 3M.mp4\" \\
  \"https://repo.jellyfin.org/test-videos/SDR/AVC/Test%20Jellyfin%201080p%20AVC%203M.mp4\"
```

2) Start Jellyfin in dev:

```bash
podman compose --profile dev up -d jellyfin
```

3) In the Jellyfin wizard, create a Movies library with path:

```
/media/movies
```
