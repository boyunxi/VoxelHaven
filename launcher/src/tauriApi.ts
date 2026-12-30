import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export interface AuthProfile {
  mode: 'offline' | 'yggdrasil';
  username: string;
  uuid: string;
  accessToken: string;
  yggdrasilUrl?: string;
  displayName?: string | null;
  title?: string | null;
  titleColor?: string | null;
  equippedTitleId?: string | null;
  starCoins: number;
  nickChangeCostCoins?: number;
  ownedCosmetics: string[];
  equippedCapeId?: string | null;
  equippedTrailId?: string | null;
  skinUrl?: string | null;
  capeUrl?: string | null;
  skinModel?: 'default' | 'slim';
}

export interface SavedServer {
  id: string;
  name: string;
  address: string;
  loader?: string | null;
}

export interface JavaInstallResult {
  candidate: JavaCandidate;
  installDir: string;
  version: string;
  alreadyInstalled: boolean;
}

export interface ServerPingResult {
  address: string;
  online: boolean;
  latencyMs?: number | null;
  motd?: string | null;
  versionName?: string | null;
  protocol?: number | null;
  playersOnline?: number | null;
  playersMax?: number | null;
  samplePlayers: string[];
  favicon?: string | null;
  error?: string | null;
}

export interface ManifestExtra {
  id: string;
  name: string;
  fileName: string;
  targetDir: 'resourcepacks' | 'config' | string;
  size: number;
  sha256: string;
  required: boolean;
  enabled: boolean;
  overwriteExisting: boolean;
  description: string;
  downloadUrl: string;
}

export interface CosmeticItem {
  id: string;
  type: 'cape' | 'trail' | 'title';
  name: string;
  description: string;
  price: number;
  previewColor: string;
  accentColor: string;
  textureUrl?: string | null;
  particleKey?: string | null;
  titleText?: string | null;
  titleColor?: string | null;
}

export interface CosmeticsCatalog {
  capes: CosmeticItem[];
  trails: CosmeticItem[];
  titles: CosmeticItem[];
}

export type LoaderKind = 'hybrid' | 'fabric' | 'neoforge';

export interface LauncherState {
  panelUrl: string;
  loader: LoaderKind;
  memoryMb: number;
  serverAddress: string;
  theme: string;
  javaPath?: string | null;
  autoConnect: boolean;
  savedServers: SavedServer[];
  profile: AuthProfile;
}

export interface JavaCandidate {
  path: string;
  majorVersion: number;
  versionString: string;
  vendor: string;
  source: string;
  isRecommended: boolean;
}

export interface JavaDetectionReport {
  recommended: JavaCandidate | null;
  candidates: JavaCandidate[];
  customPath: string | null;
  warning: string | null;
}

export interface BootstrapProgress {
  stage: string;
  message: string;
  current: number;
  total: number;
  percent: number;
}

export interface GameLogEvent {
  id: number;
  timestamp: string;
  stream: 'stdout' | 'stderr' | 'system' | string;
  level: 'INFO' | 'WARN' | 'ERROR' | 'SYSTEM' | string;
  line: string;
}

export interface GameStateEvent {
  running: boolean;
  pid: number | null;
  loader: string | null;
  exitCode: number | null;
  message: string;
}

export interface RuntimeSummary {
  versionId: string;
  mainClass: string;
  classpathCount: number;
  modulePathCount: number;
  assetsTotal: number;
  assetsDownloaded: number;
  librariesDownloaded: number;
  authlibVersion: string | null;
  authlibCached: boolean;
  runtimeDir: string;
  javaExecutable: string;
}

export interface SyncReport {
  loader: string;
  instanceDir: string;
  modsDir: string;
  downloaded: string[];
  verified: string[];
  removed: string[];
  skippedOptional: string[];
  extrasDownloaded?: string[];
  extrasVerified?: string[];
  extrasSkipped?: string[];
  extrasRemoved?: string[];
  timestamp: string;
}

export interface ManifestMod {
  id: string;
  name: string;
  fileName: string;
  version: string;
  size: number;
  sha256: string;
  required: boolean;
  enabled: boolean;
  category?: 'runtime' | 'core' | 'module' | 'config';
  modLoader?: 'hybrid-core' | 'neoforge' | 'fabric' | 'dual' | 'unknown';
  source?: 'panel-builtin' | 'panel-upload' | 'server-live' | string;
  description: string;
  downloadUrl: string;
}

export interface DistributionManifest {
  loader: LoaderKind;
  minecraftVersion: string;
  loaderVersion: string;
  manifestVersion: string;
  defaultServerAddress: string;
  yggdrasilUrl: string;
  serverName: string;
  updatedAt: string;
  serverLiveOnline?: boolean;
  mods: ManifestMod[];
  extras?: ManifestExtra[];
}

export interface PrepareAndSyncResult {
  report: SyncReport;
  runtime: RuntimeSummary;
  launchCommand: string;
  manifest: DistributionManifest;
}

export interface LaunchResult {
  pid: number;
  launchCommand: string;
  runtime: RuntimeSummary;
  report: SyncReport;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function getLauncherState(): Promise<LauncherState> {
  if (isTauriRuntime()) {
    return invoke<LauncherState>('get_launcher_state');
  }
  return {
    panelUrl: 'http://127.0.0.1:3800',
    loader: 'hybrid',
    memoryMb: 4096,
    serverAddress: '',
    theme: 'CLASSIC_OAK',
    javaPath: null,
    autoConnect: true,
    savedServers: [],
    profile: {
      mode: 'offline',
      username: 'VoxelPlayer',
      uuid: '00000000000030008000000000000000',
      accessToken: '0',
      displayName: 'VoxelPlayer',
      title: '离线旅人',
      starCoins: 0,
      ownedCosmetics: [],
      skinModel: 'default',
    },
  };
}

export async function saveLauncherState(
  patch: Partial<LauncherState>,
): Promise<LauncherState> {
  if (isTauriRuntime()) {
    return invoke<LauncherState>('save_launcher_state', { patch });
  }
  const cur = await getLauncherState();
  return { ...cur, ...patch };
}

export async function detectJavaRuntimes(): Promise<JavaDetectionReport> {
  if (isTauriRuntime()) {
    return invoke<JavaDetectionReport>('detect_java_runtimes');
  }
  return {
    recommended: null,
    candidates: [],
    customPath: null,
    warning: '浏览器预览模式下不执行本地 Java 探测（请在 Tauri 客户端中运行）',
  };
}

export async function fetchManifest(loader: LoaderKind): Promise<DistributionManifest> {
  if (isTauriRuntime()) {
    return invoke<DistributionManifest>('fetch_manifest', { loader });
  }
  const res = await fetch(`/api/distribution/manifest/${loader}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function loginAccount(
  mode: 'offline' | 'yggdrasil',
  username: string,
  password: string,
): Promise<AuthProfile> {
  if (isTauriRuntime()) {
    return invoke<AuthProfile>('login_account', { mode, username, password });
  }
  return {
    mode,
    username,
    uuid: 'preview-uuid',
    accessToken: mode === 'yggdrasil' ? '***SET***' : '0',
    displayName: username,
    title: '预览旅人',
    starCoins: 100,
    ownedCosmetics: [],
  };
}

export async function registerAccount(
  username: string,
  displayName: string,
  password: string,
): Promise<AuthProfile> {
  if (isTauriRuntime()) {
    return invoke<AuthProfile>('register_account', {
      username: username.trim() || null,
      displayName: displayName.trim() || null,
      password,
    });
  }
  const res = await fetch('/api/accounts/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, displayName, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return {
    mode: 'yggdrasil',
    username: data.username,
    uuid: data.uuidNoDash,
    accessToken: '***SET***',
    displayName: data.displayName,
    title: data.title,
    starCoins: data.starCoins,
    ownedCosmetics: [],
  };
}

export async function refreshPlayerProfile(): Promise<AuthProfile> {
  if (isTauriRuntime()) {
    return invoke<AuthProfile>('refresh_player_profile');
  }
  throw new Error('请在 Tauri 客户端中刷新账号余额');
}

export async function updatePlayerProfile(
  displayName?: string,
  title?: string,
): Promise<AuthProfile> {
  if (isTauriRuntime()) {
    return invoke<AuthProfile>('update_player_profile', {
      displayName: displayName?.trim() || null,
      title: title?.trim() || null,
    });
  }
  throw new Error('请在 Tauri 客户端中修改资料');
}

export async function fetchShopCatalog(): Promise<CosmeticsCatalog> {
  if (isTauriRuntime()) {
    return invoke<CosmeticsCatalog>('fetch_shop_catalog');
  }
  const res = await fetch('/api/shop/catalog');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function buyCosmetic(
  itemId: string,
  autoEquip = true,
): Promise<AuthProfile> {
  if (isTauriRuntime()) {
    return invoke<AuthProfile>('buy_cosmetic', { itemId, autoEquip });
  }
  throw new Error('请在 Tauri 客户端中购买装扮');
}

export async function equipCosmetic(
  itemType: 'cape' | 'trail' | 'title',
  itemId: string | null,
): Promise<AuthProfile> {
  if (isTauriRuntime()) {
    return invoke<AuthProfile>('equip_cosmetic', { itemType, itemId });
  }
  throw new Error('请在 Tauri 客户端中装备装扮');
}

export async function installJava21(): Promise<JavaInstallResult> {
  if (isTauriRuntime()) {
    return invoke<JavaInstallResult>('install_java21');
  }
  throw new Error('请在 Tauri 桌面客户端中一键安装便携版 Java 21');
}

export async function pingServer(address: string): Promise<ServerPingResult> {
  if (isTauriRuntime()) {
    return invoke<ServerPingResult>('ping_server', { address });
  }
  return {
    address,
    online: false,
    samplePlayers: [],
    error: '浏览器预览模式下不执行 TCP SLP 测速（请在 Tauri 客户端中运行）',
  };
}

export async function uploadPlayerSkin(
  pngBase64: string,
  model: 'default' | 'slim',
): Promise<AuthProfile> {
  if (isTauriRuntime()) {
    return invoke<AuthProfile>('upload_player_skin', { pngBase64, model });
  }
  throw new Error('请在 Tauri 客户端中上传皮肤');
}

export async function setPlayerSkinModel(
  model: 'default' | 'slim',
): Promise<AuthProfile> {
  if (isTauriRuntime()) {
    return invoke<AuthProfile>('set_player_skin_model', { model });
  }
  throw new Error('请在 Tauri 客户端中切换皮肤模型');
}

export async function resetPlayerSkin(): Promise<AuthProfile> {
  if (isTauriRuntime()) {
    return invoke<AuthProfile>('reset_player_skin');
  }
  throw new Error('请在 Tauri 客户端中重置皮肤');
}

export async function prepareAndSync(
  loader: LoaderKind,
  selectedOptionalIds?: string[],
): Promise<PrepareAndSyncResult> {
  if (isTauriRuntime()) {
    return invoke<PrepareAndSyncResult>('prepare_and_sync', { loader, selectedOptionalIds });
  }
  throw new Error('请在 Tauri 桌面客户端中执行运行时准备与模组同步');
}

export async function oneClickLaunch(
  loader: LoaderKind,
  selectedOptionalIds?: string[],
): Promise<LaunchResult> {
  if (isTauriRuntime()) {
    return invoke<LaunchResult>('one_click_launch', { loader, selectedOptionalIds });
  }
  throw new Error('请在 Tauri 桌面客户端中一键启动游戏');
}

export async function stopGame(): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>('stop_game');
  }
  return false;
}

export async function getGameLogs(): Promise<GameLogEvent[]> {
  if (isTauriRuntime()) {
    return invoke<GameLogEvent[]>('get_game_logs');
  }
  return [];
}

export async function getGameStatus(): Promise<GameStateEvent> {
  if (isTauriRuntime()) {
    return invoke<GameStateEvent>('get_game_status');
  }
  return { running: false, pid: null, loader: null, exitCode: null, message: '预览模式' };
}

const noopUnlisten: UnlistenFn = () => {};

export async function onBootstrapProgress(
  cb: (payload: BootstrapProgress) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return noopUnlisten;
  return listen<BootstrapProgress>('launcher://progress', (event) => cb(event.payload));
}

export async function onGameLog(cb: (payload: GameLogEvent) => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return noopUnlisten;
  return listen<GameLogEvent>('launcher://game-log', (event) => cb(event.payload));
}

export async function onGameState(cb: (payload: GameStateEvent) => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return noopUnlisten;
  return listen<GameStateEvent>('launcher://game-state', (event) => cb(event.payload));
}
