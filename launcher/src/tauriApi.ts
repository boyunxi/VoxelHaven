import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export interface AuthProfile {
  mode: 'offline' | 'yggdrasil';
  username: string;
  uuid: string;
  accessToken: string;
  yggdrasilUrl?: string;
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
  mods: ManifestMod[];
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
    serverAddress: '127.0.0.1:25565',
    theme: 'CLASSIC_OAK',
    javaPath: null,
    autoConnect: false,
    profile: {
      mode: 'offline',
      username: 'VoxelPlayer',
      uuid: '00000000000030008000000000000000',
      accessToken: '0',
    },
  };
}

export async function saveLauncherState(
  patch: Partial<LauncherState>,
): Promise<LauncherState> {
  if (isTauriRuntime()) {
    return invoke<LauncherState>('save_launcher_state', {
      panelUrl: patch.panelUrl,
      loader: patch.loader,
      memoryMb: patch.memoryMb,
      serverAddress: patch.serverAddress,
      theme: patch.theme,
      javaPath: patch.javaPath === undefined ? undefined : patch.javaPath,
      autoConnect: patch.autoConnect,
    });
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
  };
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
