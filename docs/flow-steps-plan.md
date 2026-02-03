# Flow Steps Enhancement Plan

## Overview

Enhance our flow system to support multiple ordered steps per flow, similar to Wizarr's wizard_steps. Each flow becomes a collection of steps that users navigate through during the invite redemption process.

## Current State

```
flows
├── id
├── name
├── explainer_md (single markdown blob)
├── background_image
└── created_at

invites
├── ...
└── flow_id → flows.id
```

- Single markdown field per flow
- No step ordering
- No widgets or dynamic content
- No carousel/pagination

## Proposed State

### Database Schema

```sql
-- Flows remain as containers
CREATE TABLE flows (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  background_image TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- New: Steps belong to flows
CREATE TABLE flow_steps (
  id SERIAL PRIMARY KEY,
  flow_id INTEGER NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',  -- markdown with widget syntax
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (flow_id, order_index)
);
```

### Widget Syntax

Support embedded widgets in markdown content:

| Widget | Syntax | Renders |
|--------|--------|---------|
| Button | `{{ widget:button url="..." text="..." }}` | Styled link button |
| Server URL | `{{ widget:server_url }}` | Jellyfin server link |
| Server URL Button | `{{ widget:server_button text="Open Jellyfin" }}` | Button to Jellyfin |
| Invite Code | `{{ widget:invite_code }}` | Current invite code |
| User Name | `{{ widget:username }}` | Logged-in username |

### API Changes

#### Flows

```
GET    /api/admin/flows              -- list flows (unchanged)
POST   /api/admin/flows              -- create flow (remove explainer_md)
PUT    /api/admin/flows/:id          -- update flow (remove explainer_md)
DELETE /api/admin/flows/:id          -- delete flow (cascade deletes steps)
```

#### Flow Steps (new)

```
GET    /api/admin/flows/:flowId/steps           -- list steps for flow
POST   /api/admin/flows/:flowId/steps           -- create step
PUT    /api/admin/flows/:flowId/steps/:id       -- update step
DELETE /api/admin/flows/:flowId/steps/:id       -- delete step
PUT    /api/admin/flows/:flowId/steps/reorder   -- reorder steps
```

#### Public Invite API

```
GET /api/invites/:code
```

Response changes:
```json
{
  "code": "ABC123",
  "name": "Friends & Family",
  "flowId": 1,
  "flowName": "Jellyfin Basics",
  "backgroundImageUrl": "...",
  "steps": [
    { "id": 1, "title": "What is Jellyfin?", "content": "..." },
    { "id": 2, "title": "Download Apps", "content": "..." },
    { "id": 3, "title": "Tips", "content": "..." }
  ]
}
```

## Frontend Changes

### Admin Dashboard - Flow Editor

1. Remove single markdown editor from flow form
2. Add step list with drag-to-reorder
3. Each step has:
   - Title input
   - Markdown editor for content
   - Delete button
4. "Add step" button at bottom
5. Reorder via drag-and-drop or up/down buttons

```
┌─────────────────────────────────────────┐
│ Flow: Jellyfin Basics                   │
├─────────────────────────────────────────┤
│ Background image: [________________]    │
├─────────────────────────────────────────┤
│ Steps:                                  │
│ ┌─────────────────────────────────────┐ │
│ │ ≡ 1. What is Jellyfin?        [Edit]│ │
│ └─────────────────────────────────────┘ │
│ ┌─────────────────────────────────────┐ │
│ │ ≡ 2. Download Apps            [Edit]│ │
│ └─────────────────────────────────────┘ │
│ ┌─────────────────────────────────────┐ │
│ │ ≡ 3. Tips & Tricks            [Edit]│ │
│ └─────────────────────────────────────┘ │
│                                         │
│ [+ Add Step]                            │
└─────────────────────────────────────────┘
```

### Invite Page - Step Carousel

1. Replace single markdown section with step carousel
2. Show step title and content
3. Navigation: Previous / Next buttons or dots
4. Process widgets before rendering markdown

```
┌─────────────────────────────────────────┐
│ You are invited                         │
│ Friends & Family                        │
│ [Create Account] [Sign In]              │
└─────────────────────────────────────────┘

┌─────────────────────────────────────────┐
│ What is Jellyfin?              (1 of 3) │
├─────────────────────────────────────────┤
│                                         │
│ Great news — you now have access to     │
│ our media library through Jellyfin!     │
│                                         │
│ Jellyfin is a free, open-source media   │
│ server that lets people share their     │
│ film and TV libraries...                │
│                                         │
│         [Previous]  • ○ ○  [Next]       │
└─────────────────────────────────────────┘
```

### Widget Processor

Create a function to process widget syntax in markdown:

```typescript
function processWidgets(
  content: string,
  context: { serverUrl?: string; inviteCode?: string; username?: string }
): string {
  return content
    .replace(/\{\{\s*widget:server_url\s*\}\}/g, context.serverUrl ?? '')
    .replace(/\{\{\s*widget:invite_code\s*\}\}/g, context.inviteCode ?? '')
    .replace(/\{\{\s*widget:username\s*\}\}/g, context.username ?? '')
    .replace(
      /\{\{\s*widget:button\s+url="([^"]+)"\s+text="([^"]+)"\s*\}\}/g,
      '<a href="$1" class="button" target="_blank" rel="noreferrer">$2</a>'
    )
    .replace(
      /\{\{\s*widget:server_button\s+text="([^"]+)"\s*\}\}/g,
      `<a href="${context.serverUrl}" class="button" target="_blank" rel="noreferrer">$1</a>`
    );
}
```

## Migration

1. Create `flow_steps` table
2. Migrate existing `flows.explainer_md` to single step per flow:
   ```sql
   INSERT INTO flow_steps (flow_id, title, content, order_index)
   SELECT id, name, explainer_md, 0 FROM flows WHERE explainer_md != '';
   ```
3. Drop `explainer_md` column from flows
4. Update API endpoints
5. Update frontend components

## Implementation Order

1. **Database**: Add `flow_steps` table, keep `explainer_md` temporarily
2. **API**: Add flow steps CRUD endpoints
3. **Admin UI**: Add step management to flow editor
4. **Migration**: Move existing explainer_md to steps
5. **Invite Page**: Add step carousel with navigation
6. **Widgets**: Implement widget processor
7. **Cleanup**: Remove `explainer_md` column

## Future Enhancements

- [ ] Step templates (pre-made steps to add)
- [ ] Conditional steps (show based on user state)
- [ ] Media preview widget (recently added)
- [ ] i18n support for step content
- [ ] Step analytics (which steps users view)
