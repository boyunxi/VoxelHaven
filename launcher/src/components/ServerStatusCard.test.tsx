import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../tauriApi', () => ({
  pingServer: vi.fn(),
}));

import ServerStatusCard from './ServerStatusCard';
import * as tauriApi from '../tauriApi';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ServerStatusCard', () => {
  it('displays online MOTD, player count, and latency from SLP ping', async () => {
    vi.mocked(tauriApi.pingServer).mockResolvedValueOnce({
      address: 'play.voxelhaven.gg:25565',
      online: true,
      latencyMs: 24,
      motd: '体素秘境 · 欢迎冒险者',
      versionName: '1.21.1',
      playersOnline: 7,
      playersMax: 40,
      samplePlayers: [],
    });

    render(
      <ServerStatusCard
        activeAddress=""
        defaultAddress="play.voxelhaven.gg:25565"
        savedServers={[]}
        onSelectAddress={() => {}}
        onUpdateSavedServers={() => {}}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('在线 7/40')).toBeTruthy();
    });
    expect(screen.getByText('24 ms')).toBeTruthy();
    expect(screen.getByText('体素秘境 · 欢迎冒险者')).toBeTruthy();
    expect(screen.getByText('1.21.1')).toBeTruthy();
  });

  it('shows offline state and supports adding/switching saved servers', async () => {
    vi.mocked(tauriApi.pingServer).mockResolvedValue({
      address: 'offline.local:25565',
      online: false,
      samplePlayers: [],
      error: 'connection refused',
    });
    const onSelect = vi.fn();
    const onSave = vi.fn();

    render(
      <ServerStatusCard
        activeAddress="offline.local:25565"
        defaultAddress="main.local:25565"
        savedServers={[{ id: 's1', name: '二服', address: 'srv2.local:25565' }]}
        onSelectAddress={onSelect}
        onUpdateSavedServers={onSave}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/离线 · connection refused/)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: '二服' }));
    expect(onSelect).toHaveBeenCalledWith('srv2.local:25565');

    fireEvent.click(screen.getByRole('button', { name: /收藏/ }));
    fireEvent.change(screen.getByPlaceholderText(/名称/), { target: { value: '创造服' } });
    fireEvent.change(screen.getByPlaceholderText(/地址:端口/), { target: { value: 'creative.local:25570' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toHaveLength(2);
    expect(onSelect).toHaveBeenCalledWith('creative.local:25570');
  });
});
