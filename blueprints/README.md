# Authentik Blueprints

Run this script to download the official invitation enrollment flow blueprint:

```bash
./scripts/fetch-authentik-blueprints.sh
```

Then import the blueprint in Authentik:
- Admin UI → Blueprints → Import
- Select `blueprints/flows-invitation-enrollment.yaml`

After import, note the flow UUID + slug and set them in `.env`:
- `AUTHENTIK_FLOW_UUID`
- `AUTHENTIK_FLOW_SLUG`
