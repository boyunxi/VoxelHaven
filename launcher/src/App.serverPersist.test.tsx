import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LauncherState } from './tauriApi';

let persistedState: LauncherState = {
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

const saveSpy = vi.fn(async (patch: Partial<LauncherState>) => {
  persistedState = {
    ...persistedState,
    ...patch,
  };
  return persistedState;
});

vi.mock('./tauriApi', () => ({
  isTauriRuntime: () => false,
  getLauncherState: vi.fn(async () => ({ ...persistedState })),
  saveLauncherState: (...args: [Partial<LauncherState>]) => saveSpy(...args),
  detectJavaRuntimes: vi.fn(async () => ({
    recommended: null,
    candidates: [],
    customPath: null,
    warning: null,
  })),
  fetchManifest: vi.fn(async () => ({
    loader: 'hybrid',
    minecraftVersion: '1.21.1',
    loaderVersion: '21.1.269',
    manifestVersion: '1.0.0',
    defaultServerAddress: 'main.local:25565',
    yggdrasilUrl: 'http://127.0.0.1:3800/api/yggdrasil',
    serverName: 'VoxelHaven',
    updatedAt: '2026-12-30T00:00:00Z',
    mods: [],
    extras: [],
  })),
  getGameLogs: vi.fn(async () => []),
  getGameStatus: vi.fn(async () => ({
    running: false,
    pid: null,
    loader: null,
    exitCode: null,
    message: '就绪',
  })),
  onBootstrapProgress: vi.fn(async () => () => {}),
  onGameLog: vi.fn(async () => () => {}),
  onGameState: vi.fn(async () => () => {}),
  pingServer: vi.fn(async (address: string) => ({
    address,
    online: false,
    samplePlayers: [],
    error: 'offline',
  })),
  loginAccount: vi.fn(),
  registerAccount: vi.fn(),
  refreshPlayerProfile: vi.fn(),
  updatePlayerProfile: vi.fn(),
  fetchShopCatalog: vi.fn(),
  buyCosmetic: vi.fn(),
  equipCosmetic: vi.fn(),
  prepareAndSync: vi.fn(),
  oneClickLaunch: vi.fn(),
  stopGame: vi.fn(),
  installJava21: vi.fn(),
  uploadPlayerSkin: vi.fn(),
  setPlayerSkinModel: vi.fn(),
  resetPlayerSkin: vi.fn(),
}));

import App from './App';

afterEach(() => {
  cleanup();
  saveSpy.mockClear();
  persistedState = {
    ...persistedState,
    serverAddress: '',
    savedServers: [],
  };
});

describe('App atomic server bookmark persistence', () => {
  it('saves both savedServers and serverAddress in a single patch and retains them after reload', async () => {
    const first = render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /收藏/ })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /收藏/ }));
    fireEvent.change(screen.getByPlaceholderText(/名称（如：二服生存）/), {
      target: { value: '生存二服' },
    });
    fireEvent.change(screen.getByPlaceholderText('地址:端口'), {
      target: { value: 'srv2.voxelhaven.gg:25570' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledTimes(1);
    });
    const patch = saveSpy.mock.calls[0][0];
    expect(patch.serverAddress).toBe('srv2.voxelhaven.gg:25570');
    expect(patch.savedServers).toHaveLength(1);
    expect(patch.savedServers?.[0].name).toBe('生存二服');
    expect(patch.savedServers?.[0].address).toBe('srv2.voxelhaven.gg:25570');

    // Simulate restarting the launcher by unmounting and mounting fresh.
    first.unmount();
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '生存二服' })).toBeTruthy();
      expect(screen.getByText('srv2.voxelhaven.gg:25570')).toBeTruthy();
    });
  });
});
