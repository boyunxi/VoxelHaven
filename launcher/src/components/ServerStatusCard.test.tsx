import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../tauriApi', () => ({
  pingServer: vi.fn(),
}));

import ServerStatusCard from './ServerStatusCard';
import * as tauriApi from '../tauriApi';
import type { ServerPingResult } from '../tauriApi';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('ServerStatusCard', () => {
  it('displays online MOTD, player count, and latency from SLP ping after debounce', async () => {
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

    await waitFor(
      () => {
        expect(screen.getByText('在线 7/40')).toBeTruthy();
      },
      { timeout: 1500 },
    );
    expect(screen.getByText('24 ms')).toBeTruthy();
    expect(screen.getByText('体素秘境 · 欢迎冒险者')).toBeTruthy();
    expect(screen.getByText('1.21.1')).toBeTruthy();
  });

  it('shows offline state and saves/selects server atomically via onAddAndSelectServer', async () => {
    vi.mocked(tauriApi.pingServer).mockResolvedValue({
      address: 'offline.local:25565',
      online: false,
      samplePlayers: [],
      error: 'connection refused',
    });
    const onSelect = vi.fn();
    const onSave = vi.fn();
    const onAddAndSelect = vi.fn();

    render(
      <ServerStatusCard
        activeAddress="offline.local:25565"
        defaultAddress="main.local:25565"
        savedServers={[{ id: 's1', name: '二服', address: 'srv2.local:25565' }]}
        onSelectAddress={onSelect}
        onUpdateSavedServers={onSave}
        onAddAndSelectServer={onAddAndSelect}
      />,
    );

    await waitFor(
      () => {
        expect(screen.getByText(/离线 · connection refused/)).toBeTruthy();
      },
      { timeout: 1500 },
    );

    fireEvent.click(screen.getByRole('button', { name: '二服' }));
    expect(onSelect).toHaveBeenCalledWith('srv2.local:25565');

    fireEvent.click(screen.getByRole('button', { name: /收藏/ }));
    fireEvent.change(screen.getByPlaceholderText(/名称/), { target: { value: '创造服' } });
    fireEvent.change(screen.getByPlaceholderText(/地址:端口/), {
      target: { value: 'creative.local:25570' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(onAddAndSelect).toHaveBeenCalledTimes(1);
    expect(onAddAndSelect.mock.calls[0][0]).toHaveLength(2);
    expect(onAddAndSelect.mock.calls[0][1]).toBe('creative.local:25570');
    expect(onSave).not.toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('debounces rapid address typing and only pings the final address', async () => {
    vi.useFakeTimers();
    vi.mocked(tauriApi.pingServer).mockResolvedValue({
      address: 'final.local:25565',
      online: true,
      latencyMs: 12,
      motd: '最终服',
      samplePlayers: [],
    });

    const { rerender } = render(
      <ServerStatusCard
        activeAddress="a.local:25565"
        savedServers={[]}
        onSelectAddress={() => {}}
        onUpdateSavedServers={() => {}}
      />,
    );

    act(() => {
      vi.advanceTimersByTime(200);
    });
    rerender(
      <ServerStatusCard
        activeAddress="ab.local:25565"
        savedServers={[]}
        onSelectAddress={() => {}}
        onUpdateSavedServers={() => {}}
      />,
    );
    act(() => {
      vi.advanceTimersByTime(200);
    });
    rerender(
      <ServerStatusCard
        activeAddress="final.local:25565"
        savedServers={[]}
        onSelectAddress={() => {}}
        onUpdateSavedServers={() => {}}
      />,
    );

    expect(tauriApi.pingServer).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
    });

    expect(tauriApi.pingServer).toHaveBeenCalledTimes(1);
    expect(tauriApi.pingServer).toHaveBeenCalledWith('final.local:25565');
    expect(screen.getByText('最终服')).toBeTruthy();
  });

  it('ignores stale slow ping responses so they never overwrite the active server', async () => {
    vi.useFakeTimers();
    const slowReq = createDeferred<ServerPingResult>();
    const fastReq = createDeferred<ServerPingResult>();

    vi.mocked(tauriApi.pingServer).mockImplementation((addr: string) => {
      if (addr === 'slow.local:25565') return slowReq.promise;
      return fastReq.promise;
    });

    const { rerender } = render(
      <ServerStatusCard
        activeAddress="slow.local:25565"
        savedServers={[]}
        onSelectAddress={() => {}}
        onUpdateSavedServers={() => {}}
      />,
    );

    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
    });
    expect(tauriApi.pingServer).toHaveBeenCalledWith('slow.local:25565');

    // Switch to fast server while slow request is still in-flight.
    rerender(
      <ServerStatusCard
        activeAddress="fast.local:25565"
        savedServers={[]}
        onSelectAddress={() => {}}
        onUpdateSavedServers={() => {}}
      />,
    );
    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
    });
    expect(tauriApi.pingServer).toHaveBeenCalledWith('fast.local:25565');

    // Fast server responds first.
    await act(async () => {
      fastReq.resolve({
        address: 'fast.local:25565',
        online: true,
        latencyMs: 15,
        motd: '快速服 MOTD',
        playersOnline: 9,
        playersMax: 20,
        samplePlayers: [],
      });
      await Promise.resolve();
    });
    expect(screen.getByText('快速服 MOTD')).toBeTruthy();
    expect(screen.getByText('15 ms')).toBeTruthy();

    // Now the stale slow response arrives and must be ignored.
    await act(async () => {
      slowReq.resolve({
        address: 'slow.local:25565',
        online: true,
        latencyMs: 999,
        motd: '旧服 MOTD',
        playersOnline: 1,
        playersMax: 10,
        samplePlayers: [],
      });
      await Promise.resolve();
    });
    expect(screen.getByText('快速服 MOTD')).toBeTruthy();
    expect(screen.queryByText('旧服 MOTD')).toBeNull();
    expect(screen.queryByText('999 ms')).toBeNull();
  });
});
