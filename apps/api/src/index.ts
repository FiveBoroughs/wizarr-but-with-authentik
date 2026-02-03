import Fastify, { FastifyReply, FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import session from '@fastify/session';
import cors from '@fastify/cors';
import { Pool } from 'pg';
import { createClient } from 'redis';
import { nanoid } from 'nanoid';
import { Issuer, generators, TokenSet, type Client } from 'openid-client';
import { Jellyfin } from '@jellyfin/sdk';
import { getLibraryApi, getUserApi } from '@jellyfin/sdk/lib/utils/api';

type SessionUser = {
  sub: string;
  username?: string;
  email?: string;
  groups?: string[];
  isAdmin: boolean;
};

type CanonicalIdentityKey = 'email' | 'username';

declare module '@fastify/session' {
  interface Session {
    user?: SessionUser;
    auth?: {
      state: string;
      nonce: string;
      returnTo: string;
    };
  }
}

const requireEnv = (key: string): string => {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing env var: ${key}`);
  }
  return value;
};

const parseCanonicalIdentityKey = (value?: string): CanonicalIdentityKey => {
  if (!value) return 'email';
  const normalized = value.trim().toLowerCase();
  if (normalized === 'email' || normalized === 'username') {
    return normalized;
  }
  throw new Error(`Invalid PORTAL_CANONICAL_IDENTITY_KEY: ${value}`);
};

const config = {
  port: Number(process.env.PORT ?? 3001),
  databaseUrl: requireEnv('DATABASE_URL'),
  sessionSecret: requireEnv('SESSION_SECRET'),
  webOrigin: process.env.WEB_ORIGIN ?? '*',
  portalBaseUrl: process.env.PORTAL_BASE_URL ?? 'http://localhost:3000',
  sessionTtlSeconds: Number(process.env.PORTAL_SESSION_TTL_SECONDS ?? 60 * 60 * 24 * 7),
  portalRedisUrl: requireEnv('PORTAL_REDIS_URL'),
  authentikBaseUrl: requireEnv('AUTHENTIK_BASE_URL'),
  authentikIssuer: requireEnv('AUTHENTIK_ISSUER'),
  authentikClientId: requireEnv('AUTHENTIK_CLIENT_ID'),
  authentikClientSecret: requireEnv('AUTHENTIK_CLIENT_SECRET'),
  authentikCallbackUrl: requireEnv('AUTHENTIK_CALLBACK_URL'),
  authentikApiToken: requireEnv('AUTHENTIK_API_TOKEN'),
  authentikFlowUuid: requireEnv('AUTHENTIK_FLOW_UUID'),
  authentikFlowSlug: requireEnv('AUTHENTIK_FLOW_SLUG'),
  authentikGroupsClaim: process.env.AUTHENTIK_GROUPS_CLAIM ?? 'groups',
  authentikAdminGroup: process.env.AUTHENTIK_ADMIN_GROUP ?? 'portal-admins',
  canonicalIdentityKey: parseCanonicalIdentityKey(process.env.PORTAL_CANONICAL_IDENTITY_KEY),
  jellyfinBaseUrl: process.env.JELLYFIN_BASE_URL,
  jellyfinApiKey: process.env.JELLYFIN_API_KEY
};

const fastify = Fastify({ logger: true });

const pool = new Pool({ connectionString: config.databaseUrl });

const redis = createClient({ url: config.portalRedisUrl });
redis.on('error', (err) => fastify.log.error({ err }, 'redis client error'));
await redis.connect();

const jfClient = config.jellyfinBaseUrl && config.jellyfinApiKey
  ? new Jellyfin({
      clientInfo: { name: 'InvitePortal', version: '0.1.0' },
      deviceInfo: { name: 'InvitePortal', id: 'invite-portal' }
    })
  : null;

const getJellyfinApi = () => {
  if (!jfClient || !config.jellyfinBaseUrl || !config.jellyfinApiKey) {
    return null;
  }
  return jfClient.createApi(config.jellyfinBaseUrl, config.jellyfinApiKey);
};

let oidcClientPromise: Promise<Client> | null = null;

const getOidcClient = async () => {
  if (!oidcClientPromise) {
    oidcClientPromise = (async () => {
      try {
        const issuer = await Issuer.discover(config.authentikIssuer);
        return new issuer.Client({
          client_id: config.authentikClientId,
          client_secret: config.authentikClientSecret,
          redirect_uris: [config.authentikCallbackUrl],
          response_types: ['code']
        });
      } catch (err) {
        const wellKnown = config.authentikIssuer.endsWith('/.well-known/openid-configuration')
          ? config.authentikIssuer
          : `${config.authentikIssuer}.well-known/openid-configuration`;
        try {
          const issuer = await Issuer.discover(wellKnown);
          return new issuer.Client({
            client_id: config.authentikClientId,
            client_secret: config.authentikClientSecret,
            redirect_uris: [config.authentikCallbackUrl],
            response_types: ['code']
          });
        } catch (err2) {
          oidcClientPromise = null;
          throw err2;
        }
      }
    })();
  }
  return oidcClientPromise;
};

await fastify.register(cors, {
  origin: config.webOrigin === '*' ? true : config.webOrigin.split(',').map((o) => o.trim()),
  credentials: true
});

await fastify.register(cookie);
await fastify.register(session, {
  secret: config.sessionSecret,
  cookie: {
    secure: false,
    httpOnly: true,
    sameSite: 'lax',
    maxAge: config.sessionTtlSeconds * 1000
  },
  store: {
    get: async (sid: string, callback: (err?: Error | null, session?: unknown) => void) => {
      try {
        const raw = await redis.get(`sess:${sid}`);
        if (!raw) {
          callback();
          return;
        }
        callback(null, JSON.parse(raw));
      } catch (err) {
        callback(err as Error);
      }
    },
    set: async (
      sid: string,
      session: unknown,
      callback: (err?: Error | null) => void
    ) => {
      try {
        await redis.set(`sess:${sid}`, JSON.stringify(session), {
          EX: config.sessionTtlSeconds
        });
        callback();
      } catch (err) {
        callback(err as Error);
      }
    },
    destroy: async (sid: string, callback: (err?: Error | null) => void) => {
      try {
        await redis.del(`sess:${sid}`);
        callback();
      } catch (err) {
        callback(err as Error);
      }
    }
  },
  saveUninitialized: false
});

const requireUser = async (req: FastifyRequest, reply: FastifyReply) => {
  if (!req.session.user) {
    reply.code(401).send({ error: 'not_authenticated' });
    return false;
  }
  return true;
};

const requireAdmin = async (req: FastifyRequest, reply: FastifyReply) => {
  if (!req.session.user?.isAdmin) {
    reply.code(403).send({ error: 'not_authorized' });
    return false;
  }
  return true;
};

fastify.get('/api/health', async () => ({ ok: true }));

fastify.get('/api/me', async (req) => {
  return { user: req.session.user ?? null };
});

fastify.get('/api/config', async () => {
  return {
    portalBaseUrl: config.portalBaseUrl,
    jellyfinBaseUrl: config.jellyfinBaseUrl ?? null,
    canonicalIdentityKey: config.canonicalIdentityKey
  };
});

fastify.get('/auth/login', async (req, reply) => {
  const client = await getOidcClient();
  const state = generators.state();
  const nonce = generators.nonce();
  const returnTo = (req.query as { returnTo?: string }).returnTo ?? '/';

  req.session.auth = { state, nonce, returnTo };
  const authUrl = client.authorizationUrl({
    scope: 'openid profile email',
    state,
    nonce
  });
  reply.redirect(authUrl);
});

fastify.get('/auth/callback', async (req, reply) => {
  const client = await getOidcClient();
  const params = client.callbackParams(req.raw);
  const sessionAuth = req.session.auth;
  if (!sessionAuth) {
    reply.code(400).send({ error: 'missing_state' });
    return;
  }

  let tokenSet: TokenSet;
  try {
    tokenSet = await client.callback(config.authentikCallbackUrl, params, {
      state: sessionAuth.state,
      nonce: sessionAuth.nonce
    });
  } catch (err) {
    req.log.error({ err }, 'oidc callback failed');
    reply.code(400).send({ error: 'oidc_callback_failed' });
    return;
  }

  const claims = tokenSet.claims();
  const groups = Array.isArray(claims[config.authentikGroupsClaim])
    ? (claims[config.authentikGroupsClaim] as string[])
    : [];

  const adminGroup = config.authentikAdminGroup?.trim();
  const isAdmin = adminGroup ? groups.includes(adminGroup) : true;

  req.session.user = {
    sub: String(claims.sub ?? ''),
    username: claims.preferred_username as string | undefined,
    email: claims.email as string | undefined,
    groups,
    isAdmin
  };
  req.session.auth = undefined;

  reply.redirect(sessionAuth.returnTo || '/');
});

fastify.post('/auth/logout', async (req, reply) => {
  req.session.user = undefined;
  reply.send({ ok: true });
});

fastify.get('/api/invites/:code', async (req, reply) => {
  const code = (req.params as { code: string }).code;
  const invite = await pool.query(
    `SELECT i.*, f.name as flow_name, f.background_image as flow_background_image
     FROM invites i
     LEFT JOIN flows f ON i.flow_id = f.id
     WHERE i.code = $1`,
    [code]
  );
  if (invite.rows.length === 0) {
    reply.code(404).send({ error: 'not_found' });
    return;
  }
  const row = invite.rows[0];
  if (row.expires_at && new Date(row.expires_at) < new Date()) {
    reply.code(410).send({ error: 'expired' });
    return;
  }
  const libraryIds = Array.isArray(row.library_ids) ? row.library_ids : JSON.parse(row.library_ids ?? '[]');

  // Fetch flow steps if flow is assigned
  let steps: { id: number; title: string; content: string }[] = [];
  if (row.flow_id) {
    const stepsResult = await pool.query(
      'SELECT id, title, content FROM flow_steps WHERE flow_id = $1 ORDER BY order_index ASC',
      [row.flow_id]
    );
    steps = stepsResult.rows;
  }

  reply.send({
    code: row.code,
    name: row.name,
    description: row.description,
    maxUses: row.max_uses,
    issuedCount: row.issued_count,
    claimedCount: row.claimed_count,
    expiresAt: row.expires_at,
    allLibraries: row.all_libraries,
    libraryIds,
    flowId: row.flow_id,
    flowName: row.flow_name,
    backgroundImageUrl: row.flow_background_image ?? '',
    steps
  });
});

fastify.post('/api/invites/:code/create-authentik-invite', async (req, reply) => {
  const code = (req.params as { code: string }).code;
  const inviteRes = await pool.query('SELECT * FROM invites WHERE code = $1', [code]);
  if (inviteRes.rows.length === 0) {
    reply.code(404).send({ error: 'not_found' });
    return;
  }
  const invite = inviteRes.rows[0];
  if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
    reply.code(410).send({ error: 'expired' });
    return;
  }
  if (invite.max_uses && invite.issued_count >= invite.max_uses) {
    reply.code(409).send({ error: 'invite_exhausted' });
    return;
  }

  const response = await fetch(`${config.authentikBaseUrl}/api/v3/stages/invitation/invitations/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.authentikApiToken}`
    },
    body: JSON.stringify({
      name: `invite_${code}_${nanoid(6)}`,
      expires: invite.expires_at,
      single_use: true,
      flow: config.authentikFlowUuid
    })
  });

  if (!response.ok) {
    const text = await response.text();
    req.log.error({ status: response.status, text }, 'authentik invite create failed');
    reply.code(502).send({ error: 'authentik_invite_failed' });
    return;
  }

  const created = (await response.json()) as { pk?: string };
  const itoken = created.pk;
  if (!itoken) {
    reply.code(502).send({ error: 'authentik_invite_missing_token' });
    return;
  }

  await pool.query('UPDATE invites SET issued_count = issued_count + 1 WHERE id = $1', [invite.id]);

  const enrollUrl = `${config.authentikBaseUrl}/if/flow/${config.authentikFlowSlug}/?itoken=${itoken}`;
  reply.send({ enrollUrl });
});

fastify.post('/api/invites/:code/claim', async (req, reply) => {
  if (!(await requireUser(req, reply))) return;

  const code = (req.params as { code: string }).code;
  const inviteRes = await pool.query('SELECT * FROM invites WHERE code = $1', [code]);
  if (inviteRes.rows.length === 0) {
    reply.code(404).send({ error: 'not_found' });
    return;
  }
  const invite = inviteRes.rows[0];
  if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
    reply.code(410).send({ error: 'expired' });
    return;
  }
  if (invite.max_uses && invite.claimed_count >= invite.max_uses) {
    reply.code(409).send({ error: 'invite_exhausted' });
    return;
  }

  const user = req.session.user as SessionUser;
  const canonicalIdentity = config.canonicalIdentityKey === 'email' ? user.email : user.username;
  const canonicalValue = canonicalIdentity?.trim();

  if (user.email && user.username && user.email.toLowerCase() !== user.username.toLowerCase()) {
    req.log.info({
      sub: user.sub,
      email: user.email,
      username: user.username,
      canonicalIdentityKey: config.canonicalIdentityKey
    }, 'multiple identities present; using canonical identity');
  }

  if (!canonicalValue) {
    req.log.warn({
      sub: user.sub,
      email: user.email,
      username: user.username,
      canonicalIdentityKey: config.canonicalIdentityKey
    }, 'missing canonical identity for invite claim');
    reply.code(400).send({ error: 'missing_canonical_identity', identityKey: config.canonicalIdentityKey });
    return;
  }

  const existingClaim = await pool.query(
    'SELECT id FROM invite_claims WHERE invite_id = $1 AND authentik_sub = $2',
    [invite.id, user.sub]
  );

  if (existingClaim.rows.length > 0) {
    reply.code(200).send({ ok: true, alreadyClaimed: true });
    return;
  }

  const api = getJellyfinApi();
  if (!api) {
    reply.code(501).send({ error: 'jellyfin_not_configured' });
    return;
  }

  const userApi = getUserApi(api);
  const usersResponse = await userApi.getUsers();
  const canonicalLower = canonicalValue.toLowerCase();
  const existing = usersResponse.data.find(
    (u) => u.Name?.toLowerCase() === canonicalLower
  );

  let userId = existing?.Id;
  if (!userId) {
    const name = canonicalValue || `user_${nanoid(6)}`;
    const createdUser = await userApi.createUserByName({ name });
    userId = createdUser.data.Id;
  }

  if (!userId) {
    reply.code(502).send({ error: 'jellyfin_user_failed' });
    return;
  }

  const policyResponse = await userApi.getUserById({ userId });
  const currentPolicy = policyResponse.data.Policy ?? {};

  const inviteLibraryIds = Array.isArray(invite.library_ids)
    ? invite.library_ids
    : JSON.parse(invite.library_ids ?? '[]');

  const updatedPolicy = {
    ...currentPolicy,
    EnableAllFolders: invite.all_libraries,
    EnabledFolders: invite.all_libraries ? [] : inviteLibraryIds
  };

  await userApi.updateUserPolicy({ userId, userPolicy: updatedPolicy });

  await pool.query(
    'INSERT INTO invite_claims (invite_id, authentik_sub, username, email) VALUES ($1, $2, $3, $4)',
    [invite.id, user.sub, user.username, user.email]
  );
  await pool.query('UPDATE invites SET claimed_count = claimed_count + 1 WHERE id = $1', [invite.id]);

  reply.send({ ok: true });
});

// Flows CRUD
fastify.get('/api/admin/flows', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const flows = await pool.query('SELECT * FROM flows ORDER BY created_at ASC');
  reply.send(flows.rows);
});

fastify.post('/api/admin/flows', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const body = req.body as { name: string; backgroundImage?: string };
  const result = await pool.query(
    'INSERT INTO flows (name, background_image) VALUES ($1, $2) RETURNING *',
    [body.name, body.backgroundImage ?? '']
  );
  reply.send(result.rows[0]);
});

fastify.put('/api/admin/flows/:id', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const id = (req.params as { id: string }).id;
  const body = req.body as { name?: string; backgroundImage?: string };

  const updates: string[] = [];
  const values: unknown[] = [];
  let paramIndex = 1;

  if (body.name !== undefined) {
    updates.push(`name = $${paramIndex++}`);
    values.push(body.name);
  }
  if (body.backgroundImage !== undefined) {
    updates.push(`background_image = $${paramIndex++}`);
    values.push(body.backgroundImage);
  }

  if (updates.length === 0) {
    reply.code(400).send({ error: 'no_updates' });
    return;
  }

  values.push(id);
  const result = await pool.query(
    `UPDATE flows SET ${updates.join(', ')} WHERE id = $${paramIndex} RETURNING *`,
    values
  );

  if (result.rows.length === 0) {
    reply.code(404).send({ error: 'not_found' });
    return;
  }

  reply.send(result.rows[0]);
});

fastify.delete('/api/admin/flows/:id', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const id = (req.params as { id: string }).id;
  const flow = await pool.query('SELECT is_default FROM flows WHERE id = $1', [id]);
  if (flow.rows.length > 0 && flow.rows[0].is_default) {
    reply.code(403).send({ error: 'cannot_delete_default_flow' });
    return;
  }
  await pool.query('DELETE FROM flows WHERE id = $1', [id]);
  reply.send({ ok: true });
});

// Flow Steps CRUD
fastify.get('/api/admin/flows/:flowId/steps', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const flowId = (req.params as { flowId: string }).flowId;
  const steps = await pool.query(
    'SELECT * FROM flow_steps WHERE flow_id = $1 ORDER BY order_index ASC',
    [flowId]
  );
  reply.send(steps.rows);
});

fastify.post('/api/admin/flows/:flowId/steps', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const flowId = (req.params as { flowId: string }).flowId;
  const body = req.body as { title: string; content?: string; orderIndex?: number };

  // Get the next order index if not provided
  let orderIndex = body.orderIndex;
  if (orderIndex === undefined) {
    const maxOrder = await pool.query(
      'SELECT COALESCE(MAX(order_index), -1) + 1 as next_index FROM flow_steps WHERE flow_id = $1',
      [flowId]
    );
    orderIndex = maxOrder.rows[0].next_index;
  }

  const result = await pool.query(
    'INSERT INTO flow_steps (flow_id, title, content, order_index) VALUES ($1, $2, $3, $4) RETURNING *',
    [flowId, body.title, body.content ?? '', orderIndex]
  );
  reply.send(result.rows[0]);
});

fastify.put('/api/admin/flows/:flowId/steps/:id', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const { flowId, id } = req.params as { flowId: string; id: string };
  const body = req.body as { title?: string; content?: string; orderIndex?: number };

  const updates: string[] = [];
  const values: unknown[] = [];
  let paramIndex = 1;

  if (body.title !== undefined) {
    updates.push(`title = $${paramIndex++}`);
    values.push(body.title);
  }
  if (body.content !== undefined) {
    updates.push(`content = $${paramIndex++}`);
    values.push(body.content);
  }
  if (body.orderIndex !== undefined) {
    updates.push(`order_index = $${paramIndex++}`);
    values.push(body.orderIndex);
  }

  if (updates.length === 0) {
    reply.code(400).send({ error: 'no_updates' });
    return;
  }

  values.push(id, flowId);
  const result = await pool.query(
    `UPDATE flow_steps SET ${updates.join(', ')} WHERE id = $${paramIndex} AND flow_id = $${paramIndex + 1} RETURNING *`,
    values
  );

  if (result.rows.length === 0) {
    reply.code(404).send({ error: 'not_found' });
    return;
  }

  reply.send(result.rows[0]);
});

fastify.delete('/api/admin/flows/:flowId/steps/:id', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const { flowId, id } = req.params as { flowId: string; id: string };
  await pool.query('DELETE FROM flow_steps WHERE id = $1 AND flow_id = $2', [id, flowId]);
  reply.send({ ok: true });
});

fastify.put('/api/admin/flows/:flowId/steps/reorder', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const flowId = (req.params as { flowId: string }).flowId;
  const body = req.body as { stepIds: number[] };

  if (!Array.isArray(body.stepIds)) {
    reply.code(400).send({ error: 'invalid_step_ids' });
    return;
  }

  // Update each step's order_index based on its position in the array
  // Use a transaction to ensure atomicity
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Temporarily set all order_index to negative values to avoid unique constraint violations
    for (let i = 0; i < body.stepIds.length; i++) {
      await client.query(
        'UPDATE flow_steps SET order_index = $1 WHERE id = $2 AND flow_id = $3',
        [-(i + 1), body.stepIds[i], flowId]
      );
    }

    // Now set the actual order_index values
    for (let i = 0; i < body.stepIds.length; i++) {
      await client.query(
        'UPDATE flow_steps SET order_index = $1 WHERE id = $2 AND flow_id = $3',
        [i, body.stepIds[i], flowId]
      );
    }

    await client.query('COMMIT');

    const steps = await pool.query(
      'SELECT * FROM flow_steps WHERE flow_id = $1 ORDER BY order_index ASC',
      [flowId]
    );
    reply.send(steps.rows);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

fastify.get('/api/admin/invites', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const invites = await pool.query(
    `SELECT i.*, f.name as flow_name
     FROM invites i
     LEFT JOIN flows f ON i.flow_id = f.id
     ORDER BY i.created_at DESC`
  );
  reply.send(invites.rows);
});

fastify.post('/api/admin/invites', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const body = req.body as {
    code?: string | null;
    name: string;
    description?: string;
    flowId: number;
    maxUses?: number | null;
    expiresAt?: string | null;
    allLibraries?: boolean;
    libraryIds?: string[];
  };

  if (!body.flowId) {
    reply.code(400).send({ error: 'flow_required', message: 'A flow is required' });
    return;
  }

  const code = body.code?.trim().toUpperCase() || nanoid(8).toUpperCase();

  // Check for duplicate code
  const existing = await pool.query('SELECT id FROM invites WHERE code = $1', [code]);
  if (existing.rows.length > 0) {
    reply.code(409).send({ error: 'code_exists', message: 'An invite with this code already exists' });
    return;
  }

  const result = await pool.query(
    `INSERT INTO invites (code, name, description, flow_id, max_uses, expires_at, all_libraries, library_ids, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [
      code,
      body.name,
      body.description ?? null,
      body.flowId ?? null,
      body.maxUses ?? null,
      body.expiresAt ?? null,
      body.allLibraries ?? false,
      JSON.stringify(body.libraryIds ?? []),
      req.session.user?.username ?? null
    ]
  );
  reply.send(result.rows[0]);
});

fastify.put('/api/admin/invites/:code', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const code = (req.params as { code: string }).code;
  const body = req.body as {
    code?: string;
    name?: string;
    description?: string | null;
    flowId?: number | null;
    maxUses?: number | null;
    expiresAt?: string | null;
    allLibraries?: boolean;
    libraryIds?: string[];
  };

  const updates: string[] = [];
  const values: unknown[] = [];
  let paramIndex = 1;

  if (body.code !== undefined && body.code !== code) {
    const newCode = body.code.trim().toUpperCase();
    // Check for duplicate code
    const existing = await pool.query('SELECT id FROM invites WHERE code = $1', [newCode]);
    if (existing.rows.length > 0) {
      reply.code(409).send({ error: 'code_exists', message: 'An invite with this code already exists' });
      return;
    }
    updates.push(`code = $${paramIndex++}`);
    values.push(newCode);
  }
  if (body.name !== undefined) {
    updates.push(`name = $${paramIndex++}`);
    values.push(body.name);
  }
  if (body.description !== undefined) {
    updates.push(`description = $${paramIndex++}`);
    values.push(body.description);
  }
  if (body.flowId !== undefined) {
    updates.push(`flow_id = $${paramIndex++}`);
    values.push(body.flowId);
  }
  if (body.maxUses !== undefined) {
    updates.push(`max_uses = $${paramIndex++}`);
    values.push(body.maxUses);
  }
  if (body.expiresAt !== undefined) {
    updates.push(`expires_at = $${paramIndex++}`);
    values.push(body.expiresAt);
  }
  if (body.allLibraries !== undefined) {
    updates.push(`all_libraries = $${paramIndex++}`);
    values.push(body.allLibraries);
  }
  if (body.libraryIds !== undefined) {
    updates.push(`library_ids = $${paramIndex++}`);
    values.push(JSON.stringify(body.libraryIds));
  }

  if (updates.length === 0) {
    reply.code(400).send({ error: 'no_updates' });
    return;
  }

  values.push(code);
  const result = await pool.query(
    `UPDATE invites SET ${updates.join(', ')} WHERE code = $${paramIndex} RETURNING *`,
    values
  );

  if (result.rows.length === 0) {
    reply.code(404).send({ error: 'not_found' });
    return;
  }

  reply.send(result.rows[0]);
});

fastify.delete('/api/admin/invites/:code', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const code = (req.params as { code: string }).code;
  await pool.query('DELETE FROM invites WHERE code = $1', [code]);
  reply.send({ ok: true });
});

fastify.get('/api/admin/libraries', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const api = getJellyfinApi();
  if (!api) {
    fastify.log.warn('jellyfin not configured; returning empty library list');
    reply.send([]);
    return;
  }
  try {
    const libraryApi = getLibraryApi(api);
    const folders = await libraryApi.getMediaFolders();
    const items = folders.data.Items ?? [];
    const seen = new Set<string>();
    const mapped = [];
    for (const item of items) {
      if (!item.Id || seen.has(item.Id)) {
        continue;
      }
      seen.add(item.Id);
      mapped.push({
        id: item.Id,
        name: item.Name,
        type: item.CollectionType
      });
    }
    reply.send(mapped);
  } catch (err) {
    fastify.log.warn({ err }, 'jellyfin library fetch failed; returning empty list');
    reply.send([]);
  }
});

fastify.get('/api/admin/settings', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const settings = await pool.query('SELECT key, value FROM settings');
  reply.send(settings.rows);
});

fastify.put('/api/admin/settings', async (req, reply) => {
  if (!(await requireAdmin(req, reply))) return;
  const body = req.body as { key: string; value: string };
  await pool.query(
    'INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
    [body.key, body.value]
  );
  reply.send({ ok: true });
});

await fastify.listen({ port: config.port, host: '0.0.0.0' });
