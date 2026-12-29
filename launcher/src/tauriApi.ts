import { invoke } from '@tauri-apps/api/core';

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
  profile: AuthProfile;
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
    profile: {
      mode: 'offline',
      username: 'VoxelPlayer',
      uuid: '00000000000030008000000000000000',
      accessToken: '0',
    },
  };
}

export async function saveLauncherState(patch: Partial<LauncherState>): Promise<LauncherState> {
  if (isTauriRuntime()) {
    return invoke<LauncherState>('save_launcher_state', {
      panelUrl: patch.panelUrl,
      loader: patch.loader,
      memoryMb: patch.memoryMb,
      serverAddress: patch.serverAddress,
      theme: patch.theme,
    });
  }
  const cur = await getLauncherState();
  return { ...cur, ...patch };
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

export async function syncAndPrepare(
  loader: LoaderKind,
  selectedOptionalIds?: string[],
): Promise<{ report: SyncReport; launchCommand: string; manifest: DistributionManifest }> {
  if (isTauriRuntime()) {
    return invoke('sync_and_prepare', { loader, selectedOptionalIds });
  }
  throw new Error('请在 Tauri 桌面客户端中执行本地模组 SHA-256 同步与启动');
}

export async function launchGame(
  loader: LoaderKind,
): Promise<{ pid: number; launchCommand: string }> {
  return invoke('launch_game', { loader });
}
