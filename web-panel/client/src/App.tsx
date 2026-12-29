import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Box,
  Compass,
  Copy,
  Package,
  RefreshCw,
  Send,
  Shield,
  Sliders,
  Terminal,
  Upload,
  Users,
} from 'lucide-react';
import { SkinPreview } from './SkinPreview';

type ThemeId = 'CLASSIC_OAK' | 'DEEPSLATE_NIGHT' | 'AMBER_FORGE' | 'EMERALD_VALE';
type TabId = 'dashboard' | 'players' | 'modules' | 'yggdrasil' | 'distribution';

const THEMES: Array<{ id: ThemeId; label: string; swatch: string }> = [
  { id: 'CLASSIC_OAK', label: '经典橡木', swatch: '#e8b94c' },
  { id: 'DEEPSLATE_NIGHT', label: '深板岩夜色', swatch: '#4ad7df' },
  { id: 'AMBER_FORGE', label: '琥珀锻炉', swatch: '#ff963e' },
  { id: 'EMERALD_VALE', label: '翡翠秘境', swatch: '#53e08e' },
];

interface ServerStatus {
  online: boolean;
  demoMode?: boolean;
  brand: string;
  loader: string;
  runtimeLabel?: string;
  hybridMode?: boolean;
  hybridEngine?: string;
  loadedNeoForgeMods?: string[];
  loadedFabricMods?: string[];
  minecraftVersion: string;
  modVersion: string;
  motd: string;
  tps: number;
  mspt: number;
  memoryUsedMb: number;
  memoryMaxMb: number;
  playersOnline: number;
  maxPlayers: number;
  activeModules: string[];
}

interface LogEntry {
  ts: string;
  level: string;
  message: string;
}

interface Account {
  id: string;
  username: string;
  uuid: string;
  uuidNoDash: string;
  role: string;
  title: string;
  starCoins: number;
  skinUrl: string | null;
  skinModel: 'default' | 'slim';
  capeUrl: string | null;
}

interface ModuleItem {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
}

interface ManifestMod {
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
  uploaded?: boolean;
  description: string;
  downloadUrl: string;
}

type LoaderChoice = 'hybrid' | 'neoforge' | 'fabric';

interface ManifestData {
  loader: LoaderChoice;
  minecraftVersion: string;
  loaderVersion: string;
  manifestVersion: string;
  defaultServerAddress: string;
  yggdrasilUrl: string;
  updatedAt: string;
  mods: ManifestMod[];
}

export default function App() {
  const [theme, setTheme] = useState<ThemeId>(
    () => (localStorage.getItem('vh_theme') as ThemeId) || 'CLASSIC_OAK',
  );
  const [tab, setTab] = useState<TabId>('dashboard');
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [tpsHistory, setTpsHistory] = useState<number[]>([20, 19.9, 19.8, 20, 19.9, 19.85]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [command, setCommand] = useState('');
  const [players, setPlayers] = useState<any[]>([]);
  const [waystones, setWaystones] = useState<any[]>([]);
  const [modules, setModules] = useState<ModuleItem[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [manifestLoader, setManifestLoader] = useState<LoaderChoice>('hybrid');
  const [manifest, setManifest] = useState<ManifestData | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Register account form
  const [regName, setRegName] = useState('');
  const [regPass, setRegPass] = useState('');
  const [regTitle, setRegTitle] = useState('秘境旅人');

  // Bridge config form
  const [bridgeUrl, setBridgeUrl] = useState('http://127.0.0.1:25580');
  const [bridgeToken, setBridgeToken] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('vh_theme', theme);
  }, [theme]);

  const loadAll = useCallback(async () => {
    const [st, lg, pl, ws, md, ac, cf] = await Promise.all([
      fetch('/api/bridge/status').then((r) => r.json()),
      fetch('/api/bridge/logs').then((r) => r.json()),
      fetch('/api/bridge/players').then((r) => r.json()),
      fetch('/api/bridge/waystones').then((r) => r.json()),
      fetch('/api/bridge/modules').then((r) => r.json()),
      fetch('/api/accounts').then((r) => r.json()),
      fetch('/api/bridge/config').then((r) => r.json()),
    ]);
    setStatus(st);
    setLogs(lg.logs || []);
    setPlayers(pl.players || []);
    setWaystones(ws.waystones || []);
    setModules(md.modules || []);
    setAccounts(ac.accounts || []);
    if (cf?.bridgeUrl) setBridgeUrl(cf.bridgeUrl);
  }, []);

  const loadManifest = useCallback(async (loader: LoaderChoice) => {
    const data = await fetch(`/api/distribution/manifest/${loader}`).then((r) => r.json());
    setManifest(data);
  }, []);

  useEffect(() => {
    loadAll();
    loadManifest(manifestLoader);
  }, [loadAll, loadManifest, manifestLoader]);

  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/console`);
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'snapshot') setLogs(msg.payload);
        if (msg.type === 'log') setLogs((prev) => [...prev.slice(-119), msg.payload]);
        if (msg.type === 'status') {
          setStatus(msg.payload);
          setTpsHistory((prev) => [...prev.slice(-23), msg.payload.tps]);
        }
      } catch {
        // ignore malformed packets
      }
    };
    return () => ws.close();
  }, []);

  const sendCommand = async (cmdToSend?: string) => {
    const val = (cmdToSend ?? command).trim();
    if (!val) return;
    await fetch('/api/bridge/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command: val }),
    });
    if (!cmdToSend) setCommand('');
  };

  const toggleModule = async (moduleId: string, enabled: boolean) => {
    const res = await fetch('/api/bridge/modules/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ moduleId, enabled }),
    }).then((r) => r.json());
    setModules((prev) => prev.map((m) => (m.id === moduleId ? { ...m, enabled } : m)));
    showToast(res.syncedLive ? `已实时同步模块 ${moduleId}` : `已更新模块策略 ${moduleId}`);
  };

  const registerAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/accounts/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: regName, password: regPass, title: regTitle }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(`错误: ${data.error}`);
      return;
    }
    setRegName('');
    setRegPass('');
    showToast(`账号 ${data.username} 注册成功`);
    loadAll();
  };

  const uploadTexture = async (uuid: string, kind: 'skin' | 'cape', file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    if (kind === 'skin') fd.append('model', 'default');
    const res = await fetch(`/api/accounts/${uuid}/${kind}`, { method: 'POST', body: fd });
    if (res.ok) {
      showToast(`${kind === 'skin' ? '皮肤' : '披风'}上传成功，已生成 RSA 签名`);
      loadAll();
    } else {
      showToast('上传失败，请确认 PNG 文件有效');
    }
  };

  const grantCoins = async (acc: Account, delta: number) => {
    await fetch(`/api/accounts/${acc.uuid}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ starCoins: Math.max(0, acc.starCoins + delta) }),
    });
    showToast(`${acc.username} 星币已调整 ${delta > 0 ? '+' : ''}${delta}`);
    loadAll();
  };

  const rescanManifests = async () => {
    const res = await fetch('/api/distribution/mods/scan', { method: 'POST' }).then((r) => r.json());
    showToast(`已刷新产物: Hybrid ${res.hybridCount} / NeoForge ${res.neoforgeCount} / Fabric ${res.fabricCount}`);
    loadManifest(manifestLoader);
  };

  const uploadModJar = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/distribution/mods/upload', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok) {
      showToast(`上传失败: ${data.error}`);
      return;
    }
    showToast(
      `已上传 ${data.mod?.fileName || file.name}（自动识别为 ${String(data.detected?.modLoader || 'unknown').toUpperCase()}）`,
    );
    loadManifest(manifestLoader);
  };

  const deleteUploadedMod = async (modId: string) => {
    const res = await fetch(`/api/distribution/mods/${encodeURIComponent(modId)}`, { method: 'DELETE' });
    if (res.ok) {
      showToast(`已移除上传模组 ${modId}`);
      loadManifest(manifestLoader);
    }
  };

  const toggleManifestMod = async (modId: string, enabled: boolean) => {
    await fetch('/api/distribution/mods/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ loader: manifestLoader, modId, enabled }),
    });
    loadManifest(manifestLoader);
  };

  const saveBridgeConfig = async () => {
    await fetch('/api/bridge/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bridgeUrl, ...(bridgeToken ? { bridgeToken } : {}) }),
    });
    showToast('服务端桥接配置已保存');
    loadAll();
  };

  const navItems: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: '总览与控制台', icon: <Terminal className="w-4 h-4" /> },
    { id: 'players', label: '玩家与界碑', icon: <Users className="w-4 h-4" /> },
    { id: 'modules', label: '模组工坊管控', icon: <Sliders className="w-4 h-4" /> },
    { id: 'yggdrasil', label: '外置登录与皮肤站', icon: <Shield className="w-4 h-4" /> },
    { id: 'distribution', label: '客户端分发中心', icon: <Package className="w-4 h-4" /> },
  ];

  const yggdrasilUrl = `${window.location.origin}/api/yggdrasil`;
  const memPct = status ? Math.min(100, Math.round((status.memoryUsedMb / Math.max(1, status.memoryMaxMb)) * 100)) : 0;

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="md:w-64 p-4 flex flex-col gap-4 border-b-2 md:border-b-0 md:border-r-2 border-[#0c0907] bg-black/25">
        <div className="pixel-panel p-3 flex items-center gap-3">
          <div className="w-10 h-10 pixel-well flex items-center justify-center shrink-0">
            <Box className="w-6 h-6" style={{ color: 'var(--vh-accent)' }} />
          </div>
          <div>
            <div className="font-pixel font-bold text-sm" style={{ color: 'var(--vh-accent)' }}>
              VOXELHAVEN
            </div>
            <div className="text-xs" style={{ color: 'var(--vh-muted)' }}>
              体素秘境 · 管理中枢
            </div>
          </div>
        </div>

        <nav className="flex md:flex-col gap-2 overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`px-3 py-2.5 text-sm flex items-center gap-2 whitespace-nowrap ${
                tab === item.id ? 'pixel-btn-accent' : 'pixel-btn'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        {/* Theme Switcher */}
        <div className="pixel-panel p-3 mt-auto">
          <div className="text-xs mb-2 font-semibold" style={{ color: 'var(--vh-muted)' }}>
            复古像素主题
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {THEMES.map((t) => (
              <button
                key={t.id}
                onClick={() => setTheme(t.id)}
                className={`px-2 py-1.5 text-xs flex items-center gap-1.5 ${
                  theme === t.id ? 'pixel-btn-accent' : 'pixel-btn'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 inline-block border border-black"
                  style={{ background: t.swatch }}
                />
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-5 md:p-6 overflow-y-auto">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h1 className="text-xl font-bold tracking-wide">
              {navItems.find((n) => n.id === tab)?.label}
            </h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--vh-muted)' }}>
              {status?.demoMode
                ? '当前为离线演示模式（启动 Fabric / NeoForge 服务端并连接 :25580 后自动实时接管）'
                : `实时已连接 · ${status?.loader || ''} ${status?.minecraftVersion || ''}`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className="px-2.5 py-1 text-xs font-pixel border-2 border-[#0c0907]"
              style={{
                background: status?.demoMode ? '#6b4e1e' : '#1f5e3b',
                color: '#fff',
              }}
            >
              {status?.demoMode ? 'DEMO / STANDBY' : 'LIVE CONNECTED'}
            </span>
            <button onClick={loadAll} className="pixel-btn px-3 py-1.5 text-xs flex items-center gap-1">
              <RefreshCw className="w-3.5 h-3.5" /> 刷新
            </button>
          </div>
        </div>

        {/* Toast */}
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 pixel-panel px-4 py-2.5 text-sm font-medium">
            {toast}
          </div>
        )}

        {/* TAB 1: DASHBOARD */}
        {tab === 'dashboard' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="pixel-panel p-4">
                <div className="text-xs flex items-center gap-1" style={{ color: 'var(--vh-muted)' }}>
                  <Activity className="w-3.5 h-3.5" /> 实时 TPS
                </div>
                <div className="text-2xl font-pixel font-bold mt-1" style={{ color: 'var(--vh-accent)' }}>
                  {status?.tps?.toFixed(2) ?? '20.00'}
                </div>
                <div className="text-xs mt-1" style={{ color: 'var(--vh-muted)' }}>
                  MSPT: {status?.mspt?.toFixed(1) ?? '12.0'} ms
                </div>
              </div>

              <div className="pixel-panel p-4">
                <div className="text-xs" style={{ color: 'var(--vh-muted)' }}>内存占用</div>
                <div className="text-2xl font-pixel font-bold mt-1">
                  {status?.memoryUsedMb ?? 0} <span className="text-xs font-normal">/ {status?.memoryMaxMb ?? 4096} MB</span>
                </div>
                <div className="pixel-well h-3 mt-2 p-0.5">
                  <div
                    className="h-full transition-all"
                    style={{ width: `${memPct}%`, background: 'var(--vh-accent)' }}
                  />
                </div>
              </div>

              <div className="pixel-panel p-4">
                <div className="text-xs" style={{ color: 'var(--vh-muted)' }}>在线玩家</div>
                <div className="text-2xl font-pixel font-bold mt-1">
                  {status?.playersOnline ?? 0} <span className="text-xs font-normal">/ {status?.maxPlayers ?? 40}</span>
                </div>
                <div className="text-xs mt-1" style={{ color: 'var(--vh-muted)' }}>
                  已注册账号: {accounts.length}
                </div>
              </div>

              <div className="pixel-panel p-4">
                <div className="text-xs" style={{ color: 'var(--vh-muted)' }}>双核混装加载器</div>
                <div className="text-base font-pixel font-bold mt-1" style={{ color: 'var(--vh-accent)' }}>
                  {status?.runtimeLabel ?? status?.loader ?? 'NeoForge + Fabric'}
                </div>
                <div className="text-xs mt-1" style={{ color: 'var(--vh-muted)' }}>
                  {status?.hybridMode
                    ? `NeoForge ${status.loadedNeoForgeMods?.length ?? 0} · Fabric ${status.loadedFabricMods?.length ?? 0}`
                    : `启用模块: ${status?.activeModules?.length ?? 0} 个`}
                </div>
              </div>
            </div>

            {/* TPS Sparkline */}
            <div className="pixel-panel p-4">
              <div className="text-xs mb-2 font-semibold" style={{ color: 'var(--vh-muted)' }}>
                TPS 心跳曲线（最近采样）
              </div>
              <div className="pixel-well h-16 px-2 py-2 flex items-end gap-1">
                {tpsHistory.map((v, i) => (
                  <div
                    key={i}
                    className="flex-1 transition-all"
                    style={{
                      height: `${Math.max(15, Math.min(100, (v / 20) * 100))}%`,
                      background: v >= 19 ? 'var(--vh-accent)' : '#e05246',
                    }}
                    title={`${v} TPS`}
                  />
                ))}
              </div>
            </div>

            {/* Console */}
            <div className="pixel-panel p-4 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold">实时服务端控制台</div>
                <div className="flex gap-1.5">
                  {['vh info', 'vh modules', 'list', 'save-all'].map((q) => (
                    <button key={q} onClick={() => sendCommand(q)} className="pixel-btn px-2 py-1 text-xs font-pixel">
                      /{q}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pixel-well p-3 h-64 overflow-y-auto font-pixel text-xs space-y-1">
                {logs.map((l, idx) => (
                  <div key={idx} className="leading-relaxed">
                    <span className="opacity-50 mr-2">{l.ts.slice(11, 19)}</span>
                    <span
                      className="mr-2 font-bold"
                      style={{
                        color: l.level === 'WARN' ? '#f5b942' : l.level === 'CMD' ? '#4ad7df' : '#6de08c',
                      }}
                    >
                      [{l.level}]
                    </span>
                    <span>{l.message}</span>
                  </div>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendCommand();
                }}
                className="flex gap-2"
              >
                <input
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="输入指令（例如 vh info 或 say 欢迎光临体素秘境）..."
                  className="pixel-well flex-1 px-3 py-2 text-sm outline-none font-pixel"
                />
                <button type="submit" className="pixel-btn-accent px-4 py-2 text-sm flex items-center gap-1.5">
                  <Send className="w-4 h-4" /> 执行
                </button>
              </form>
            </div>

            {/* Bridge connection settings */}
            <div className="pixel-panel p-4">
              <div className="text-sm font-semibold mb-3">桥接连接配置（ServerBridge HTTP）</div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <input
                  value={bridgeUrl}
                  onChange={(e) => setBridgeUrl(e.target.value)}
                  placeholder="http://127.0.0.1:25580"
                  className="pixel-well px-3 py-2 text-xs font-pixel outline-none"
                />
                <input
                  value={bridgeToken}
                  onChange={(e) => setBridgeToken(e.target.value)}
                  placeholder="Bearer Token（来自 config/voxelhaven.json）"
                  className="pixel-well px-3 py-2 text-xs font-pixel outline-none"
                />
                <button onClick={saveBridgeConfig} className="pixel-btn-accent px-4 py-2 text-xs">
                  保存并重连
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: PLAYERS & WAYSTONES */}
        {tab === 'players' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="pixel-panel p-4">
              <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
                <Users className="w-4 h-4" /> 玩家与经济档案
              </h2>
              <div className="space-y-2">
                {players.map((p) => (
                  <div key={p.uuid} className="pixel-well p-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-sm flex items-center gap-2">
                        <span>{p.name}</span>
                        <span className="text-xs px-1.5 py-0.5 border border-black bg-black/30" style={{ color: 'var(--vh-accent)' }}>
                          {p.title}
                        </span>
                      </div>
                      <div className="text-xs mt-1 font-pixel" style={{ color: 'var(--vh-muted)' }}>
                        星币: {p.starCoins} · XYZ ({p.x}, {p.y}, {p.z})
                      </div>
                    </div>
                    <span className="text-xs font-pixel" style={{ color: p.online ? '#53e08e' : 'var(--vh-muted)' }}>
                      {p.online ? 'ONLINE' : 'OFFLINE'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="pixel-panel p-4">
              <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
                <Compass className="w-4 h-4" /> 传送界碑网络
              </h2>
              <div className="space-y-2">
                {waystones.map((w, idx) => (
                  <div key={idx} className="pixel-well p-3 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-sm" style={{ color: 'var(--vh-accent)' }}>
                        {w.name}
                      </div>
                      <div className="text-xs font-pixel mt-1" style={{ color: 'var(--vh-muted)' }}>
                        {w.dimension} · ({w.x}, {w.y}, {w.z})
                      </div>
                    </div>
                    <span className="text-xs px-2 py-0.5 border border-black bg-black/30">已激活</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: MODULE POLICY */}
        {tab === 'modules' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {modules.map((m) => (
              <div key={m.id} className="pixel-panel p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{m.name}</span>
                    <span className="font-pixel text-xs" style={{ color: 'var(--vh-muted)' }}>
                      {m.id}
                    </span>
                  </div>
                  <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--vh-muted)' }}>
                    {m.description}
                  </p>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-pixel" style={{ color: m.enabled ? '#53e08e' : '#e87a6a' }}>
                    {m.enabled ? '● 服务端允许启用' : '○ 已禁用'}
                  </span>
                  <button
                    onClick={() => toggleModule(m.id, !m.enabled)}
                    className={`px-3 py-1.5 text-xs ${m.enabled ? 'pixel-btn' : 'pixel-btn-accent'}`}
                  >
                    {m.enabled ? '关闭模块' : '开启模块'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 4: YGGDRASIL & SKINS */}
        {tab === 'yggdrasil' && (
          <div className="space-y-4">
            <div className="pixel-panel p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs" style={{ color: 'var(--vh-muted)' }}>
                  Authlib-Injector 外置登录 API 地址（启动器 / 服务端通用）
                </div>
                <div className="font-pixel text-sm mt-1" style={{ color: 'var(--vh-accent)' }}>
                  {yggdrasilUrl}
                </div>
              </div>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(yggdrasilUrl);
                  showToast('已复制 Yggdrasil API 地址');
                }}
                className="pixel-btn-accent px-3 py-2 text-xs flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" /> 一键复制
              </button>
            </div>

            <form onSubmit={registerAccount} className="pixel-panel p-4 grid grid-cols-1 md:grid-cols-4 gap-2">
              <input
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                placeholder="用户名 (3-16位)"
                className="pixel-well px-3 py-2 text-xs outline-none"
                required
              />
              <input
                type="password"
                value={regPass}
                onChange={(e) => setRegPass(e.target.value)}
                placeholder="密码 (至少6位)"
                className="pixel-well px-3 py-2 text-xs outline-none"
                required
              />
              <input
                value={regTitle}
                onChange={(e) => setRegTitle(e.target.value)}
                placeholder="初始称号"
                className="pixel-well px-3 py-2 text-xs outline-none"
              />
              <button type="submit" className="pixel-btn-accent px-3 py-2 text-xs">
                注册玩家账号
              </button>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {accounts.map((acc) => (
                <div key={acc.id} className="pixel-panel p-4 flex items-center gap-3">
                  <SkinPreview skinUrl={acc.skinUrl} username={acc.username} />
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-sm flex items-center gap-2">
                      <span>{acc.username}</span>
                      <span className="text-xs px-1.5 py-0.5 bg-black/30 border border-black" style={{ color: 'var(--vh-accent)' }}>
                        {acc.title}
                      </span>
                    </div>
                    <div className="text-xs font-pixel truncate mt-0.5" style={{ color: 'var(--vh-muted)' }}>
                      UUID: {acc.uuid}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                      <label className="pixel-btn px-2 py-1 text-xs flex items-center gap-1 cursor-pointer">
                        <Upload className="w-3 h-3" /> 上传皮肤
                        <input
                          type="file"
                          accept="image/png"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) uploadTexture(acc.uuid, 'skin', f);
                          }}
                        />
                      </label>
                      <label className="pixel-btn px-2 py-1 text-xs flex items-center gap-1 cursor-pointer">
                        <Upload className="w-3 h-3" /> 上传披风
                        <input
                          type="file"
                          accept="image/png"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) uploadTexture(acc.uuid, 'cape', f);
                          }}
                        />
                      </label>
                      <button
                        onClick={() => grantCoins(acc, 100)}
                        className="pixel-btn px-2 py-1 text-xs font-pixel"
                      >
                        +100 星币 ({acc.starCoins})
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 5: DISTRIBUTION MANIFEST */}
        {tab === 'distribution' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {([
                  { id: 'hybrid', label: 'HYBRID (NeoForge + Fabric)' },
                  { id: 'neoforge', label: 'NEOFORGE 1.21.1' },
                  { id: 'fabric', label: 'FABRIC 1.21.1' },
                ] as const).map((ldr) => (
                  <button
                    key={ldr.id}
                    onClick={() => setManifestLoader(ldr.id)}
                    className={`px-3.5 py-2 text-xs font-pixel ${
                      manifestLoader === ldr.id ? 'pixel-btn-accent' : 'pixel-btn'
                    }`}
                  >
                    {ldr.label}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <label className="pixel-btn-accent px-3 py-2 text-xs flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> 上传 NeoForge/Fabric JAR
                  <input
                    type="file"
                    accept=".jar"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) uploadModJar(f);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
                <button onClick={rescanManifests} className="pixel-btn px-3 py-2 text-xs flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5" /> 刷新构建产物 & SHA-256
                </button>
              </div>
            </div>

            {manifest && (
              <div className="pixel-panel p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between text-xs gap-2" style={{ color: 'var(--vh-muted)' }}>
                  <span>清单版本: <strong className="font-pixel text-white">v{manifest.manifestVersion}</strong></span>
                  <span>运行内核: <strong className="font-pixel text-white">{manifest.loaderVersion}</strong></span>
                  <span>默认直连: <strong className="font-pixel text-white">{manifest.defaultServerAddress}</strong></span>
                </div>
                {manifest.mods.length === 0 ? (
                  <div className="pixel-well p-6 text-center text-sm" style={{ color: 'var(--vh-muted)' }}>
                    尚未检测到编译后的 JAR，请先运行 Gradle 构建或上传模组后点击「刷新构建产物」。
                  </div>
                ) : (
                  <div className="space-y-2">
                    {manifest.mods.map((mod) => {
                      const tagColor =
                        mod.modLoader === 'fabric'
                          ? '#4ad7df'
                          : mod.modLoader === 'neoforge'
                          ? '#ff963e'
                          : mod.modLoader === 'hybrid-core'
                          ? '#d88cff'
                          : '#53e08e';
                      const tagLabel =
                        mod.modLoader === 'hybrid-core'
                          ? 'HYBRID CORE'
                          : (mod.modLoader || 'MOD').toUpperCase();
                      return (
                        <div key={mod.id} className="pixel-well p-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-sm flex flex-wrap items-center gap-2">
                              <span>{mod.name}</span>
                              <span
                                className="text-[10px] font-pixel px-1.5 py-0.5 border border-black bg-black/40"
                                style={{ color: tagColor }}
                              >
                                {tagLabel}
                              </span>
                            </div>
                            <div className="text-xs font-pixel mt-0.5 truncate" style={{ color: 'var(--vh-accent)' }}>
                              {mod.fileName} · {(mod.size / 1024).toFixed(1)} KB
                            </div>
                            <div className="text-[11px] font-pixel mt-0.5 truncate opacity-70">
                              SHA-256: {mod.sha256}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <a href={mod.downloadUrl} className="pixel-btn px-2.5 py-1.5 text-xs">
                              下载 JAR
                            </a>
                            <button
                              onClick={() => toggleManifestMod(mod.id, !mod.enabled)}
                              className={`px-2.5 py-1.5 text-xs ${mod.enabled ? 'pixel-btn-accent' : 'pixel-btn'}`}
                            >
                              {mod.enabled ? '已启用分发' : '已停用'}
                            </button>
                            {mod.uploaded && (
                              <button
                                onClick={() => deleteUploadedMod(mod.id)}
                                className="pixel-btn px-2.5 py-1.5 text-xs"
                                style={{ color: '#ff7a70' }}
                              >
                                删除
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
