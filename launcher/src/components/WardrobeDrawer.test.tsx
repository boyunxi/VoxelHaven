import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthProfile } from '../tauriApi';

vi.mock('../tauriApi', () => ({
  uploadPlayerSkin: vi.fn(),
  setPlayerSkinModel: vi.fn(),
  resetPlayerSkin: vi.fn(),
}));

import WardrobeDrawer from './WardrobeDrawer';
import * as tauriApi from '../tauriApi';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const baseProfile: AuthProfile = {
  mode: 'yggdrasil',
  username: 'vh_abc12345',
  uuid: '9b2f5a107c4e4b3a8e21102030405060',
  accessToken: '***SET***',
  displayName: '星辰旅人',
  title: '初来乍到',
  starCoins: 120,
  ownedCosmetics: [],
  skinUrl: '/textures/sample.png',
  capeUrl: '/textures/cape.png',
  skinModel: 'default',
};

describe('WardrobeDrawer', () => {
  it('toggles facing between front and back', () => {
    render(
      <WardrobeDrawer
        profile={baseProfile}
        panelUrl="http://127.0.0.1:3800"
        onProfileUpdate={() => {}}
        onOpenShop={() => {}}
        onClose={() => {}}
      />,
    );

    expect(screen.getByText(/正面视图/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /翻转正\/背面/ }));
    expect(screen.getByText(/背面视图/)).toBeTruthy();
  });

  it('switches skin model via API and propagates updated profile', async () => {
    const updated: AuthProfile = { ...baseProfile, skinModel: 'slim' };
    vi.mocked(tauriApi.setPlayerSkinModel).mockResolvedValueOnce(updated);
    const onUpdate = vi.fn();

    render(
      <WardrobeDrawer
        profile={baseProfile}
        panelUrl="http://127.0.0.1:3800"
        onProfileUpdate={onUpdate}
        onOpenShop={() => {}}
        onClose={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /纤细 \(Alex/ }));
    await waitFor(() => {
      expect(tauriApi.setPlayerSkinModel).toHaveBeenCalledWith('slim');
      expect(onUpdate).toHaveBeenCalledWith(updated);
    });
    expect(screen.getByText(/已切换为 纤细模型/)).toBeTruthy();
  });

  it('resets skin and triggers shop navigation callback', async () => {
    const resetted: AuthProfile = { ...baseProfile, skinUrl: null };
    vi.mocked(tauriApi.resetPlayerSkin).mockResolvedValueOnce(resetted);
    const onUpdate = vi.fn();
    const onOpenShop = vi.fn();

    render(
      <WardrobeDrawer
        profile={baseProfile}
        panelUrl="http://127.0.0.1:3800"
        onProfileUpdate={onUpdate}
        onOpenShop={onOpenShop}
        onClose={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /恢复默认/ }));
    await waitFor(() => {
      expect(tauriApi.resetPlayerSkin).toHaveBeenCalledTimes(1);
      expect(onUpdate).toHaveBeenCalledWith(resetted);
    });
    fireEvent.click(screen.getByRole('button', { name: /前往商城/ }));
    expect(onOpenShop).toHaveBeenCalledTimes(1);
  });
});
