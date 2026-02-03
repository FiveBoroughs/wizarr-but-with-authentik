CREATE TABLE IF NOT EXISTS flows (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  background_image TEXT NOT NULL DEFAULT '',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Only one flow can be the default
CREATE UNIQUE INDEX IF NOT EXISTS flows_single_default ON flows (is_default) WHERE is_default = TRUE;

-- Flow steps: ordered steps belonging to flows
CREATE TABLE IF NOT EXISTS flow_steps (
  id SERIAL PRIMARY KEY,
  flow_id INTEGER NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (flow_id, order_index)
);

-- Insert a default flow (unique index ensures only one default)
INSERT INTO flows (name, is_default)
VALUES ('Default', TRUE)
ON CONFLICT DO NOTHING;

-- Insert default flow steps
INSERT INTO flow_steps (flow_id, title, content, order_index)
SELECT f.id, 'Welcome to Jellyfin', 'Jellyfin is your personal media server.

It lets you stream movies, shows, and music from this server on almost any device.', 0
FROM flows f WHERE f.name = 'Default'
ON CONFLICT DO NOTHING;

INSERT INTO flow_steps (flow_id, title, content, order_index)
SELECT f.id, 'Get the Apps', '## Download Jellyfin Apps

- **Web**: Open the server URL in your browser
- **Desktop / Mobile / TV apps**: [jellyfin.org/downloads](https://jellyfin.org/downloads/)

[Open Jellyfin](@server_url)', 1
FROM flows f WHERE f.name = 'Default'
ON CONFLICT DO NOTHING;

INSERT INTO flow_steps (flow_id, title, content, order_index)
SELECT f.id, 'Need Help?', 'Ask the admin for recommended apps or setup tips.

Your invite code: `@invite_code`', 2
FROM flows f WHERE f.name = 'Default'
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS invites (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  flow_id INTEGER NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  max_uses INTEGER,
  issued_count INTEGER NOT NULL DEFAULT 0,
  claimed_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  all_libraries BOOLEAN NOT NULL DEFAULT FALSE,
  library_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invite_claims (
  id SERIAL PRIMARY KEY,
  invite_id INTEGER NOT NULL REFERENCES invites(id) ON DELETE CASCADE,
  authentik_sub TEXT NOT NULL,
  username TEXT,
  email TEXT,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (invite_id, authentik_sub)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
