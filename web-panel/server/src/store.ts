import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectModJar, type DetectedModLoader, type JarInspectionResult } from './jarInspect.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(__dirname, '..');
export const PROJECT_ROOT = path.resolve(SERVER_ROOT, '..', '..');
export const DATA_DIR = process.env.VOXELHAVEN_DATA_DIR
  ? path.resolve(process.env.VOXELHAVEN_DATA_DIR)
  : path.join(SERVER_ROOT, 'data');
export const KEYS_DIR = path.join(DATA_DIR, 'keys');
export const TEXTURES_DIR = path.join(DATA_DIR, 'uploads', 'textures');
export const MODS_UPLOAD_DIR = path.join(DATA_DIR, 'uploads', 'mods');
export const EXTRAS_UPLOAD_DIR = path.join(DATA_DIR, 'uploads', 'extras');
export const STORE_FILE = path.join(DATA_DIR, 'store.json');

export type LoaderType = 'hybrid' | 'fabric' | 'neoforge';

export interface AccountRecord {
  id: string;
  username: string;
  displayName?: string;
  passwordHash: string;
  passwordSalt: string;
  uuid: string; // dashed UUID
  uuidNoDash: string;
  role: 'admin' | 'player';
  title: string;
  titleColor?: string;
  equippedTitleId?: string | null;
  starCoins: number;
  skinHash?: string;
  skinModel?: 'default' | 'slim';
  capeHash?: string;
  ownedCosmetics?: string[];
  equippedCapeId?: string | null;
  equippedTrailId?: string | null;
  version?: number;
  processedOpIds?: string[];
  createdAt: string;
}

export function findIdentityConflict(
  store: StoreState,
  candidate: string,
  excludeAccountId?: string,
): AccountRecord | undefined {
  const needle = candidate.trim().toLowerCase();
  if (!needle) return undefined;
  return store.accounts.find((a) => {
    if (excludeAccountId && a.id === excludeAccountId) return false;
    return (
      a.username.toLowerCase() === needle ||
      (a.displayName && a.displayName.toLowerCase() === needle)
    );
  });
}

export interface ServerPersonalizationConfig {
  welcomeTitle: string;
  welcomeSubtitle: string;
  tabHeader: string;
  tabFooter: string;
  chatFormatEnabled: boolean;
  dailyCheckinBaseCoins: number;
  nickChangeCostCoins: number;
  excludedClientMods: string[];
}

export function defaultPersonalization(): ServerPersonalizationConfig {
  return {
    welcomeTitle: '§6✦ 体素秘境 VoxelHaven',
    welcomeSubtitle: '§7欢迎回来，§e{name} §7· 当前星币 §6{coins}',
    tabHeader: '§6✦ §lVoxelHaven · 体素秘境 §6✦\n§7玩家: §e{name} §7| 星币: §6{coins}',
    tabFooter: '§7在线: §a{online}/{max} §7| TPS: §b{tps} §7| 输入 §e/vh shop §7打开商城',
    chatFormatEnabled: true,
    dailyCheckinBaseCoins: 30,
    nickChangeCostCoins: 0,
    excludedClientMods: [],
  };
}

export function validateChineseDisplayName(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const clean = raw.trim();
  if (!clean) {
    return { ok: false, error: '中文昵称不能为空' };
  }
  if (clean.length > 16) {
    return { ok: false, error: '昵称长度需在 1–16 个字符之间' };
  }
  if (clean.includes('§') || /[\u0000-\u001f\u007f\s]/.test(clean)) {
    return { ok: false, error: '昵称不能包含空白字符、控制符或 § 格式符' };
  }
  if (!/^[\u4e00-\u9fa5\u3400-\u4dbfa-zA-Z0-9_\-·]+$/.test(clean)) {
    return { ok: false, error: '昵称仅支持中文、字母、数字、下划线、短横线或间隔号 ·' };
  }
  return { ok: true, value: clean };
}

export function deriveProtocolUsername(
  preferredUsername: string | undefined,
  displayName: string | undefined,
  existingUsernames: Set<string>,
): { ok: true; username: string } | { ok: false; error: string } {
  const pref = String(preferredUsername || '').trim();
  if (pref) {
    if (!/^[a-zA-Z0-9_]{3,16}$/.test(pref)) {
      return { ok: false, error: '英文游戏 ID 需为 3–16 位字母、数字或下划线（可留空仅填中文昵称）' };
    }
    if (existingUsernames.has(pref.toLowerCase())) {
      return { ok: false, error: '该英文游戏 ID 已被注册' };
    }
    return { ok: true, username: pref };
  }
  const seed = String(displayName || '').trim();
  if (!seed) {
    return { ok: false, error: '请至少填写中文昵称或英文游戏 ID' };
  }
  for (let salt = 0; salt < 100; salt++) {
    const hash = crypto
      .createHash('sha256')
      .update(salt === 0 ? seed : `${seed}:${salt}`)
      .digest('hex')
      .slice(0, 8);
    const candidate = `vh_${hash}`;
    if (!existingUsernames.has(candidate.toLowerCase())) {
      return { ok: true, username: candidate };
    }
  }
  return { ok: false, error: '生成协议 ID 失败，请手动指定英文游戏 ID' };
}

export function normalizeAccountDefaults(acc: AccountRecord): boolean {
  let dirty = false;
  if (!acc.displayName || !acc.displayName.trim()) {
    acc.displayName = acc.username;
    dirty = true;
  }
  if (!acc.titleColor) {
    acc.titleColor = 'b';
    dirty = true;
  }
  if (!Array.isArray(acc.ownedCosmetics)) {
    acc.ownedCosmetics = [];
    dirty = true;
  }
  if (acc.equippedCapeId === undefined) {
    acc.equippedCapeId = null;
    dirty = true;
  }
  if (acc.equippedTrailId === undefined) {
    acc.equippedTrailId = null;
    dirty = true;
  }
  if (acc.equippedTitleId === undefined) {
    acc.equippedTitleId = null;
    dirty = true;
  }
  if (typeof acc.version !== 'number' || !Number.isFinite(acc.version) || acc.version < 1) {
    acc.version = 1;
    dirty = true;
  }
  if (!Array.isArray(acc.processedOpIds)) {
    acc.processedOpIds = [];
    dirty = true;
  }
  return dirty;
}

export interface TokenRecord {
  accessToken: string;
  clientToken: string;
  accountId: string;
  uuidNoDash: string;
  createdAt: number;
  valid: boolean;
}

export interface ModManifestItem {
  id: string;
  name: string;
  fileName: string;
  sourcePath: string;
  version: string;
  size: number;
  sha256: string;
  required: boolean;
  enabled: boolean;
  category: 'runtime' | 'core' | 'module' | 'config';
  modLoader?: DetectedModLoader;
  uploaded?: boolean;
  description: string;
}

export interface LoaderManifest {
  loader: LoaderType;
  minecraftVersion: string;
  loaderVersion: string;
  manifestVersion: string;
  defaultServerAddress: string;
  updatedAt: string;
  mods: ModManifestItem[];
}

export interface ClientExtraFile {
  id: string;
  name: string;
  fileName: string;
  targetDir: 'resourcepacks' | 'config';
  sourcePath: string;
  size: number;
  sha256: string;
  required: boolean;
  enabled: boolean;
  overwriteExisting: boolean;
  description: string;
  uploadedAt: string;
}

export interface StoreState {
  bridgeUrl: string;
  bridgeToken: string;
  serverName: string;
  defaultServerAddress: string;
  skinDomains: string[];
  accounts: AccountRecord[];
  tokens: TokenRecord[];
  modulePolicy: Record<string, { name: string; description: string; enabled: boolean }>;
  personalization?: ServerPersonalizationConfig;
  personalizationPendingSync?: boolean;
  clientExtras?: ClientExtraFile[];
  manifests: Record<LoaderType, LoaderManifest>;
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const realSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, realSalt, 32).toString('hex');
  return { hash, salt: realSalt };
}

function deriveScryptAsync(password: string, salt: string, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, (err, derivedKey) => {
      if (err) {
        reject(err);
      } else {
        resolve(derivedKey);
      }
    });
  });
}

/** Async scrypt variant: password hashing no longer blocks the event loop under login bursts. */
export async function hashPasswordAsync(password: string, salt?: string): Promise<{ hash: string; salt: string }> {
  const realSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = await deriveScryptAsync(password, realSalt, 32);
  return { hash: derived.toString('hex'), salt: realSalt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const computed = crypto.scryptSync(password, salt, 32);
  const expected = Buffer.from(hash, 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

export async function verifyPasswordAsync(password: string, hash: string, salt: string): Promise<boolean> {
  const computed = await deriveScryptAsync(password, salt, 32);
  const expected = Buffer.from(hash, 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

function fileIdentity(stat: fs.BigIntStats): string {
  // inode/device/ctime catch replacements that preserve size + mtime (cp -p, backup restore, atomic deploy).
  return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
}

const fileShaCache = new Map<string, { signature: string; size: number; sha256: string }>();

export function computeSha256(filePath: string): { sha256: string; size: number } {
  const stat = fs.statSync(filePath, { bigint: true });
  const signature = fileIdentity(stat);
  const size = Number(stat.size);
  const cached = fileShaCache.get(filePath);
  if (cached && cached.signature === signature) {
    return { sha256: cached.sha256, size: cached.size };
  }
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(256 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  const sha256 = hash.digest('hex');
  fileShaCache.set(filePath, { signature, size, sha256 });
  return { sha256, size };
}

/** Drops cached hashes/inspection results for a path after an explicit overwrite. */
export function invalidateFileCaches(filePath: string): void {
  fileShaCache.delete(filePath);
  uploadedJarCache.delete(filePath);
}

export function ensureDirs(): void {
  fs.mkdirSync(KEYS_DIR, { recursive: true });
  fs.mkdirSync(TEXTURES_DIR, { recursive: true });
  fs.mkdirSync(MODS_UPLOAD_DIR, { recursive: true });
  fs.mkdirSync(EXTRAS_UPLOAD_DIR, { recursive: true });
}

let cachedRsaKeys: { publicKey: string; privateKey: string } | null = null;

export function ensureRsaKeys(): { publicKey: string; privateKey: string } {
  if (cachedRsaKeys) return cachedRsaKeys;
  ensureDirs();
  const pubPath = path.join(KEYS_DIR, 'public.pem');
  const privPath = path.join(KEYS_DIR, 'private.pem');
  if (!fs.existsSync(pubPath) || !fs.existsSync(privPath)) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 4096,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    fs.writeFileSync(pubPath, publicKey, 'utf8');
    fs.writeFileSync(privPath, privateKey, 'utf8');
  }
  cachedRsaKeys = {
    publicKey: fs.readFileSync(pubPath, 'utf8'),
    privateKey: fs.readFileSync(privPath, 'utf8'),
  };
  return cachedRsaKeys;
}

function listModJars(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter(
      (f) =>
        f.endsWith('.jar') &&
        !f.endsWith('-sources.jar') &&
        !f.endsWith('-dev.jar') &&
        !f.endsWith('-javadoc.jar'),
    )
    .sort();
}

const uploadedJarCache = new Map<
  string,
  { signature: string; size: number; sha256: string; info: JarInspectionResult }
>();

function uploadedModIdFromFileName(fileName: string): string {
  return `uploaded-${crypto.createHash('sha256').update(fileName).digest('hex').slice(0, 12)}`;
}

export function inspectCachedUploadedJar(fullPath: string, fileName: string) {
  const stat = fs.statSync(fullPath, { bigint: true });
  const signature = fileIdentity(stat);
  const cached = uploadedJarCache.get(fullPath);
  if (cached && cached.signature === signature) {
    return cached;
  }
  const buf = fs.readFileSync(fullPath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const info = inspectModJar(buf, fileName);
  const entry = { signature, size: Number(stat.size), sha256, info };
  uploadedJarCache.set(fullPath, entry);
  return entry;
}

function mergeEnabledState(fresh: ModManifestItem[], previous?: ModManifestItem[]): ModManifestItem[] {
  if (!previous?.length) return fresh;
  const prevMap = new Map(previous.map((m) => [m.id, m.enabled]));
  return fresh.map((item) =>
    !item.required && prevMap.has(item.id) ? { ...item, enabled: Boolean(prevMap.get(item.id)) } : item,
  );
}

export function scanLoaderMods(loader: 'fabric' | 'neoforge', previous?: ModManifestItem[]): ModManifestItem[] {
  const libsDir = path.join(PROJECT_ROOT, 'mods', loader, 'build', 'libs');
  const items: ModManifestItem[] = [];
  for (const fileName of listModJars(libsDir)) {
    const full = path.join(libsDir, fileName);
    const { sha256, size } = computeSha256(full);
    items.push({
      id: `voxelhaven-${loader}`,
      name: `VoxelHaven 核心定制模组 (${loader === 'fabric' ? 'Fabric' : 'NeoForge'})`,
      fileName,
      sourcePath: full,
      version: '1.0.0',
      size,
      sha256,
      required: true,
      enabled: true,
      category: 'core',
      modLoader: loader,
      uploaded: false,
      description: '包含复古像素主菜单、增强 HUD、传送界碑、星晶系统、内置桥接与 4 大可插拔功能模块',
    });
  }

  // Include compatible uploaded mods
  for (const fileName of listModJars(MODS_UPLOAD_DIR)) {
    const full = path.join(MODS_UPLOAD_DIR, fileName);
    const { size, sha256, info } = inspectCachedUploadedJar(full, fileName);
    if (info.modLoader !== loader && info.modLoader !== 'dual') continue;
    const modId = info.modId || path.basename(fileName, '.jar');
    items.push({
      id: uploadedModIdFromFileName(fileName),
      name: info.name || modId,
      fileName,
      sourcePath: full,
      version: info.version || '1.0.0',
      size,
      sha256,
      required: false,
      enabled: true,
      category: 'module',
      modLoader: info.modLoader,
      uploaded: true,
      description: info.description || `管理员上传的 ${info.modLoader.toUpperCase()} 模组`,
    });
  }

  return mergeEnabledState(items, previous);
}

export function scanHybridMods(previous?: ModManifestItem[]): ModManifestItem[] {
  const items: ModManifestItem[] = [];

  // 1. Sinytra Connector + Forgified Fabric API + ConnectorExtras runtime core
  const runtimeDir = path.join(PROJECT_ROOT, 'dist', 'hybrid-runtime');
  for (const fileName of listModJars(runtimeDir)) {
    const full = path.join(runtimeDir, fileName);
    const { sha256, size } = computeSha256(full);
    const lower = fileName.toLowerCase();
    let id = `hybrid-${path.basename(fileName, '.jar')}`;
    let name = fileName;
    let desc = 'Hybrid 双核运行时核心组件';
    if (lower.startsWith('connector-')) {
      id = 'sinytra-connector';
      name = 'Sinytra Connector 双核引擎';
      desc = '在 NeoForge 1.21.1 单实例内实时转译并加载 Fabric 模组';
    } else if (lower.startsWith('forgified-fabric-api-')) {
      id = 'forgified-fabric-api';
      name = 'Forgified Fabric API';
      desc = '为 Fabric 模组提供完整的 NeoForge 兼容 Fabric API 层';
    } else if (lower.startsWith('connectorextras-')) {
      id = 'connector-extras';
      name = 'Connector Extras';
      desc = '跨生态兼容桥接增强组件';
    }
    items.push({
      id,
      name,
      fileName,
      sourcePath: full,
      version: '1.21.1',
      size,
      sha256,
      required: true,
      enabled: true,
      category: 'runtime',
      modLoader: 'hybrid-core',
      uploaded: false,
      description: desc,
    });
  }

  // 2. Native NeoForge VoxelHaven core mod
  const nfLibs = path.join(PROJECT_ROOT, 'mods', 'neoforge', 'build', 'libs');
  for (const fileName of listModJars(nfLibs)) {
    const full = path.join(nfLibs, fileName);
    const { sha256, size } = computeSha256(full);
    items.push({
      id: 'voxelhaven-neoforge',
      name: 'VoxelHaven 核心定制模组 (NeoForge)',
      fileName,
      sourcePath: full,
      version: '1.0.0',
      size,
      sha256,
      required: true,
      enabled: true,
      category: 'core',
      modLoader: 'neoforge',
      uploaded: false,
      description: '原生 NeoForge 主模组（UI、HUD、传送界碑、内置桥接与 4 大模块）',
    });
  }

  // 3. Built-in pure Fabric probe mod proving dual-loader execution
  const probeLibs = path.join(PROJECT_ROOT, 'mods', 'fabric-probe', 'build', 'libs');
  for (const fileName of listModJars(probeLibs)) {
    const full = path.join(probeLibs, fileName);
    const { sha256, size } = computeSha256(full);
    items.push({
      id: 'voxelhaven-fabric-probe',
      name: 'VoxelHaven Fabric 探针模组 (纯 Fabric)',
      fileName,
      sourcePath: full,
      version: '1.0.0',
      size,
      sha256,
      required: false,
      enabled: true,
      category: 'module',
      modLoader: 'fabric',
      uploaded: false,
      description: '纯 Fabric 1.21.1 模组，与 NeoForge 主模组同进程运行并注册 /vhfabric',
    });
  }

  // 4. User-uploaded NeoForge / Fabric / Dual mods
  for (const fileName of listModJars(MODS_UPLOAD_DIR)) {
    const full = path.join(MODS_UPLOAD_DIR, fileName);
    const { size, sha256, info } = inspectCachedUploadedJar(full, fileName);
    const modId = info.modId || path.basename(fileName, '.jar');
    items.push({
      id: uploadedModIdFromFileName(fileName),
      name: info.name || modId,
      fileName,
      sourcePath: full,
      version: info.version || '1.0.0',
      size,
      sha256,
      required: false,
      enabled: true,
      category: 'module',
      modLoader: info.modLoader,
      uploaded: true,
      description: info.description || `管理员上传的 ${info.modLoader.toUpperCase()} 模组`,
    });
  }

  return mergeEnabledState(items, previous);
}

function createHybridManifest(defaultServerAddress: string, now: string, previous?: ModManifestItem[]): LoaderManifest {
  return {
    loader: 'hybrid',
    minecraftVersion: '1.21.1',
    loaderVersion: 'NeoForge 21.1.269 + Connector 2.0.0-beta.17',
    manifestVersion: '1.1.0',
    defaultServerAddress,
    updatedAt: now,
    mods: scanHybridMods(previous),
  };
}

function createInitialStore(): StoreState {
  const adminPw = hashPassword('voxelhaven123');
  const adminUuid = '9b2f5a10-7c4e-4b3a-8e21-102030405060';
  const now = new Date().toISOString();
  return {
    bridgeUrl: 'http://127.0.0.1:25580',
    bridgeToken: 'vh_demo_local_token',
    serverName: 'VoxelHaven 体素秘境',
    defaultServerAddress: '127.0.0.1:25565',
    skinDomains: ['127.0.0.1', 'localhost'],
    accounts: [
      {
        id: crypto.randomUUID(),
        username: 'SteveAdmin',
        displayName: '秘境管理员',
        passwordHash: adminPw.hash,
        passwordSalt: adminPw.salt,
        uuid: adminUuid,
        uuidNoDash: adminUuid.replaceAll('-', ''),
        role: 'admin',
        title: '秘境守护者',
        titleColor: '6',
        starCoins: 888,
        skinModel: 'default',
        ownedCosmetics: [],
        equippedCapeId: null,
        equippedTrailId: null,
        createdAt: now,
      },
    ],
    tokens: [],
    personalization: defaultPersonalization(),
    clientExtras: [],
    modulePolicy: {
      vein_miner: {
        name: '连锁采集 / 快速砍树',
        description: '潜行挖掘矿石或原木时自动连锁开采相连方块',
        enabled: true,
      },
      death_grave: {
        name: '死亡墓碑守护',
        description: '死亡时自动封存背包物品，复活后 /vh grave 安全取回',
        enabled: true,
      },
      quick_tools: {
        name: '一键整理与随身工具',
        description: 'R 一键整理背包，G 打开随身工作台或末影箱',
        enabled: true,
      },
      pixel_ambience: {
        name: '像素血条与沉浸提示',
        description: '准星生物像素血条、工具低耐久警示与昼夜提示',
        enabled: true,
      },
      example_template: {
        name: '自定义扩展示例模板',
        description: '跨加载器模块开发示例（默认关闭）',
        enabled: false,
      },
    },
    manifests: {
      hybrid: createHybridManifest('127.0.0.1:25565', now),
      fabric: {
        loader: 'fabric',
        minecraftVersion: '1.21.1',
        loaderVersion: '0.20.1',
        manifestVersion: '1.0.0',
        defaultServerAddress: '127.0.0.1:25565',
        updatedAt: now,
        mods: scanLoaderMods('fabric'),
      },
      neoforge: {
        loader: 'neoforge',
        minecraftVersion: '1.21.1',
        loaderVersion: '21.1.269',
        manifestVersion: '1.0.0',
        defaultServerAddress: '127.0.0.1:25565',
        updatedAt: now,
        mods: scanLoaderMods('neoforge'),
      },
    },
  };
}

let cachedStore: StoreState | null = null;

interface StoreLookupIndex {
  byId: Map<string, AccountRecord>;
  byUuidNoDash: Map<string, AccountRecord>;
  byUsername: Map<string, AccountRecord>;
  byLowerIdentity: Map<string, AccountRecord>;
  tokensByValue: Map<string, { token: TokenRecord; account: AccountRecord }>;
}

let lookupIndex: StoreLookupIndex | null = null;
let lookupIndexSrc: StoreState | null = null;

export function getStore(): StoreState {
  if (cachedStore) return cachedStore;
  ensureDirs();
  if (fs.existsSync(STORE_FILE)) {
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    let parsed: StoreState;
    try {
      parsed = JSON.parse(raw) as StoreState;
    } catch (err) {
      const backup = `${STORE_FILE}.corrupt.${Date.now()}.bak`;
      fs.copyFileSync(STORE_FILE, backup);
      throw new Error(`store.json 解析失败，已备份至 ${backup}（未重置账号密码）: ${String(err)}`);
    }
    let dirty = false;
    if (!parsed.manifests.hybrid) {
      parsed.manifests.hybrid = createHybridManifest(
        parsed.defaultServerAddress || '127.0.0.1:25565',
        new Date().toISOString(),
      );
      dirty = true;
    }
    if (!parsed.personalization) {
      parsed.personalization = defaultPersonalization();
      dirty = true;
    } else {
      const defaults = defaultPersonalization();
      parsed.personalization = { ...defaults, ...parsed.personalization };
      if (!Array.isArray(parsed.personalization.excludedClientMods)) {
        parsed.personalization.excludedClientMods = [];
        dirty = true;
      }
    }
    if (!Array.isArray(parsed.clientExtras)) {
      parsed.clientExtras = [];
      dirty = true;
    }
    for (const acc of parsed.accounts) {
      if (normalizeAccountDefaults(acc)) {
        dirty = true;
      }
    }
    if (dirty) {
      saveStore(parsed);
    } else {
      cachedStore = parsed;
    }
    return cachedStore!;
  }
  cachedStore = createInitialStore();
  saveStore(cachedStore);
  return cachedStore;
}

let storeSaveHandle: NodeJS.Immediate | null = null;
let storeRetryTimer: NodeJS.Timeout | null = null;
let storeDirty = false;
let storeRetryAttempt = 0;
let storeLastError: string | null = null;
let storeLastSuccessAt: string | null = null;
const STORE_RETRY_BASE_MS = 250;
const STORE_RETRY_MAX_MS = 5000;

export interface StorePersistenceStatus {
  dirty: boolean;
  persisted: boolean;
  pendingWrite: boolean;
  retryAttempt: number;
  retryScheduled: boolean;
  lastError: string | null;
  lastSuccessAt: string | null;
}

export function getStorePersistenceStatus(): StorePersistenceStatus {
  return {
    dirty: storeDirty,
    persisted: !storeDirty,
    pendingWrite: storeDirty && (storeSaveHandle !== null || storeRetryTimer !== null),
    retryAttempt: storeRetryAttempt,
    retryScheduled: storeRetryTimer !== null,
    lastError: storeLastError,
    lastSuccessAt: storeLastSuccessAt,
  };
}

/**
 * Coalesces bursts of mutations into a single compact JSON write per event-loop turn and
 * swaps the file atomically. Failed writes stay dirty and retry with exponential backoff while
 * the failure is surfaced via getStorePersistenceStatus()/logs.
 */
export function saveStore(store: StoreState): void {
  cachedStore = store;
  lookupIndex = null;
  lookupIndexSrc = null;
  storeDirty = true;
  if (storeSaveHandle === null && storeRetryTimer === null) {
    storeSaveHandle = setImmediate(() => {
      storeSaveHandle = null;
      writeStoreFile();
    });
  }
}

function scheduleStoreRetry(): void {
  if (storeRetryTimer !== null) return;
  storeRetryAttempt += 1;
  const delayMs = Math.min(STORE_RETRY_MAX_MS, STORE_RETRY_BASE_MS * 2 ** Math.min(storeRetryAttempt - 1, 20));
  storeRetryTimer = setTimeout(() => {
    storeRetryTimer = null;
    if (storeDirty) {
      writeStoreFile();
    }
  }, delayMs);
  storeRetryTimer.unref?.();
}

function writeStoreFile(): void {
  if (!cachedStore || !storeDirty) return;
  const tmpFile = `${STORE_FILE}.tmp.${process.pid}.${Date.now()}`;
  try {
    ensureDirs();
    fs.writeFileSync(tmpFile, JSON.stringify(cachedStore), 'utf8');
    fs.renameSync(tmpFile, STORE_FILE);
    storeDirty = false;
    storeRetryAttempt = 0;
    storeLastError = null;
    storeLastSuccessAt = new Date().toISOString();
  } catch (err) {
    storeDirty = true;
    storeLastError = err instanceof Error ? err.message : String(err);
    console.error(`[VoxelHaven Store] Failed to persist store.json (retry #${storeRetryAttempt + 1}):`, storeLastError);
    try {
      fs.unlinkSync(tmpFile);
    } catch {
      /* ignore cleanup errors */
    }
    scheduleStoreRetry();
  }
}

/** Flush any pending coalesced write synchronously (graceful shutdown). */
export function flushStoreSync(): void {
  if (storeSaveHandle !== null) {
    clearImmediate(storeSaveHandle);
    storeSaveHandle = null;
  }
  if (storeRetryTimer !== null) {
    clearTimeout(storeRetryTimer);
    storeRetryTimer = null;
  }
  if (storeDirty && cachedStore) {
    writeStoreFile();
  }
}

function getLookupIndex(): StoreLookupIndex {
  const store = getStore();
  if (lookupIndex && lookupIndexSrc === store) {
    return lookupIndex;
  }
  const byId = new Map<string, AccountRecord>();
  const byUuidNoDash = new Map<string, AccountRecord>();
  const byUsername = new Map<string, AccountRecord>();
  const byLowerIdentity = new Map<string, AccountRecord>();
  for (const acc of store.accounts) {
    if (!byId.has(acc.id)) byId.set(acc.id, acc);
    const uuidKey = acc.uuidNoDash.toLowerCase();
    if (!byUuidNoDash.has(uuidKey)) byUuidNoDash.set(uuidKey, acc);
    const usernameKey = acc.username.toLowerCase();
    if (!byUsername.has(usernameKey)) byUsername.set(usernameKey, acc);
    if (!byLowerIdentity.has(usernameKey)) byLowerIdentity.set(usernameKey, acc);
    if (acc.displayName) {
      const displayKey = acc.displayName.toLowerCase();
      if (!byLowerIdentity.has(displayKey)) byLowerIdentity.set(displayKey, acc);
    }
  }
  const tokensByValue = new Map<string, { token: TokenRecord; account: AccountRecord }>();
  for (const token of store.tokens) {
    const existing = tokensByValue.get(token.accessToken);
    // Preserve Array.find semantics: prefer the first valid token for a value.
    if (existing && (existing.token.valid || !token.valid)) continue;
    const account = byId.get(token.accountId);
    if (account) tokensByValue.set(token.accessToken, { token, account });
  }
  lookupIndex = { byId, byUuidNoDash, byUsername, byLowerIdentity, tokensByValue };
  lookupIndexSrc = store;
  return lookupIndex;
}

export function findAccountById(id: string): AccountRecord | undefined {
  return id ? getLookupIndex().byId.get(id) : undefined;
}

export function findAccountByUsername(username: string): AccountRecord | undefined {
  const needle = String(username || '').trim().toLowerCase();
  if (!needle) return undefined;
  return getLookupIndex().byUsername.get(needle);
}

export function findAccountByUuidNoDash(rawUuid: string): AccountRecord | undefined {
  if (!rawUuid) return undefined;
  return getLookupIndex().byUuidNoDash.get(rawUuid.replaceAll('-', '').toLowerCase());
}

/** O(1) lookup by username or Chinese displayName (case-insensitive). */
export function findAccountByIdentity(identifier: string): AccountRecord | undefined {
  const needle = String(identifier || '').trim().toLowerCase();
  if (!needle) return undefined;
  return getLookupIndex().byLowerIdentity.get(needle);
}

/** Returns the valid token + owning account for a Bearer/Yggdrasil accessToken. */
export function findAccountByAuthToken(token: string): { token: TokenRecord; account: AccountRecord } | undefined {
  if (!token) return undefined;
  const entry = getLookupIndex().tokensByValue.get(token);
  if (!entry || !entry.token.valid) return undefined;
  return entry;
}

export function findTokenByAccessToken(accessToken: string, clientToken?: string): TokenRecord | undefined {
  if (!accessToken) return undefined;
  const entry = getLookupIndex().tokensByValue.get(accessToken);
  if (!entry) return undefined;
  if (clientToken && entry.token.clientToken !== clientToken) return undefined;
  return entry.token;
}

export function isAccessTokenValid(accessToken: string, clientToken?: string): boolean {
  if (!accessToken) return false;
  const entry = getLookupIndex().tokensByValue.get(accessToken);
  if (!entry || !entry.token.valid) return false;
  if (clientToken && entry.token.clientToken !== clientToken) return false;
  return true;
}
