import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectModJar, type DetectedModLoader, type JarInspectionResult } from './jarInspect.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(__dirname, '..');
export const PROJECT_ROOT = path.resolve(SERVER_ROOT, '..', '..');
export const DATA_DIR = path.join(SERVER_ROOT, 'data');
export const KEYS_DIR = path.join(DATA_DIR, 'keys');
export const TEXTURES_DIR = path.join(DATA_DIR, 'uploads', 'textures');
export const MODS_UPLOAD_DIR = path.join(DATA_DIR, 'uploads', 'mods');
export const STORE_FILE = path.join(DATA_DIR, 'store.json');

export type LoaderType = 'hybrid' | 'fabric' | 'neoforge';

export interface AccountRecord {
  id: string;
  username: string;
  passwordHash: string;
  passwordSalt: string;
  uuid: string; // dashed UUID
  uuidNoDash: string;
  role: 'admin' | 'player';
  title: string;
  starCoins: number;
  skinHash?: string;
  skinModel?: 'default' | 'slim';
  capeHash?: string;
  createdAt: string;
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

export interface StoreState {
  bridgeUrl: string;
  bridgeToken: string;
  serverName: string;
  defaultServerAddress: string;
  skinDomains: string[];
  accounts: AccountRecord[];
  tokens: TokenRecord[];
  modulePolicy: Record<string, { name: string; description: string; enabled: boolean }>;
  manifests: Record<LoaderType, LoaderManifest>;
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const realSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, realSalt, 32).toString('hex');
  return { hash, salt: realSalt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const computed = crypto.scryptSync(password, salt, 32).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(computed, 'hex'), Buffer.from(hash, 'hex'));
}

export function computeSha256(filePath: string): { sha256: string; size: number } {
  const buf = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return { sha256, size: buf.byteLength };
}

export function ensureDirs(): void {
  fs.mkdirSync(KEYS_DIR, { recursive: true });
  fs.mkdirSync(TEXTURES_DIR, { recursive: true });
  fs.mkdirSync(MODS_UPLOAD_DIR, { recursive: true });
}

export function ensureRsaKeys(): { publicKey: string; privateKey: string } {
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
  return {
    publicKey: fs.readFileSync(pubPath, 'utf8'),
    privateKey: fs.readFileSync(privPath, 'utf8'),
  };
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
  { size: number; mtimeMs: number; sha256: string; info: JarInspectionResult }
>();

function uploadedModIdFromFileName(fileName: string): string {
  return `uploaded-${crypto.createHash('sha256').update(fileName).digest('hex').slice(0, 12)}`;
}

function inspectCachedUploadedJar(fullPath: string, fileName: string) {
  const stat = fs.statSync(fullPath);
  const cached = uploadedJarCache.get(fullPath);
  if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
    return cached;
  }
  const buf = fs.readFileSync(fullPath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const info = inspectModJar(buf, fileName);
  const entry = { size: stat.size, mtimeMs: stat.mtimeMs, sha256, info };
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
        passwordHash: adminPw.hash,
        passwordSalt: adminPw.salt,
        uuid: adminUuid,
        uuidNoDash: adminUuid.replaceAll('-', ''),
        role: 'admin',
        title: '秘境守护者',
        starCoins: 888,
        skinModel: 'default',
        createdAt: now,
      },
    ],
    tokens: [],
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

export function saveStore(store: StoreState): void {
  ensureDirs();
  const tmpFile = `${STORE_FILE}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, STORE_FILE);
  cachedStore = store;
}
