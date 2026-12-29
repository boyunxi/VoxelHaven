import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(__dirname, '..');
export const PROJECT_ROOT = path.resolve(SERVER_ROOT, '..', '..');
export const DATA_DIR = path.join(SERVER_ROOT, 'data');
export const KEYS_DIR = path.join(DATA_DIR, 'keys');
export const TEXTURES_DIR = path.join(DATA_DIR, 'uploads', 'textures');
export const STORE_FILE = path.join(DATA_DIR, 'store.json');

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
  category: 'core' | 'module' | 'config';
  description: string;
}

export interface LoaderManifest {
  loader: 'fabric' | 'neoforge';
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
  manifests: Record<'fabric' | 'neoforge', LoaderManifest>;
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

export function scanLoaderMods(loader: 'fabric' | 'neoforge'): ModManifestItem[] {
  const libsDir = path.join(PROJECT_ROOT, 'mods', loader, 'build', 'libs');
  const items: ModManifestItem[] = [];
  if (fs.existsSync(libsDir)) {
    const files = fs
      .readdirSync(libsDir)
      .filter((f) => f.endsWith('.jar') && !f.endsWith('-sources.jar') && !f.endsWith('-dev.jar') && !f.endsWith('-javadoc.jar'));
    for (const fileName of files) {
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
        description: '包含复古像素主菜单、增强 HUD、传送界碑、星晶系统、内置桥接与 4 大可插拔功能模块',
      });
    }
  }
  return items;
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
    try {
      cachedStore = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as StoreState;
      return cachedStore;
    } catch {
      // Recreate if corrupted
    }
  }
  cachedStore = createInitialStore();
  saveStore(cachedStore);
  return cachedStore;
}

export function saveStore(store: StoreState): void {
  ensureDirs();
  fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), 'utf8');
  cachedStore = store;
}
