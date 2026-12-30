import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw, Server, Trash2 } from 'lucide-react';
import {
  pingServer,
  type SavedServer,
  type ServerPingResult,
} from '../tauriApi';

interface ServerStatusCardProps {
  activeAddress: string;
  defaultAddress?: string;
  savedServers: SavedServer[];
  onSelectAddress: (address: string) => void;
  onUpdateSavedServers: (servers: SavedServer[]) => void;
}

export default function ServerStatusCard({
  activeAddress,
  defaultAddress = '',
  savedServers,
  onSelectAddress,
  onUpdateSavedServers,
}: ServerStatusCardProps) {
  const effectiveAddress = (activeAddress.trim() || defaultAddress.trim());
  const [ping, setPing] = useState<ServerPingResult | null>(null);
  const [pinging, setPinging] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newAddr, setNewAddr] = useState('');

  const runPing = async (addr: string) => {
    if (!addr) {
      setPing(null);
      return;
    }
    setPinging(true);
    try {
      const res = await pingServer(addr);
      setPing(res);
    } catch (err) {
      setPing({
        address: addr,
        online: false,
        samplePlayers: [],
        error: String(err),
      });
    } finally {
      setPinging(false);
    }
  };

  useEffect(() => {
    if (effectiveAddress) {
      runPing(effectiveAddress);
    } else {
      setPing(null);
    }
  }, [effectiveAddress]);

  const handleAddServer = () => {
    const addr = newAddr.trim();
    if (!addr) return;
    const name = newName.trim() || addr;
    const key = addr.toLowerCase();
    const exists = savedServers.some((s) => s.address.toLowerCase() === key);
    if (!exists) {
      const next: SavedServer[] = [
        ...savedServers,
        { id: `srv-${Date.now()}`, name, address: addr },
      ];
      onUpdateSavedServers(next);
    }
    onSelectAddress(addr);
    setNewName('');
    setNewAddr('');
    setShowAdd(false);
  };

  const handleDeleteServer = (id: string) => {
    onUpdateSavedServers(savedServers.filter((s) => s.id !== id));
  };

  const statusColor = pinging
    ? '#fbbf24'
    : ping?.online
      ? '#53e08e'
      : '#ff6b6b';

  return (
    <div className="bg-black/25 border border-black p-2 space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="inline-block w-2 h-2 border border-black shrink-0"
            style={{ background: statusColor }}
          />
          <Server className="w-3 h-3 shrink-0" style={{ color: 'var(--muted)' }} />
          <span className="font-mono truncate">
            {effectiveAddress || '未配置服务器地址'}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={pinging || !effectiveAddress}
            onClick={() => runPing(effectiveAddress)}
            className="pixel-btn px-1.5 py-0.5 text-[10px] flex items-center gap-1"
            title="测速刷新"
          >
            <RefreshCw className={`w-2.5 h-2.5 ${pinging ? 'animate-spin' : ''}`} />
            测速
          </button>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="pixel-btn px-1.5 py-0.5 text-[10px] flex items-center gap-0.5"
            title="添加收藏服务器"
          >
            <Plus className="w-2.5 h-2.5" /> 收藏
          </button>
        </div>
      </div>

      {/* Live Status Details */}
      {ping && (
        <div className="text-[10.5px] leading-snug space-y-0.5">
          {ping.online ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                <span style={{ color: '#53e08e' }}>
                  在线 {ping.playersOnline ?? 0}/{ping.playersMax ?? '?'}
                </span>
                <span style={{ color: 'var(--accent)' }}>
                  {typeof ping.latencyMs === 'number' ? `${ping.latencyMs} ms` : '延迟未知'}
                </span>
                {ping.versionName && (
                  <span style={{ color: 'var(--muted)' }}>{ping.versionName}</span>
                )}
              </div>
              {ping.motd && (
                <div className="truncate opacity-80" title={ping.motd}>
                  {ping.motd}
                </div>
              )}
            </>
          ) : (
            <div className="truncate" style={{ color: '#ff8787' }} title={ping.error || '离线'}>
              {pinging ? '正在探测服务器状态...' : `离线 · ${ping.error || '无法连接'}`}
            </div>
          )}
        </div>
      )}

      {/* Multi-server quick switcher */}
      {(defaultAddress || savedServers.length > 0) && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {defaultAddress && (
            <button
              type="button"
              onClick={() => onSelectAddress('')}
              className={`px-1.5 py-0.5 text-[10px] font-mono ${
                !activeAddress.trim() ? 'pixel-btn-accent' : 'pixel-btn'
              }`}
              title={`默认服：${defaultAddress}`}
            >
              默认服
            </button>
          )}
          {savedServers.map((srv) => {
            const isActive =
              activeAddress.trim().toLowerCase() === srv.address.toLowerCase();
            return (
              <span
                key={srv.id}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] border border-black ${
                  isActive ? 'bg-[var(--accent)] text-black font-bold' : 'bg-black/35'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectAddress(srv.address)}
                  className="cursor-pointer truncate max-w-[110px]"
                  title={srv.address}
                >
                  {srv.name}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteServer(srv.id)}
                  className="opacity-65 hover:opacity-100 cursor-pointer"
                  aria-label={`删除 ${srv.name}`}
                >
                  <Trash2 className="w-2.5 h-2.5" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {/* Add Server Inline Form */}
      {showAdd && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-black/40">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="名称（如：二服生存）"
            className="w-28 px-1.5 py-1 text-[10.5px] bg-black/40 border border-black outline-none"
          />
          <input
            value={newAddr}
            onChange={(e) => setNewAddr(e.target.value)}
            placeholder="地址:端口"
            className="flex-1 min-w-[110px] px-1.5 py-1 text-[10.5px] font-mono bg-black/40 border border-black outline-none"
          />
          <button
            type="button"
            onClick={handleAddServer}
            className="pixel-btn-accent px-2 py-1 text-[10.5px]"
          >
            保存
          </button>
        </div>
      )}
    </div>
  );
}
