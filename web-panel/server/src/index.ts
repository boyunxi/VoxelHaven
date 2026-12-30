import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { WebSocket, WebSocketServer } from 'ws';
import { inspectModJar } from './jarInspect.js';
import { ensureBuiltinCapeTextures, findCosmeticItem, getCosmeticsCatalog } from './cosmetics.js';
import {
  defaultPersonalization,
  deriveProtocolUsername,
  ensureDirs,
  ensureRsaKeys,
  EXTRAS_UPLOAD_DIR,
  findAccountByAuthToken,
  findAccountByUuidNoDash,
  findIdentityConflict,
  flushStoreSync,
  getStore,
  getStorePersistenceStatus,
  hashPasswordAsync,
  invalidateFileCaches,
  MODS_UPLOAD_DIR,
  saveStore,
  scanHybridMods,
  scanLoaderMods,
  TEXTURES_DIR,
  validateChineseDisplayName,
  verifyPasswordAsync,
  type AccountRecord,
  type ClientExtraFile,
  type LoaderType,
} from './store.js';
import {
  normalizeSkinModel,
  validateClientExtraUpload,
  validatePngTexture,
} from './textureValidation.js';
import { serializeVoxelHavenAccount, yggdrasilRouter } from './yggdrasil.js';

const PORT = Number(process.env.PORT || 3800);
ensureDirs();
ensureRsaKeys();
ensureBuiltinCapeTextures(TEXTURES_DIR);

const app = express();
const allowedOrigins = (
  process.env.PANEL_ALLOWED_ORIGIN ||
  'http://127.0.0.1:3800,http://localhost:3800,http://127.0.0.1:5173,http://localhost:5173'
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, cb) {
      if (!origin || allowedOrigins.includes(origin)) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
  }),
);
app.use(express.json({ limit: '5mb' }));

// Static textures for skins & capes (public CORS/CORP only for /textures)
app.use('/textures', (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
});
// Textures are content-addressed (sha256 filenames), so they can be cached aggressively.
app.use('/textures', express.static(TEXTURES_DIR, { maxAge: '30d', immutable: true }));

// Yggdrasil external auth & skin protocol
app.use('/api/yggdrasil', yggdrasilRouter);

// Upload storage for skins/capes
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
});

// Upload storage for NeoForge / Fabric mod JARs
const modUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

// Upload storage for client resourcepacks / preset configs
const extraUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 },
});

function singleSkinUpload(req: Request, res: Response, next: NextFunction): void {
  upload.single('file')(req, res, (err: unknown) => {
    if (err) {
      res.status(400).json({ error: '纹理文件上传失败（需为不超过 2 MB 的 PNG 文件）' });
      return;
    }
    next();
  });
}

function optionalSkinUpload(req: Request, res: Response, next: NextFunction): void {
  if (!req.is('multipart/form-data')) {
    next();
    return;
  }
  singleSkinUpload(req, res, next);
}

function singleExtraUpload(req: Request, res: Response, next: NextFunction): void {
  extraUpload.single('file')(req, res, (err: unknown) => {
    if (err) {
      res.status(400).json({ error: '文件上传失败（需为不超过 30 MB 的合法文件）' });
      return;
    }
    next();
  });
}

function isPathInsideDir(filePath: string, baseDir: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(filePath);
  return resolvedTarget === resolvedBase || resolvedTarget.startsWith(resolvedBase + path.sep);
}

function parseBoolField(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (lower === 'true' || lower === '1' || lower === 'yes' || lower === 'on') return true;
    if (lower === 'false' || lower === '0' || lower === 'no' || lower === 'off') return false;
  }
  return fallback;
}

function serializePublicExtra(extra: ClientExtraFile, baseUrl: string) {
  const { sourcePath: _sp, ...pub } = extra;
  return {
    ...pub,
    downloadUrl: `${baseUrl}/api/distribution/extras/files/${encodeURIComponent(extra.id)}`,
  };
}

function getAvailableClientExtras(store: ReturnType<typeof getStore>): ClientExtraFile[] {
  const list = Array.isArray(store.clientExtras) ? store.clientExtras : [];
  return list.filter(
    (item) => isPathInsideDir(item.sourcePath, EXTRAS_UPLOAD_DIR) && fs.existsSync(item.sourcePath),
  );
}

function isLoaderType(raw: unknown): raw is LoaderType {
  return raw === 'hybrid' || raw === 'fabric' || raw === 'neoforge';
}

function extractBearerToken(req: Pick<http.IncomingMessage, 'headers'>): string {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return '';
  const m = header.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

function findAdminAccountByToken(token: string) {
  const auth = findAccountByAuthToken(token);
  if (!auth || auth.account.role !== 'admin') return null;
  return auth.account;
}

function isAdminToken(token: string): boolean {
  return findAdminAccountByToken(token) !== null;
}

function findPlayerAccountByToken(token: string): AccountRecord | null {
  const auth = findAccountByAuthToken(token);
  return auth ? auth.account : null;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token || !isAdminToken(token)) {
    res.status(401).json({ error: 'Admin token required' });
    return;
  }
  next();
}

function requirePlayer(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token || !findPlayerAccountByToken(token)) {
    res.status(401).json({ error: 'Valid player token required' });
    return;
  }
  next();
}

function authorizeAdminOrTargetAccount(
  req: Request,
  res: Response,
  targetUuidNoDash: string,
): boolean {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: '请先登录管理员或本人账号' });
    return false;
  }
  if (isAdminToken(token)) {
    return true;
  }
  const player = findPlayerAccountByToken(token);
  if (!player) {
    res.status(401).json({ error: '请先登录管理员或本人账号' });
    return false;
  }
  if (player.uuidNoDash.toLowerCase() === targetUuidNoDash.toLowerCase()) {
    return true;
  }
  res.status(403).json({ error: '无权修改其他账号的外观纹理' });
  return false;
}

function requireAdminOrTargetAccount(req: Request, res: Response, next: NextFunction): void {
  const target = String(req.params.uuid || '').replaceAll('-', '').toLowerCase();
  if (!authorizeAdminOrTargetAccount(req, res, target)) {
    return;
  }
  next();
}

function requireBridgeToken(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const store = getStore();
  if (!token || token !== store.bridgeToken) {
    res.status(401).json({ error: 'Bridge token required' });
    return;
  }
  next();
}

function getBaseUrl(req: Request): string {
  return `${req.protocol}://${req.get('host')}`;
}

function bumpAccountVersion(acc: AccountRecord): void {
  acc.version = (acc.version || 1) + 1;
}

function getEffectiveNickChangeCost(): number {
  const store = getStore();
  return Math.max(0, Math.round(store.personalization?.nickChangeCostCoins ?? 0));
}

let syncingPendingPersonalization = false;
async function syncPendingPersonalizationIfNeeded(): Promise<boolean> {
  const store = getStore();
  if (!store.personalizationPendingSync || syncingPendingPersonalization) {
    return !store.personalizationPendingSync;
  }
  syncingPendingPersonalization = true;
  try {
    const payload = store.personalization ?? defaultPersonalization();
    const live = await bridgeFetch('/api/personalization', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (live.ok) {
      store.personalizationPendingSync = false;
      saveStore(store);
      return true;
    }
    return false;
  } finally {
    syncingPendingPersonalization = false;
  }
}

async function pushAccountSyncToServer(acc: AccountRecord): Promise<boolean> {
  const res = await bridgeFetch('/api/player/sync-account', {
    method: 'POST',
    body: JSON.stringify({
      uuid: acc.uuid,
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
    }),
  });
  return res.ok;
}

// --- Admin Auth APIs ---
app.post('/api/admin/login', async (req: Request, res: Response) => {
  const { username, password } = req.body ?? {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    res.status(400).json({ error: '请输入管理员用户名与密码' });
    return;
  }
  const store = getStore();
  const acc = store.accounts.find(
    (a) => a.role === 'admin' && a.username.toLowerCase() === username.trim().toLowerCase(),
  );
  if (!acc || !(await verifyPasswordAsync(password, acc.passwordHash, acc.passwordSalt))) {
    res.status(401).json({ error: '管理员账号或密码错误' });
    return;
  }
  const accessToken = crypto.randomBytes(32).toString('hex');
  store.tokens.push({
    accessToken,
    clientToken: 'voxelhaven-web-panel',
    accountId: acc.id,
    uuidNoDash: acc.uuidNoDash,
    createdAt: Date.now(),
    valid: true,
  });
  saveStore(store);
  res.json({
    ok: true,
    token: accessToken,
    account: {
      username: acc.username,
      role: acc.role,
      title: acc.title,
    },
  });
});

app.get('/api/admin/me', requireAdmin, (req: Request, res: Response) => {
  const acc = findAdminAccountByToken(extractBearerToken(req));
  res.json({
    ok: true,
    account: acc ? { username: acc.username, role: acc.role, title: acc.title } : null,
  });
});

// Simulated demo console logs when live MC server bridge is offline
const demoLogs: Array<{ ts: string; level: string; message: string }> = [
  { ts: new Date().toISOString(), level: 'INFO', message: '[VoxelHaven] Web 管理后台与 Yggdrasil 外置登录服务已就绪' },
  { ts: new Date().toISOString(), level: 'INFO', message: '[CompatLayer] 已挂载 Fabric 1.21.1 与 NeoForge 1.21.1 分发清单' },
  { ts: new Date().toISOString(), level: 'WARN', message: '[Bridge] 未检测到实时 MC 服务端 (127.0.0.1:25580)，当前以离线演示模式运行' },
];

const demoWaystones = [
  { name: '主城广场界碑', ownerUuid: '9b2f5a10-7c4e-4b3a-8e21-102030405060', dimension: 'minecraft:overworld', x: 12, y: 68, z: -24 },
  { name: '星晶矿脉前哨', ownerUuid: '9b2f5a10-7c4e-4b3a-8e21-102030405060', dimension: 'minecraft:overworld', x: 248, y: 42, z: -312 },
];

async function bridgeFetch(
  endpoint: string,
  init?: RequestInit,
  timeoutMs = 1200,
): Promise<{ ok: boolean; data?: any }> {
  const store = getStore();
  try {
    const res = await fetch(`${store.bridgeUrl}${endpoint}`, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Authorization: `Bearer ${store.bridgeToken}`,
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      },
    });
    if (!res.ok) return { ok: false };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false };
  }
}

// Short-TTL cache for the MC bridge mod listing: manifest + mod-download endpoints fan out to
// it, while the underlying jar scan is relatively expensive on the game server side.
let serverModsCache: { at: number; live: { ok: boolean; data?: any } } | null = null;
const SERVER_MODS_CACHE_TTL_MS = 2000;

async function bridgeFetchServerMods(): Promise<{ ok: boolean; data?: any }> {
  const now = Date.now();
  if (serverModsCache && now - serverModsCache.at < SERVER_MODS_CACHE_TTL_MS) {
    return serverModsCache.live;
  }
  const live = await bridgeFetch('/api/server-mods');
  serverModsCache = { at: Date.now(), live };
  return live;
}

function getDemoStatus() {
  const store = getStore();
  const activeModules = Object.entries(store.modulePolicy)
    .filter(([, m]) => m.enabled)
    .map(([id]) => id);
  const jitter = Math.sin(Date.now() / 4000) * 0.15;
  return {
    online: false,
    demoMode: true,
    brand: store.serverName,
    loader: 'NeoForge',
    runtimeLabel: 'NeoForge + Fabric (Hybrid)',
    hybridMode: true,
    hybridEngine: 'Sinytra Connector',
    loadedNeoForgeMods: ['voxelhaven'],
    loadedFabricMods: ['voxelhaven_fabric_probe'],
    minecraftVersion: '1.21.1',
    modVersion: '1.0.0',
    motd: '离线演示模式 — 启动 MC 服务端后自动切换为实时数据',
    tps: Number((19.85 + jitter).toFixed(2)),
    mspt: Number((14.2 - jitter * 4).toFixed(2)),
    memoryUsedMb: 1420 + Math.round(Math.sin(Date.now() / 6000) * 45),
    memoryMaxMb: 4096,
    playersOnline: 0,
    maxPlayers: 40,
    activeModules,
    timestamp: new Date().toISOString(),
  };
}

// --- Bridge APIs ---
app.get('/api/bridge/status', async (_req: Request, res: Response) => {
  await syncPendingPersonalizationIfNeeded();
  const live = await bridgeFetch('/api/status');
  if (live.ok) {
    res.json({ ...live.data, demoMode: false });
    return;
  }
  res.json(getDemoStatus());
});

app.get('/api/bridge/players', async (_req: Request, res: Response) => {
  const live = await bridgeFetch('/api/players');
  if (live.ok) {
    res.json({ ...live.data, demoMode: false });
    return;
  }
  const store = getStore();
  res.json({
    demoMode: true,
    players: store.accounts.map((a) => ({
      uuid: a.uuid,
      name: a.username,
      title: a.title,
      starCoins: a.starCoins,
      online: false,
      ping: 0,
      x: 12,
      y: 68,
      z: -24,
      dimension: 'minecraft:overworld',
    })),
  });
});

app.get('/api/bridge/waystones', async (_req: Request, res: Response) => {
  const live = await bridgeFetch('/api/waystones');
  if (live.ok) {
    res.json({ ...live.data, demoMode: false });
    return;
  }
  res.json({ demoMode: true, waystones: demoWaystones });
});

app.get('/api/bridge/modules', async (_req: Request, res: Response) => {
  const live = await bridgeFetch('/api/modules');
  if (live.ok) {
    res.json({ ...live.data, demoMode: false });
    return;
  }
  const store = getStore();
  res.json({
    demoMode: true,
    modules: Object.entries(store.modulePolicy).map(([id, m]) => ({ id, ...m })),
  });
});

app.post('/api/bridge/modules/toggle', requireAdmin, async (req: Request, res: Response) => {
  const { moduleId, enabled } = req.body ?? {};
  const store = getStore();
  if (store.modulePolicy[moduleId]) {
    store.modulePolicy[moduleId].enabled = Boolean(enabled);
    saveStore(store);
  }
  const live = await bridgeFetch('/api/modules/toggle', {
    method: 'POST',
    body: JSON.stringify({ moduleId, enabled: Boolean(enabled) }),
  });
  const msg = `[ModulePolicy] 模块 ${moduleId} 已切换为 ${enabled ? '开启' : '关闭'}${live.ok ? '（已实时同步至服务端）' : '（已保存至面板策略）'}`;
  demoLogs.push({ ts: new Date().toISOString(), level: 'INFO', message: msg });
  broadcastConsole({ ts: new Date().toISOString(), level: 'INFO', message: msg });
  res.json({ ok: true, syncedLive: live.ok, moduleId, enabled: Boolean(enabled) });
});

app.post('/api/bridge/command', requireAdmin, async (req: Request, res: Response) => {
  const command = String(req.body?.command || '').trim();
  if (!command) {
    res.status(400).json({ error: 'Command is required' });
    return;
  }
  const live = await bridgeFetch('/api/command', {
    method: 'POST',
    body: JSON.stringify({ command }),
  });
  if (live.ok) {
    const out = Array.isArray(live.data?.output) ? live.data.output : [];
    const entry = { ts: new Date().toISOString(), level: 'CMD', message: `/${command} -> ${out.join(' | ') || 'OK'}` };
    broadcastConsole(entry);
    res.json({ ok: true, demoMode: false, output: out });
    return;
  }
  const reply = command.startsWith('vh info')
    ? 'VoxelHaven 体素秘境 v1.0.0 | 双端兼容层: Fabric & NeoForge 1.21.1 | 当前处于离线演示模式'
    : `已记录模拟指令: /${command}（接入真实服务端后将主线程实时执行）`;
  const entry = { ts: new Date().toISOString(), level: 'CMD', message: `/${command} -> ${reply}` };
  demoLogs.push(entry);
  broadcastConsole(entry);
  res.json({ ok: true, demoMode: true, output: [reply] });
});

app.get('/api/bridge/logs', async (_req: Request, res: Response) => {
  const live = await bridgeFetch('/api/logs');
  if (live.ok) {
    res.json({ ...live.data, demoMode: false });
    return;
  }
  res.json({ demoMode: true, logs: demoLogs.slice(-120) });
});

app.post('/api/bridge/config', requireAdmin, (req: Request, res: Response) => {
  const { bridgeUrl, bridgeToken, defaultServerAddress } = req.body ?? {};
  const store = getStore();
  if (bridgeUrl) store.bridgeUrl = String(bridgeUrl).replace(/\/$/, '');
  if (bridgeToken) store.bridgeToken = String(bridgeToken);
  if (defaultServerAddress) {
    store.defaultServerAddress = String(defaultServerAddress);
    store.manifests.hybrid.defaultServerAddress = store.defaultServerAddress;
    store.manifests.fabric.defaultServerAddress = store.defaultServerAddress;
    store.manifests.neoforge.defaultServerAddress = store.defaultServerAddress;
  }
  saveStore(store);
  res.json({ ok: true, bridgeUrl: store.bridgeUrl, defaultServerAddress: store.defaultServerAddress });
});

app.get('/api/bridge/config', (_req: Request, res: Response) => {
  const store = getStore();
  res.json({
    bridgeUrl: store.bridgeUrl,
    serverName: store.serverName,
    defaultServerAddress: store.defaultServerAddress,
    hasToken: Boolean(store.bridgeToken),
  });
});

// Exposes store.json persistence health (503 when writes are failing and retrying).
app.get('/api/health', (_req: Request, res: Response) => {
  const persistence = getStorePersistenceStatus();
  res.status(persistence.persisted ? 200 : 503).json({ ok: persistence.persisted, store: persistence });
});

app.get('/api/bridge/personalization', async (_req: Request, res: Response) => {
  const store = getStore();
  await syncPendingPersonalizationIfNeeded();
  const live = await bridgeFetch('/api/personalization');
  const serverMods = await bridgeFetchServerMods();
  res.json({
    demoMode: !live.ok,
    pendingSync: Boolean(store.personalizationPendingSync),
    personalization: store.personalization ?? defaultPersonalization(),
    liveServerMods: serverMods.ok && Array.isArray(serverMods.data?.mods) ? serverMods.data.mods : [],
    skippedServerOnlyMods:
      serverMods.ok && Array.isArray(serverMods.data?.skippedServerOnlyMods)
        ? serverMods.data.skippedServerOnlyMods
        : [],
  });
});

app.post('/api/bridge/personalization', requireAdmin, async (req: Request, res: Response) => {
  const store = getStore();
  const current = store.personalization ?? defaultPersonalization();
  const body = req.body ?? {};
  const next = {
    welcomeTitle:
      typeof body.welcomeTitle === 'string' && body.welcomeTitle.trim()
        ? body.welcomeTitle.trim().slice(0, 80)
        : current.welcomeTitle,
    welcomeSubtitle:
      typeof body.welcomeSubtitle === 'string'
        ? body.welcomeSubtitle.trim().slice(0, 120)
        : current.welcomeSubtitle,
    tabHeader:
      typeof body.tabHeader === 'string'
        ? body.tabHeader.slice(0, 240)
        : current.tabHeader,
    tabFooter:
      typeof body.tabFooter === 'string'
        ? body.tabFooter.slice(0, 240)
        : current.tabFooter,
    chatFormatEnabled:
      typeof body.chatFormatEnabled === 'boolean'
        ? body.chatFormatEnabled
        : current.chatFormatEnabled,
    dailyCheckinBaseCoins:
      typeof body.dailyCheckinBaseCoins === 'number'
        ? Math.max(0, Math.min(10000, Math.round(body.dailyCheckinBaseCoins)))
        : current.dailyCheckinBaseCoins,
    nickChangeCostCoins:
      typeof body.nickChangeCostCoins === 'number'
        ? Math.max(0, Math.min(10000, Math.round(body.nickChangeCostCoins)))
        : current.nickChangeCostCoins,
    excludedClientMods: Array.isArray(body.excludedClientMods)
      ? body.excludedClientMods.map((s: unknown) => String(s).trim()).filter(Boolean)
      : current.excludedClientMods,
  };
  store.personalization = next;
  saveStore(store);

  const live = await bridgeFetch('/api/personalization', {
    method: 'POST',
    body: JSON.stringify(next),
  });
  store.personalizationPendingSync = !live.ok;
  saveStore(store);
  res.json({ ok: true, syncedLive: live.ok, pendingSync: !live.ok, personalization: next });
});

// --- Accounts & Skin Station APIs ---
app.get('/api/accounts', (_req: Request, res: Response) => {
  const store = getStore();
  res.json({
    accounts: store.accounts.map((a) => ({
      id: a.id,
      username: a.username,
      displayName: a.displayName || a.username,
      uuid: a.uuid,
      uuidNoDash: a.uuidNoDash,
      role: a.role,
      title: a.title,
      titleColor: a.titleColor || 'b',
      starCoins: a.starCoins,
      ownedCosmetics: a.ownedCosmetics || [],
      equippedCapeId: a.equippedCapeId || null,
      equippedTrailId: a.equippedTrailId || null,
      skinUrl: a.skinHash ? `/textures/${a.skinHash}.png` : null,
      skinModel: a.skinModel || 'default',
      capeUrl: a.capeHash ? `/textures/${a.capeHash}.png` : null,
      createdAt: a.createdAt,
    })),
  });
});

app.post('/api/accounts/register', async (req: Request, res: Response) => {
  const { username, displayName, password, title } = req.body ?? {};
  if (!password || String(password).length < 6) {
    res.status(400).json({ error: '密码长度至少 6 位' });
    return;
  }

  // Format validation has no shared-state dependency and can fail fast before the async hash.
  let candidateDisplayName: string | undefined;
  if (typeof displayName === 'string' && displayName.trim()) {
    const check = validateChineseDisplayName(displayName);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    candidateDisplayName = check.value;
  }

  // scrypt yields to the event loop, so hash first and keep every uniqueness check + insertion
  // in the synchronous critical section afterwards (no await between check and push).
  const pw = await hashPasswordAsync(String(password));

  const store = getStore();
  // Cross-field uniqueness: prevent username/displayName collisions in BOTH directions.
  const takenIdentities = new Set<string>();
  for (const a of store.accounts) {
    takenIdentities.add(a.username.toLowerCase());
    if (a.displayName) takenIdentities.add(a.displayName.toLowerCase());
  }

  let finalDisplayName = candidateDisplayName;
  if (finalDisplayName) {
    if (findIdentityConflict(store, finalDisplayName)) {
      res.status(409).json({ error: '该中文昵称已被现有账号的用户名或昵称占用，请换一个' });
      return;
    }
    takenIdentities.add(finalDisplayName.toLowerCase());
  }

  const preferredRaw = typeof username === 'string' ? username.trim() : '';
  if (preferredRaw && findIdentityConflict(store, preferredRaw)) {
    res.status(409).json({ error: '该英文游戏 ID 与现有账号的用户名或昵称冲突，请换一个' });
    return;
  }

  const derived = deriveProtocolUsername(
    typeof username === 'string' ? username : undefined,
    finalDisplayName,
    takenIdentities,
  );
  if (!derived.ok) {
    res.status(400).json({ error: derived.error });
    return;
  }

  const finalName = derived.username;
  if (!finalDisplayName) {
    finalDisplayName = finalName;
  }

  const uuid = crypto.randomUUID();
  const uuidNoDash = uuid.replaceAll('-', '');
  const acc: AccountRecord = {
    id: crypto.randomUUID(),
    username: finalName,
    displayName: finalDisplayName,
    passwordHash: pw.hash,
    passwordSalt: pw.salt,
    uuid,
    uuidNoDash,
    role: 'player',
    title: String(title || '初来乍到').trim().slice(0, 16) || '初来乍到',
    titleColor: 'b',
    equippedTitleId: null,
    starCoins: 100,
    skinModel: 'default',
    ownedCosmetics: [],
    equippedCapeId: null,
    equippedTrailId: null,
    version: 1,
    processedOpIds: [],
    createdAt: new Date().toISOString(),
  };

  // Auto-issue Yggdrasil accessToken so Launcher can register & log in seamlessly.
  const accessToken = crypto.randomBytes(32).toString('hex');
  const clientToken = crypto.randomUUID().replaceAll('-', '');
  store.accounts.push(acc);
  store.tokens.push({
    accessToken,
    clientToken,
    accountId: acc.id,
    uuidNoDash: acc.uuidNoDash,
    createdAt: Date.now(),
    valid: true,
  });
  saveStore(store);

  res.status(201).json({
    id: acc.id,
    username: acc.username,
    displayName: acc.displayName,
    uuid: acc.uuid,
    uuidNoDash: acc.uuidNoDash,
    title: acc.title,
    titleColor: acc.titleColor,
    starCoins: acc.starCoins,
    accessToken,
    clientToken,
    yggdrasilUrl: `${getBaseUrl(req)}/api/yggdrasil`,
    voxelhaven: serializeVoxelHavenAccount(acc),
  });
});

// --- Player Self-Service & Unified StarCoin Cosmetics Shop ---
app.get('/api/player/me', requirePlayer, (req: Request, res: Response) => {
  const acc = findPlayerAccountByToken(extractBearerToken(req))!;
  const nickChangeCostCoins = getEffectiveNickChangeCost();
  res.json({
    uuid: acc.uuid,
    uuidNoDash: acc.uuidNoDash,
    nickChangeCostCoins,
    ...serializeVoxelHavenAccount(acc),
  });
});

app.patch('/api/player/profile', requirePlayer, async (req: Request, res: Response) => {
  const acc = findPlayerAccountByToken(extractBearerToken(req))!;
  const store = getStore();
  const { displayName, title } = req.body ?? {};
  let changed = false;

  if (typeof displayName === 'string' && displayName.trim()) {
    const check = validateChineseDisplayName(displayName);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const currentDisplay = acc.displayName || acc.username;
    if (check.value !== currentDisplay) {
      if (findIdentityConflict(store, check.value, acc.id)) {
        res.status(409).json({ error: '该中文昵称与现有账号的用户名或昵称冲突' });
        return;
      }
      const renameCost = getEffectiveNickChangeCost();
      if (renameCost > 0 && acc.starCoins < renameCost) {
        res.status(400).json({ error: `星币不足！改名需要 ${renameCost} 星币，当前仅剩 ${acc.starCoins}` });
        return;
      }
      acc.starCoins -= renameCost;
      acc.displayName = check.value;
      changed = true;
    }
  }

  if (typeof title === 'string' && title.trim()) {
    const cleanTitle = title.replaceAll('§', '').trim().slice(0, 16);
    if (cleanTitle && cleanTitle !== acc.title) {
      acc.title = cleanTitle;
      acc.equippedTitleId = null;
      changed = true;
    }
  }

  if (changed) {
    bumpAccountVersion(acc);
    saveStore(store);
  }
  const syncedLive = changed ? await pushAccountSyncToServer(acc) : true;
  res.json({
    ok: true,
    syncedLive,
    profile: {
      uuid: acc.uuid,
      uuidNoDash: acc.uuidNoDash,
      ...serializeVoxelHavenAccount(acc),
    },
  });
});

app.post('/api/player/skin', requirePlayer, optionalSkinUpload, (req: Request, res: Response) => {
  const acc = findPlayerAccountByToken(extractBearerToken(req))!;
  let buf: Buffer | null = null;

  if (req.file) {
    buf = req.file.buffer;
  } else if (typeof req.body?.pngBase64 === 'string') {
    const rawStr = req.body.pngBase64.trim();
    const stripped = rawStr.replace(/^data:image\/png;base64,/i, '');
    if (!stripped) {
      res.status(400).json({ error: '皮肤图片数据不能为空' });
      return;
    }
    if (stripped.length > 3 * 1024 * 1024) {
      res.status(400).json({ error: '皮肤图片 Base64 数据超过 3 MB 限制' });
      return;
    }
    buf = Buffer.from(stripped, 'base64');
  } else {
    res.status(400).json({ error: '请上传 PNG 皮肤文件或提供 pngBase64' });
    return;
  }

  const check = validatePngTexture(buf, 'skin');
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }

  const store = getStore();
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  fs.writeFileSync(path.join(TEXTURES_DIR, `${hash}.png`), buf);
  acc.skinHash = hash;
  acc.skinModel = normalizeSkinModel(req.body?.model);
  bumpAccountVersion(acc);
  saveStore(store);

  res.json({
    ok: true,
    skinUrl: `/textures/${hash}.png`,
    skinModel: acc.skinModel,
    profile: {
      uuid: acc.uuid,
      uuidNoDash: acc.uuidNoDash,
      ...serializeVoxelHavenAccount(acc),
    },
  });
});

app.patch('/api/player/skin-model', requirePlayer, (req: Request, res: Response) => {
  const model = req.body?.model;
  if (model !== 'default' && model !== 'slim') {
    res.status(400).json({ error: '非法皮肤模型，仅支持 default 或 slim' });
    return;
  }
  const acc = findPlayerAccountByToken(extractBearerToken(req))!;
  const store = getStore();
  acc.skinModel = model;
  bumpAccountVersion(acc);
  saveStore(store);

  res.json({
    ok: true,
    skinModel: acc.skinModel,
    profile: {
      uuid: acc.uuid,
      uuidNoDash: acc.uuidNoDash,
      ...serializeVoxelHavenAccount(acc),
    },
  });
});

app.delete('/api/player/skin', requirePlayer, (req: Request, res: Response) => {
  const acc = findPlayerAccountByToken(extractBearerToken(req))!;
  const store = getStore();
  acc.skinHash = undefined;
  bumpAccountVersion(acc);
  saveStore(store);

  res.json({
    ok: true,
    profile: {
      uuid: acc.uuid,
      uuidNoDash: acc.uuidNoDash,
      ...serializeVoxelHavenAccount(acc),
    },
  });
});

app.get('/api/shop/catalog', (req: Request, res: Response) => {
  res.json(getCosmeticsCatalog(getBaseUrl(req), TEXTURES_DIR));
});

app.post('/api/shop/buy', requirePlayer, async (req: Request, res: Response) => {
  const acc = findPlayerAccountByToken(extractBearerToken(req))!;
  const { itemId, autoEquip = true } = req.body ?? {};
  const item = findCosmeticItem(String(itemId || ''));
  if (!item) {
    res.status(404).json({ error: '未找到该商城物品' });
    return;
  }
  const owned = new Set(acc.ownedCosmetics || []);
  if (owned.has(item.id)) {
    res.status(409).json({ error: `你已拥有「${item.name}」` });
    return;
  }
  if (acc.starCoins < item.price) {
    res.status(400).json({ error: `星币不足！需要 ${item.price}，当前仅剩 ${acc.starCoins}` });
    return;
  }

  const store = getStore();
  acc.starCoins -= item.price;
  owned.add(item.id);
  acc.ownedCosmetics = [...owned];

  if (autoEquip) {
    if (item.type === 'cape') {
      acc.equippedCapeId = item.id;
      acc.capeHash = item.textureHash;
    } else if (item.type === 'trail') {
      acc.equippedTrailId = item.id;
    } else if (item.type === 'title' && item.titleText) {
      acc.title = item.titleText;
      acc.titleColor = item.titleColor || 'b';
      acc.equippedTitleId = item.id;
    }
  }

  bumpAccountVersion(acc);
  saveStore(store);
  const syncedLive = await pushAccountSyncToServer(acc);
  res.json({
    ok: true,
    syncedLive,
    purchased: item.id,
    profile: {
      uuid: acc.uuid,
      uuidNoDash: acc.uuidNoDash,
      ...serializeVoxelHavenAccount(acc),
    },
  });
});

app.post('/api/shop/equip', requirePlayer, async (req: Request, res: Response) => {
  const acc = findPlayerAccountByToken(extractBearerToken(req))!;
  const { type, itemId } = req.body ?? {};
  if (type !== 'cape' && type !== 'trail' && type !== 'title') {
    res.status(400).json({ error: '非法装扮类型，仅支持 cape / trail / title' });
    return;
  }
  const store = getStore();
  const owned = new Set(acc.ownedCosmetics || []);

  if (!itemId) {
    if (type === 'cape') {
      acc.equippedCapeId = null;
      acc.capeHash = undefined;
    } else if (type === 'trail') {
      acc.equippedTrailId = null;
    } else if (type === 'title') {
      acc.title = '初来乍到';
      acc.titleColor = 'b';
      acc.equippedTitleId = null;
    }
  } else {
    const item = findCosmeticItem(String(itemId));
    if (!item || item.type !== type) {
      res.status(404).json({ error: '未找到指定装扮' });
      return;
    }
    if (!owned.has(item.id)) {
      res.status(403).json({ error: `尚未购买「${item.name}」` });
      return;
    }
    if (type === 'cape') {
      acc.equippedCapeId = item.id;
      acc.capeHash = item.textureHash;
    } else if (type === 'trail') {
      acc.equippedTrailId = item.id;
    } else if (type === 'title' && item.titleText) {
      acc.title = item.titleText;
      acc.titleColor = item.titleColor || 'b';
      acc.equippedTitleId = item.id;
    }
  }

  bumpAccountVersion(acc);
  saveStore(store);
  const syncedLive = await pushAccountSyncToServer(acc);
  res.json({
    ok: true,
    syncedLive,
    profile: {
      uuid: acc.uuid,
      uuidNoDash: acc.uuidNoDash,
      ...serializeVoxelHavenAccount(acc),
    },
  });
});

// --- Internal MC Server <-> Account Center Authoritative Ledger APIs (protected by bridgeToken) ---
app.get('/api/internal/personalization', requireBridgeToken, (_req: Request, res: Response) => {
  const store = getStore();
  res.json(store.personalization ?? defaultPersonalization());
});

app.get('/api/internal/account/:uuid', requireBridgeToken, (req: Request, res: Response) => {
  const store = getStore();
  const raw = String(req.params.uuid).replaceAll('-', '').toLowerCase();
  const acc = findAccountByUuidNoDash(raw);
  if (!acc) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }
  res.json({
    uuid: acc.uuid,
    uuidNoDash: acc.uuidNoDash,
    ...serializeVoxelHavenAccount(acc),
  });
});

app.post('/api/internal/account/:uuid/apply-op', requireBridgeToken, (req: Request, res: Response) => {
  const store = getStore();
  const raw = String(req.params.uuid).replaceAll('-', '').toLowerCase();
  const acc = findAccountByUuidNoDash(raw);
  if (!acc) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }
  const body = req.body ?? {};
  const opId = typeof body.opId === 'string' ? body.opId.trim() : '';
  const kind = typeof body.kind === 'string' ? body.kind.trim() : '';
  if (!opId || !kind) {
    res.status(400).json({ error: 'opId 和 kind 不能为空' });
    return;
  }
  if (!Array.isArray(acc.processedOpIds)) acc.processedOpIds = [];
  if (acc.processedOpIds.includes(opId)) {
    res.json({
      ok: true,
      duplicate: true,
      uuid: acc.uuid,
      uuidNoDash: acc.uuidNoDash,
      ...serializeVoxelHavenAccount(acc),
    });
    return;
  }

  const owned = new Set(acc.ownedCosmetics || []);
  switch (kind) {
    case 'delta_coins': {
      const delta = Math.round(Number(body.deltaCoins ?? 0));
      if (!Number.isFinite(delta)) {
        res.status(400).json({ error: '非法 deltaCoins' });
        return;
      }
      if (delta < 0 && acc.starCoins + delta < 0) {
        res.status(400).json({ error: `星币余额不足，当前仅剩 ${acc.starCoins}` });
        return;
      }
      acc.starCoins = Math.max(0, acc.starCoins + delta);
      break;
    }
    case 'buy': {
      const item = findCosmeticItem(String(body.itemId || ''));
      if (!item) {
        res.status(404).json({ error: '未找到商城物品' });
        return;
      }
      if (owned.has(item.id)) {
        res.status(409).json({ error: `你已拥有「${item.name}」` });
        return;
      }
      if (acc.starCoins < item.price) {
        res.status(400).json({ error: `星币不足！需要 ${item.price}，当前仅剩 ${acc.starCoins}` });
        return;
      }
      acc.starCoins -= item.price;
      owned.add(item.id);
      acc.ownedCosmetics = [...owned];
      if (item.type === 'cape') {
        acc.equippedCapeId = item.id;
        acc.capeHash = item.textureHash;
      } else if (item.type === 'trail') {
        acc.equippedTrailId = item.id;
      } else if (item.type === 'title' && item.titleText) {
        acc.title = item.titleText;
        acc.titleColor = item.titleColor || 'b';
        acc.equippedTitleId = item.id;
      }
      break;
    }
    case 'equip': {
      const itemType = String(body.itemType || '');
      const itemId = body.itemId ? String(body.itemId) : '';
      if (itemType !== 'cape' && itemType !== 'trail' && itemType !== 'title') {
        res.status(400).json({ error: '非法装扮类型' });
        return;
      }
      if (!itemId || itemId.toLowerCase() === 'none') {
        if (itemType === 'cape') {
          acc.equippedCapeId = null;
          acc.capeHash = undefined;
        } else if (itemType === 'trail') {
          acc.equippedTrailId = null;
        } else if (itemType === 'title') {
          acc.title = '初来乍到';
          acc.titleColor = 'b';
          acc.equippedTitleId = null;
        }
      } else {
        const item = findCosmeticItem(itemId);
        if (!item || item.type !== itemType) {
          res.status(404).json({ error: '未找到指定装扮' });
          return;
        }
        if (!owned.has(item.id)) {
          res.status(403).json({ error: `尚未购买「${item.name}」` });
          return;
        }
        if (itemType === 'cape') {
          acc.equippedCapeId = item.id;
          acc.capeHash = item.textureHash;
        } else if (itemType === 'trail') {
          acc.equippedTrailId = item.id;
        } else if (itemType === 'title' && item.titleText) {
          acc.title = item.titleText;
          acc.titleColor = item.titleColor || 'b';
          acc.equippedTitleId = item.id;
        }
      }
      break;
    }
    case 'title': {
      const cleanTitle = String(body.textValue || '').replaceAll('§', '').trim().slice(0, 16);
      if (!cleanTitle) {
        res.status(400).json({ error: '称号不能为空' });
        return;
      }
      acc.title = cleanTitle;
      if (typeof body.colorValue === 'string' && /^[0-9a-f]$/i.test(body.colorValue)) {
        acc.titleColor = body.colorValue.toLowerCase();
      }
      acc.equippedTitleId = null;
      break;
    }
    case 'nick': {
      const check = validateChineseDisplayName(String(body.textValue || ''));
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      const currentDisplay = acc.displayName || acc.username;
      if (check.value !== currentDisplay) {
        if (findIdentityConflict(store, check.value, acc.id)) {
          res.status(409).json({ error: '该中文昵称与现有账号的用户名或昵称冲突，请换一个' });
          return;
        }
        // Ignore caller-supplied costCoins completely; Account Center is the sole authority.
        const cost = getEffectiveNickChangeCost();
        if (cost > 0 && acc.starCoins < cost) {
          res.status(400).json({ error: `星币不足！改名需要 ${cost} 星币，当前仅剩 ${acc.starCoins}` });
          return;
        }
        acc.starCoins -= cost;
        acc.displayName = check.value;
      }
      break;
    }
    default:
      res.status(400).json({ error: `未知操作类型: ${kind}` });
      return;
  }

  acc.processedOpIds.push(opId);
  if (acc.processedOpIds.length > 200) {
    acc.processedOpIds.splice(0, acc.processedOpIds.length - 200);
  }
  bumpAccountVersion(acc);
  saveStore(store);

  res.json({
    ok: true,
    duplicate: false,
    uuid: acc.uuid,
    uuidNoDash: acc.uuidNoDash,
    ...serializeVoxelHavenAccount(acc),
  });
});

app.post('/api/internal/account/:uuid/sync', requireBridgeToken, (req: Request, res: Response) => {
  const store = getStore();
  const raw = String(req.params.uuid).replaceAll('-', '').toLowerCase();
  const acc = findAccountByUuidNoDash(raw);
  if (!acc) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }
  const body = req.body ?? {};
  if (typeof body.displayName === 'string' && body.displayName.trim()) {
    const check = validateChineseDisplayName(body.displayName);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    if (check.value !== (acc.displayName || acc.username) && findIdentityConflict(store, check.value, acc.id)) {
      res.status(409).json({ error: '该中文昵称与现有账号冲突' });
      return;
    }
    acc.displayName = check.value;
  }
  if (typeof body.title === 'string' && body.title.trim()) {
    acc.title = body.title.replaceAll('§', '').trim().slice(0, 16);
  }
  if (typeof body.titleColor === 'string' && /^[0-9a-f]$/i.test(body.titleColor)) {
    acc.titleColor = body.titleColor.toLowerCase();
  }
  if (body.equippedTitleId !== undefined) {
    acc.equippedTitleId = body.equippedTitleId ? String(body.equippedTitleId) : null;
  }
  if (typeof body.starCoins === 'number' && Number.isFinite(body.starCoins)) {
    acc.starCoins = Math.max(0, Math.round(body.starCoins));
  } else if (typeof body.deltaCoins === 'number' && Number.isFinite(body.deltaCoins)) {
    acc.starCoins = Math.max(0, Math.round(acc.starCoins + body.deltaCoins));
  }
  if (Array.isArray(body.ownedCosmetics)) {
    const merged = new Set([...(acc.ownedCosmetics || []), ...body.ownedCosmetics.map(String)]);
    acc.ownedCosmetics = [...merged];
  }
  if (body.equippedCapeId !== undefined) {
    if (body.equippedCapeId === null || body.equippedCapeId === '') {
      acc.equippedCapeId = null;
      acc.capeHash = undefined;
    } else {
      const cape = findCosmeticItem(String(body.equippedCapeId));
      if (cape && cape.type === 'cape') {
        acc.equippedCapeId = cape.id;
        acc.capeHash = cape.textureHash;
      }
    }
  }
  if (body.equippedTrailId !== undefined) {
    if (body.equippedTrailId === null || body.equippedTrailId === '') {
      acc.equippedTrailId = null;
    } else {
      const trail = findCosmeticItem(String(body.equippedTrailId));
      if (trail && trail.type === 'trail') {
        acc.equippedTrailId = trail.id;
      }
    }
  }
  bumpAccountVersion(acc);
  saveStore(store);
  res.json({
    ok: true,
    uuid: acc.uuid,
    uuidNoDash: acc.uuidNoDash,
    ...serializeVoxelHavenAccount(acc),
  });
});

app.patch('/api/accounts/:uuid', requireAdmin, (req: Request, res: Response) => {
  const store = getStore();
  const target = String(req.params.uuid).replaceAll('-', '').toLowerCase();
  const acc = findAccountByUuidNoDash(target);
  if (!acc) {
    res.status(404).json({ error: '未找到该账号' });
    return;
  }
  if (typeof req.body?.starCoins === 'number') {
    acc.starCoins = Math.max(0, Math.round(req.body.starCoins));
  }
  if (typeof req.body?.title === 'string' && req.body.title.trim()) {
    acc.title = req.body.title.trim().slice(0, 16);
    acc.equippedTitleId = null;
  }
  bumpAccountVersion(acc);
  saveStore(store);
  pushAccountSyncToServer(acc).catch(() => {});
  res.json({ ok: true, uuid: acc.uuid, title: acc.title, starCoins: acc.starCoins });
});

app.post(
  '/api/accounts/:uuid/skin',
  requireAdminOrTargetAccount,
  singleSkinUpload,
  (req: Request, res: Response) => {
    const store = getStore();
    const target = String(req.params.uuid).replaceAll('-', '').toLowerCase();
    const acc = store.accounts.find((a) => a.uuidNoDash.toLowerCase() === target);
    if (!acc) {
      res.status(404).json({ error: '未找到该账号' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: '请上传 PNG 皮肤文件' });
      return;
    }
    const check = validatePngTexture(req.file.buffer, 'skin');
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const hash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
    fs.writeFileSync(path.join(TEXTURES_DIR, `${hash}.png`), req.file.buffer);
    acc.skinHash = hash;
    acc.skinModel = normalizeSkinModel(req.body?.model);
    bumpAccountVersion(acc);
    saveStore(store);
    res.json({ ok: true, skinUrl: `/textures/${hash}.png`, model: acc.skinModel, skinModel: acc.skinModel });
  },
);

app.post(
  '/api/accounts/:uuid/cape',
  requireAdminOrTargetAccount,
  singleSkinUpload,
  (req: Request, res: Response) => {
    const store = getStore();
    const target = String(req.params.uuid).replaceAll('-', '').toLowerCase();
    const acc = store.accounts.find((a) => a.uuidNoDash.toLowerCase() === target);
    if (!acc) {
      res.status(404).json({ error: '未找到该账号' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: '请上传 PNG 披风文件' });
      return;
    }
    const check = validatePngTexture(req.file.buffer, 'cape');
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const hash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
    fs.writeFileSync(path.join(TEXTURES_DIR, `${hash}.png`), req.file.buffer);
    acc.capeHash = hash;
    bumpAccountVersion(acc);
    saveStore(store);
    res.json({ ok: true, capeUrl: `/textures/${hash}.png` });
  },
);

// --- Distribution Manifest Center ---
function isModCompatibleWithLoader(modLoader: string | undefined, loader: LoaderType): boolean {
  const norm = (modLoader || 'unknown').toLowerCase();
  if (loader === 'hybrid') {
    return norm === 'hybrid-core' || norm === 'neoforge' || norm === 'fabric' || norm === 'dual';
  }
  return norm === loader || norm === 'dual';
}

interface LiveServerModRaw {
  id?: string;
  name?: string;
  fileName: string;
  version?: string;
  size?: number;
  sha256?: string;
  modLoader?: string;
  environment?: string;
  clientRequired?: boolean;
  description?: string;
}

async function fetchPublishedLiveServerMods(store: ReturnType<typeof getStore>): Promise<{
  online: boolean;
  mods: LiveServerModRaw[];
}> {
  const excluded = new Set(store.personalization?.excludedClientMods || []);
  const live = await bridgeFetchServerMods();
  if (!live.ok || !Array.isArray(live.data?.mods)) {
    return { online: false, mods: [] };
  }
  const mods: LiveServerModRaw[] = [];
  for (const sMod of live.data.mods) {
    const rawName = String(sMod?.fileName || '');
    const fileName = path.basename(rawName);
    if (!fileName || fileName !== rawName || !fileName.toLowerCase().endsWith('.jar')) continue;
    if (excluded.has(fileName)) continue;
    if (sMod?.clientRequired === false || String(sMod?.environment || '').toLowerCase() === 'server') {
      continue;
    }
    const loader = String(sMod?.modLoader || 'unknown').toLowerCase();
    if (loader === 'unknown') continue;
    mods.push({
      id: sMod.id ? String(sMod.id) : undefined,
      name: sMod.name ? String(sMod.name) : undefined,
      fileName,
      version: sMod.version ? String(sMod.version) : undefined,
      size: typeof sMod.size === 'number' ? sMod.size : Number(sMod.size || 0),
      sha256: sMod.sha256 ? String(sMod.sha256).toLowerCase() : '',
      modLoader: loader,
      environment: sMod.environment ? String(sMod.environment) : 'both',
      clientRequired: true,
      description: sMod.description ? String(sMod.description) : undefined,
    });
  }
  return { online: true, mods };
}

app.get('/api/distribution/manifest/:loader', async (req: Request, res: Response) => {
  if (!isLoaderType(req.params.loader)) {
    res.status(400).json({ error: '非法 loader，仅支持 hybrid / neoforge / fabric' });
    return;
  }
  const loader = req.params.loader;
  const store = getStore();
  const manifest = store.manifests[loader];
  const baseUrl = getBaseUrl(req);

  const publicMods: Array<Record<string, unknown>> = manifest.mods.map(
    ({ sourcePath: _sp, ...publicMod }) => ({
      ...publicMod,
      source: publicMod.uploaded ? 'panel-upload' : 'panel-builtin',
      downloadUrl: `${baseUrl}/api/distribution/files/${encodeURIComponent(publicMod.fileName)}`,
    }),
  );

  // Merge live server-installed mods:
  // - same non-empty sha256 (same or different filename): keep existing entry and mark required
  // - same fileName with different sha256 ("同名换版"): replace stale panel entry with live server entry
  // - otherwise: append live server entry as required client download
  const { online: serverLiveOnline, mods: liveMods } = await fetchPublishedLiveServerMods(store);
  if (serverLiveOnline) {
    for (const sMod of liveMods) {
      if (!isModCompatibleWithLoader(sMod.modLoader, loader)) continue;
      const sha256 = (sMod.sha256 || '').toLowerCase();
      const liveEntry: Record<string, unknown> = {
        id: String(sMod.id || `server-${sMod.fileName}`),
        name: String(sMod.name || sMod.fileName),
        fileName: sMod.fileName,
        version: String(sMod.version || '1.0.0'),
        size: Number(sMod.size || 0),
        sha256,
        required: true,
        enabled: true,
        category: 'module',
        modLoader: String(sMod.modLoader || 'unknown'),
        uploaded: false,
        source: 'server-live',
        description: String(sMod.description || '服务端已安装必需模组，启动时将自动拉取至本地'),
        downloadUrl: `${baseUrl}/api/distribution/server-mods/${encodeURIComponent(sMod.fileName)}`,
      };

      const hashMatch = sha256
        ? publicMods.find((m) => String(m.sha256 || '').toLowerCase() === sha256)
        : undefined;
      if (hashMatch) {
        hashMatch.required = true;
        hashMatch.enabled = true;
        continue;
      }

      const nameIdx = publicMods.findIndex((m) => m.fileName === sMod.fileName);
      if (nameIdx >= 0) {
        publicMods[nameIdx] = liveEntry;
      } else {
        publicMods.push(liveEntry);
      }
    }
  }

  const extras = getAvailableClientExtras(store).map((item) => serializePublicExtra(item, baseUrl));

  res.json({
    ...manifest,
    serverLiveOnline,
    yggdrasilUrl: `${baseUrl}/api/yggdrasil`,
    serverName: store.serverName,
    mods: publicMods,
    extras,
  });
});

// --- Client Resourcepacks & Preset Configs Distribution APIs ---
app.get('/api/distribution/extras', (req: Request, res: Response) => {
  const store = getStore();
  const baseUrl = getBaseUrl(req);
  const extras = getAvailableClientExtras(store).map((item) => serializePublicExtra(item, baseUrl));
  res.json({ extras });
});

app.post(
  '/api/distribution/extras/upload',
  requireAdmin,
  singleExtraUpload,
  (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: '请选择要上传的资源包 (.zip) 或预设配置文件' });
      return;
    }
    const targetDirRaw = String(req.body?.targetDir || 'resourcepacks').trim();
    const originalName = String(req.file.originalname || '').trim();
    const check = validateClientExtraUpload(originalName, targetDirRaw, req.file.buffer);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }

    const store = getStore();
    if (!Array.isArray(store.clientExtras)) store.clientExtras = [];

    fs.mkdirSync(EXTRAS_UPLOAD_DIR, { recursive: true });
    const id = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
    const safeDiskFileName = check.fileName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'extra.bin';
    const destPath = path.join(EXTRAS_UPLOAD_DIR, `${id}-${safeDiskFileName}`);
    if (!isPathInsideDir(destPath, EXTRAS_UPLOAD_DIR)) {
      res.status(400).json({ error: '非法存储路径' });
      return;
    }
    fs.writeFileSync(destPath, req.file.buffer);

    const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
    const existingIdx = store.clientExtras.findIndex(
      (item) => item.targetDir === check.targetDir && item.fileName === check.fileName,
    );
    const existing = existingIdx >= 0 ? store.clientExtras[existingIdx] : undefined;

    const defaultOverwrite = check.targetDir === 'resourcepacks';
    const record: ClientExtraFile = {
      id,
      name: String(req.body?.name || existing?.name || check.fileName).trim().slice(0, 80) || check.fileName,
      fileName: check.fileName,
      targetDir: check.targetDir,
      sourcePath: destPath,
      size: req.file.buffer.byteLength,
      sha256,
      required: parseBoolField(req.body?.required, existing?.required ?? false),
      enabled: parseBoolField(req.body?.enabled, existing?.enabled ?? true),
      overwriteExisting: parseBoolField(req.body?.overwriteExisting, defaultOverwrite),
      description:
        String(req.body?.description ?? existing?.description ?? '').trim().slice(0, 200) ||
        (check.targetDir === 'resourcepacks' ? '客户端资源包' : '客户端预设配置文件'),
      uploadedAt: new Date().toISOString(),
    };

    if (existing && existingIdx >= 0) {
      if (
        existing.sourcePath !== destPath &&
        isPathInsideDir(existing.sourcePath, EXTRAS_UPLOAD_DIR) &&
        fs.existsSync(existing.sourcePath)
      ) {
        fs.unlinkSync(existing.sourcePath);
      }
      store.clientExtras[existingIdx] = record;
    } else {
      store.clientExtras.push(record);
    }

    saveStore(store);
    res.status(201).json({ ok: true, extra: serializePublicExtra(record, getBaseUrl(req)) });
  },
);

app.post('/api/distribution/extras/toggle', requireAdmin, (req: Request, res: Response) => {
  const { id, enabled, required } = req.body ?? {};
  const store = getStore();
  if (!Array.isArray(store.clientExtras)) store.clientExtras = [];
  const entry = store.clientExtras.find((item) => item.id === String(id || ''));
  if (!entry) {
    res.status(404).json({ error: '未找到指定的附加分发文件' });
    return;
  }
  if (typeof enabled !== 'boolean' && typeof required !== 'boolean') {
    res.status(400).json({ error: '请提供 boolean 类型的 enabled 或 required 字段' });
    return;
  }
  if (typeof enabled === 'boolean') entry.enabled = enabled;
  if (typeof required === 'boolean') entry.required = required;
  saveStore(store);
  res.json({ ok: true, extra: serializePublicExtra(entry, getBaseUrl(req)) });
});

app.delete('/api/distribution/extras/:id', requireAdmin, (req: Request, res: Response) => {
  const id = String(req.params.id || '');
  const store = getStore();
  if (!Array.isArray(store.clientExtras)) store.clientExtras = [];
  const idx = store.clientExtras.findIndex((item) => item.id === id);
  if (idx < 0) {
    res.status(404).json({ error: '未找到指定的附加分发文件' });
    return;
  }
  const [removed] = store.clientExtras.splice(idx, 1);
  if (
    isPathInsideDir(removed.sourcePath, EXTRAS_UPLOAD_DIR) &&
    fs.existsSync(removed.sourcePath)
  ) {
    fs.unlinkSync(removed.sourcePath);
  }
  saveStore(store);
  res.json({ ok: true, deleted: removed.id, fileName: removed.fileName });
});

app.get('/api/distribution/extras/files/:id', (req: Request, res: Response) => {
  const id = String(req.params.id || '');
  const store = getStore();
  const list = Array.isArray(store.clientExtras) ? store.clientExtras : [];
  const entry = list.find((item) => item.id === id);
  if (!entry || !isPathInsideDir(entry.sourcePath, EXTRAS_UPLOAD_DIR) || !fs.existsSync(entry.sourcePath)) {
    res.status(404).json({ error: '文件不存在' });
    return;
  }
  const realBase = fs.realpathSync(EXTRAS_UPLOAD_DIR);
  const realTarget = fs.realpathSync(entry.sourcePath);
  if (!isPathInsideDir(realTarget, realBase)) {
    res.status(403).json({ error: '非法文件路径' });
    return;
  }
  res.download(realTarget, entry.fileName, { dotfiles: 'allow' });
});

app.get('/api/distribution/server-mods/:filename', async (req: Request, res: Response) => {
  const rawName = String(req.params.filename || '');
  const fileName = path.basename(rawName);
  if (fileName !== rawName || !fileName.toLowerCase().endsWith('.jar')) {
    res.status(400).json({ error: '非法模组文件名' });
    return;
  }
  const store = getStore();
  // Restrict proxy strictly to explicitly published, client-required manifest entries.
  const { online, mods: liveMods } = await fetchPublishedLiveServerMods(store);
  if (!online) {
    res.status(502).json({ error: '无法从 MC 服务端拉取模组（桥接离线）' });
    return;
  }
  const allowed = liveMods.find(
    (m) =>
      m.fileName === fileName &&
      (isModCompatibleWithLoader(m.modLoader, 'hybrid') ||
        isModCompatibleWithLoader(m.modLoader, 'neoforge') ||
        isModCompatibleWithLoader(m.modLoader, 'fabric')),
  );
  if (!allowed) {
    res.status(404).json({ error: '该模组不在已发布的客户端必装清单中' });
    return;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    let upstream: globalThis.Response;
    try {
      upstream = await fetch(
        `${store.bridgeUrl}/api/server-mods/download/${encodeURIComponent(fileName)}`,
        {
          signal: controller.signal,
          headers: { Authorization: `Bearer ${store.bridgeToken}` },
        },
      );
    } finally {
      clearTimeout(timer);
    }
    if (!upstream.ok) {
      res.status(upstream.status === 404 ? 404 : 502).json({ error: '服务端未提供该模组文件' });
      return;
    }
    res.setHeader('Content-Type', 'application/java-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName.replace(/"/g, '')}"`);
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) {
      res.setHeader('Content-Length', contentLength);
    }
    if (!upstream.body) {
      res.end();
      return;
    }
    // Stream the JAR through instead of buffering entire mods in memory per client.
    await pipeline(Readable.fromWeb(upstream.body as any), res);
  } catch {
    if (!res.headersSent) {
      res.status(502).json({ error: '无法从 MC 服务端拉取模组（桥接离线）' });
    } else {
      res.destroy();
    }
  }
});

app.post('/api/distribution/mods/scan', requireAdmin, (_req: Request, res: Response) => {
  const store = getStore();
  const now = new Date().toISOString();
  store.manifests.hybrid.mods = scanHybridMods(store.manifests.hybrid.mods);
  store.manifests.hybrid.updatedAt = now;
  store.manifests.fabric.mods = scanLoaderMods('fabric', store.manifests.fabric.mods);
  store.manifests.fabric.updatedAt = now;
  store.manifests.neoforge.mods = scanLoaderMods('neoforge', store.manifests.neoforge.mods);
  store.manifests.neoforge.updatedAt = now;
  saveStore(store);
  res.json({
    ok: true,
    hybridCount: store.manifests.hybrid.mods.length,
    fabricCount: store.manifests.fabric.mods.length,
    neoforgeCount: store.manifests.neoforge.mods.length,
    updatedAt: now,
  });
});

app.post('/api/distribution/mods/upload', requireAdmin, modUpload.single('file'), (req: Request, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: '请上传 .jar 模组文件' });
    return;
  }
  const safeName = path.basename(req.file.originalname).replace(/[^a-zA-Z0-9._+-]/g, '_');
  if (!safeName.toLowerCase().endsWith('.jar')) {
    res.status(400).json({ error: '仅支持 .jar 模组文件' });
    return;
  }
  const detected = inspectModJar(req.file.buffer, safeName);
  if (!detected.validZip || detected.modLoader === 'unknown') {
    res.status(400).json({ error: '未在 JAR 中检测到 fabric.mod.json 或 neoforge.mods.toml，请确认是有效的 1.21.1 模组' });
    return;
  }
  if (detected.modId === 'voxelhaven') {
    res.status(409).json({ error: '禁止重复上传核心模组 voxelhaven（避免双核冲突）' });
    return;
  }

  const store = getStore();
  const builtinConflict = [
    ...store.manifests.hybrid.mods,
    ...store.manifests.fabric.mods,
    ...store.manifests.neoforge.mods,
  ].some((m) => !m.uploaded && m.fileName === safeName);
  if (builtinConflict) {
    res.status(409).json({ error: `文件名 ${safeName} 与内置核心组件冲突，请重命名后再上传` });
    return;
  }

  fs.mkdirSync(MODS_UPLOAD_DIR, { recursive: true });
  const uploadedJarPath = path.join(MODS_UPLOAD_DIR, safeName);
  fs.writeFileSync(uploadedJarPath, req.file.buffer);
  invalidateFileCaches(uploadedJarPath);

  const now = new Date().toISOString();
  store.manifests.hybrid.mods = scanHybridMods(store.manifests.hybrid.mods);
  store.manifests.hybrid.updatedAt = now;
  store.manifests.fabric.mods = scanLoaderMods('fabric', store.manifests.fabric.mods);
  store.manifests.fabric.updatedAt = now;
  store.manifests.neoforge.mods = scanLoaderMods('neoforge', store.manifests.neoforge.mods);
  store.manifests.neoforge.updatedAt = now;
  saveStore(store);

  const added = store.manifests.hybrid.mods.find((m) => m.fileName === safeName);
  res.status(201).json({
    ok: true,
    detected,
    mod: added ? (({ sourcePath: _sp, ...pub }) => pub)(added) : null,
  });
});

app.delete('/api/distribution/mods/:modId', requireAdmin, (req: Request, res: Response) => {
  const modId = String(req.params.modId);
  const store = getStore();
  const target = store.manifests.hybrid.mods.find((m) => m.id === modId && m.uploaded);
  if (!target) {
    res.status(404).json({ error: '未找到可删除的上传模组' });
    return;
  }
  if (fs.existsSync(target.sourcePath)) {
    fs.unlinkSync(target.sourcePath);
  }
  const now = new Date().toISOString();
  store.manifests.hybrid.mods = scanHybridMods(store.manifests.hybrid.mods);
  store.manifests.hybrid.updatedAt = now;
  store.manifests.fabric.mods = scanLoaderMods('fabric', store.manifests.fabric.mods);
  store.manifests.fabric.updatedAt = now;
  store.manifests.neoforge.mods = scanLoaderMods('neoforge', store.manifests.neoforge.mods);
  store.manifests.neoforge.updatedAt = now;
  saveStore(store);
  res.json({ ok: true, deleted: modId, fileName: target.fileName });
});

app.post('/api/distribution/mods/toggle', requireAdmin, (req: Request, res: Response) => {
  const { loader, modId, enabled } = req.body ?? {};
  if (!isLoaderType(loader)) {
    res.status(400).json({ error: '非法 loader，仅支持 hybrid / neoforge / fabric' });
    return;
  }
  const store = getStore();
  const mod = store.manifests[loader].mods.find((m) => m.id === modId);
  if (!mod) {
    res.status(404).json({ error: '未找到指定模组条目' });
    return;
  }
  if (mod.required) {
    res.status(400).json({ error: '核心运行时模组不可停用分发' });
    return;
  }
  if (typeof enabled !== 'boolean') {
    res.status(400).json({ error: 'enabled 必须为布尔值' });
    return;
  }
  mod.enabled = enabled;
  store.manifests[loader].updatedAt = new Date().toISOString();
  saveStore(store);
  res.json({ ok: true, modId, enabled: mod.enabled });
});

app.get('/api/distribution/files/:filename', (req: Request, res: Response) => {
  const fileName = path.basename(String(req.params.filename));
  const store = getStore();
  const all = [
    ...store.manifests.hybrid.mods,
    ...store.manifests.fabric.mods,
    ...store.manifests.neoforge.mods,
  ];
  const entry = all.find((m) => m.fileName === fileName);
  if (!entry || !fs.existsSync(entry.sourcePath)) {
    res.status(404).json({ error: '文件不存在或尚未编译' });
    return;
  }
  res.download(entry.sourcePath, entry.fileName, { dotfiles: 'allow' });
});

// Serve built frontend when present
const clientDist = path.resolve(process.cwd(), '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'), { dotfiles: 'allow' });
  });
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws/console' });

function broadcastConsole(entry: { ts: string; level: string; message: string }) {
  const raw = JSON.stringify({ type: 'log', payload: entry });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(raw);
    }
  }
}

wss.on('connection', async (ws, req) => {
  const origin = req.headers.origin;
  if (origin && !allowedOrigins.includes(origin)) {
    ws.close(1008, 'Origin not allowed');
    return;
  }
  let token = extractBearerToken(req);
  if (!token) {
    try {
      const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
      token = parsedUrl.searchParams.get('token') || '';
    } catch {
      token = '';
    }
  }
  if (!token || !isAdminToken(token)) {
    ws.close(1008, 'Admin token required');
    return;
  }

  const [liveLogs, liveStatus] = await Promise.all([
    bridgeFetch('/api/logs'),
    bridgeFetch('/api/status'),
  ]);
  const snapshotLogs =
    liveLogs.ok && Array.isArray(liveLogs.data?.logs)
      ? liveLogs.data.logs.slice(-60)
      : demoLogs.slice(-60);
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'snapshot', payload: snapshotLogs }));
  }
  if (liveStatus.ok && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'status', payload: { ...liveStatus.data, demoMode: false } }));
  }
});

// Periodic telemetry tick broadcast & pending personalization sync retry
let telemetryTickRunning = false;
setInterval(async () => {
  if (telemetryTickRunning) return;
  telemetryTickRunning = true;
  try {
    await syncPendingPersonalizationIfNeeded();
    if (wss.clients.size === 0) return;
    const live = await bridgeFetch('/api/status');
    const status = live.ok ? { ...live.data, demoMode: false } : getDemoStatus();
    const raw = JSON.stringify({ type: 'status', payload: status });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(raw);
      }
    }
  } finally {
    telemetryTickRunning = false;
  }
}, 2500);

function shutdownFlush(): void {
  try {
    flushStoreSync();
  } catch (err) {
    console.error('[VoxelHaven Store] flush on shutdown failed:', err);
  }
}
process.on('exit', shutdownFlush);
process.once('SIGINT', () => {
  shutdownFlush();
  process.exit(0);
});
process.once('SIGTERM', () => {
  shutdownFlush();
  process.exit(0);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[VoxelHaven Web Panel] listening on http://127.0.0.1:${PORT}`);
  console.log(`[Yggdrasil API] http://127.0.0.1:${PORT}/api/yggdrasil`);
});
