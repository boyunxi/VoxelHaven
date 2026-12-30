import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { Router } from 'express';
import { AccountRecord, ensureRsaKeys, getStore, saveStore, verifyPassword } from './store.js';

export const yggdrasilRouter = Router();

function buildProfileResponse(acc: AccountRecord, unsigned: boolean, baseUrl: string) {
  const texturesPayload: {
    timestamp: number;
    profileId: string;
    profileName: string;
    textures: Record<string, { url: string; metadata?: Record<string, string> }>;
  } = {
    timestamp: Date.now(),
    profileId: acc.uuidNoDash,
    profileName: acc.username,
    textures: {},
  };

  if (acc.skinHash) {
    texturesPayload.textures.SKIN = {
      url: `${baseUrl}/textures/${acc.skinHash}.png`,
      ...(acc.skinModel === 'slim' ? { metadata: { model: 'slim' } } : {}),
    };
  }
  if (acc.capeHash) {
    texturesPayload.textures.CAPE = {
      url: `${baseUrl}/textures/${acc.capeHash}.png`,
    };
  }

  const value = Buffer.from(JSON.stringify(texturesPayload), 'utf8').toString('base64');
  const prop: { name: string; value: string; signature?: string } = { name: 'textures', value };
  if (!unsigned) {
    const { privateKey } = ensureRsaKeys();
    const signer = crypto.createSign('SHA1');
    signer.update(value, 'utf8');
    prop.signature = signer.sign(privateKey, 'base64');
  }

  return {
    id: acc.uuidNoDash,
    name: acc.username,
    properties: [prop],
  };
}

function getBaseUrl(req: Request): string {
  const proto = req.protocol || 'http';
  const host = req.get('host') || '127.0.0.1:3800';
  return `${proto}://${host}`;
}

// Root metadata for Authlib-Injector
yggdrasilRouter.get('/', (_req: Request, res: Response) => {
  const store = getStore();
  const { publicKey } = ensureRsaKeys();
  res.json({
    meta: {
      serverName: store.serverName,
      implementationName: 'VoxelHaven-Yggdrasil',
      implementationVersion: '1.0.0',
      links: {
        homepage: 'http://127.0.0.1:3800',
        register: 'http://127.0.0.1:3800',
      },
      'feature.non_email_login': true,
    },
    skinDomains: store.skinDomains,
    signaturePublickey: publicKey,
  });
});

export function findAccountByLogin(store: ReturnType<typeof getStore>, identifier: string): AccountRecord | undefined {
  const needle = identifier.trim().toLowerCase();
  if (!needle) return undefined;
  return store.accounts.find(
    (a) =>
      a.username.toLowerCase() === needle ||
      (a.displayName && a.displayName.toLowerCase() === needle),
  );
}

export function serializeVoxelHavenAccount(acc: AccountRecord) {
  return {
    username: acc.username,
    displayName: acc.displayName || acc.username,
    title: acc.title,
    titleColor: acc.titleColor || 'b',
    equippedTitleId: acc.equippedTitleId || null,
    starCoins: acc.starCoins,
    ownedCosmetics: acc.ownedCosmetics || [],
    equippedCapeId: acc.equippedCapeId || null,
    equippedTrailId: acc.equippedTrailId || null,
    version: acc.version || 1,
    skinUrl: acc.skinHash ? `/textures/${acc.skinHash}.png` : null,
    skinModel: acc.skinModel || 'default',
    capeUrl: acc.capeHash ? `/textures/${acc.capeHash}.png` : null,
  };
}

// Authenticate
yggdrasilRouter.post('/authserver/authenticate', (req: Request, res: Response) => {
  const { username, password, clientToken, requestUser } = req.body ?? {};
  if (!username || !password) {
    res.status(403).json({
      error: 'ForbiddenOperationException',
      errorMessage: 'Invalid credentials. Username and password are required.',
    });
    return;
  }
  const store = getStore();
  const acc = findAccountByLogin(store, String(username));
  if (!acc || !verifyPassword(String(password), acc.passwordHash, acc.passwordSalt)) {
    res.status(403).json({
      error: 'ForbiddenOperationException',
      errorMessage: 'Invalid credentials. Invalid username or password.',
    });
    return;
  }
  const finalClientToken = clientToken ? String(clientToken) : crypto.randomUUID().replaceAll('-', '');
  const accessToken = crypto.randomBytes(32).toString('hex');
  store.tokens.push({
    accessToken,
    clientToken: finalClientToken,
    accountId: acc.id,
    uuidNoDash: acc.uuidNoDash,
    createdAt: Date.now(),
    valid: true,
  });
  saveStore(store);

  const profile = { id: acc.uuidNoDash, name: acc.username };
  res.json({
    accessToken,
    clientToken: finalClientToken,
    availableProfiles: [profile],
    selectedProfile: profile,
    voxelhaven: serializeVoxelHavenAccount(acc),
    ...(requestUser ? { user: { id: acc.uuidNoDash, properties: [] } } : {}),
  });
});

// Refresh
yggdrasilRouter.post('/authserver/refresh', (req: Request, res: Response) => {
  const { accessToken, clientToken } = req.body ?? {};
  const store = getStore();
  const token = store.tokens.find(
    (t) => t.accessToken === accessToken && (!clientToken || t.clientToken === clientToken)
  );
  if (!token) {
    res.status(403).json({
      error: 'ForbiddenOperationException',
      errorMessage: 'Invalid token.',
    });
    return;
  }
  const acc = store.accounts.find((a) => a.id === token.accountId);
  if (!acc) {
    res.status(403).json({ error: 'ForbiddenOperationException', errorMessage: 'Account not found.' });
    return;
  }
  token.valid = false;
  const newToken = crypto.randomBytes(32).toString('hex');
  store.tokens.push({
    accessToken: newToken,
    clientToken: token.clientToken,
    accountId: acc.id,
    uuidNoDash: acc.uuidNoDash,
    createdAt: Date.now(),
    valid: true,
  });
  saveStore(store);
  const profile = { id: acc.uuidNoDash, name: acc.username };
  res.json({
    accessToken: newToken,
    clientToken: token.clientToken,
    selectedProfile: profile,
  });
});

// Validate
yggdrasilRouter.post('/authserver/validate', (req: Request, res: Response) => {
  const { accessToken, clientToken } = req.body ?? {};
  const store = getStore();
  const ok = store.tokens.some(
    (t) => t.valid && t.accessToken === accessToken && (!clientToken || t.clientToken === clientToken)
  );
  if (ok) {
    res.status(204).send();
  } else {
    res.status(403).json({ error: 'ForbiddenOperationException', errorMessage: 'Invalid token.' });
  }
});

// Invalidate
yggdrasilRouter.post('/authserver/invalidate', (req: Request, res: Response) => {
  const { accessToken } = req.body ?? {};
  const store = getStore();
  for (const t of store.tokens) {
    if (t.accessToken === accessToken) t.valid = false;
  }
  saveStore(store);
  res.status(204).send();
});

// Signout
yggdrasilRouter.post('/authserver/signout', (req: Request, res: Response) => {
  const { username, password } = req.body ?? {};
  const store = getStore();
  const acc = store.accounts.find((a) => a.username.toLowerCase() === String(username).toLowerCase());
  if (!acc || !verifyPassword(String(password), acc.passwordHash, acc.passwordSalt)) {
    res.status(403).json({ error: 'ForbiddenOperationException', errorMessage: 'Invalid credentials.' });
    return;
  }
  for (const t of store.tokens) {
    if (t.accountId === acc.id) t.valid = false;
  }
  saveStore(store);
  res.status(204).send();
});

// Session join cache (in-memory)
const pendingJoins = new Map<string, { uuidNoDash: string; serverId: string; ts: number }>();

yggdrasilRouter.post('/sessionserver/session/minecraft/join', (req: Request, res: Response) => {
  const { accessToken, selectedProfile, serverId } = req.body ?? {};
  const store = getStore();
  const token = store.tokens.find(
    (t) => t.valid && t.accessToken === accessToken && t.uuidNoDash === selectedProfile
  );
  if (!token) {
    res.status(403).json({ error: 'ForbiddenOperationException', errorMessage: 'Invalid token.' });
    return;
  }
  const acc = store.accounts.find((a) => a.id === token.accountId);
  if (acc) {
    pendingJoins.set(acc.username.toLowerCase(), {
      uuidNoDash: acc.uuidNoDash,
      serverId: String(serverId),
      ts: Date.now(),
    });
  }
  res.status(204).send();
});

yggdrasilRouter.get('/sessionserver/session/minecraft/hasJoined', (req: Request, res: Response) => {
  const username = String(req.query.username || '').toLowerCase();
  const serverId = String(req.query.serverId || '');
  const entry = pendingJoins.get(username);
  if (!entry || entry.serverId !== serverId || Date.now() - entry.ts > 60_000) {
    res.status(204).send();
    return;
  }
  pendingJoins.delete(username);
  const store = getStore();
  const acc = store.accounts.find((a) => a.uuidNoDash === entry.uuidNoDash);
  if (!acc) {
    res.status(204).send();
    return;
  }
  res.json(buildProfileResponse(acc, false, getBaseUrl(req)));
});

yggdrasilRouter.get('/sessionserver/session/minecraft/profile/:uuid', (req: Request, res: Response) => {
  const rawUuid = String(req.params.uuid).replaceAll('-', '').toLowerCase();
  const unsigned = req.query.unsigned !== 'false';
  const store = getStore();
  const acc = store.accounts.find((a) => a.uuidNoDash.toLowerCase() === rawUuid);
  if (!acc) {
    res.status(204).send();
    return;
  }
  res.json(buildProfileResponse(acc, unsigned, getBaseUrl(req)));
});

yggdrasilRouter.post('/api/profiles/minecraft', (req: Request, res: Response) => {
  const names = Array.isArray(req.body) ? req.body.map((n) => String(n).toLowerCase()) : [];
  const store = getStore();
  const found = store.accounts
    .filter(
      (a) =>
        names.includes(a.username.toLowerCase()) ||
        (a.displayName && names.includes(a.displayName.toLowerCase())),
    )
    .map((a) => ({ id: a.uuidNoDash, name: a.username }));
  res.json(found);
});
