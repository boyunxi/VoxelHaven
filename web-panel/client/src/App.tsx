import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  Sparkles,
  Terminal,
  Upload,
  Users,
} from 'lucide-react';
import { SkinPreview } from './SkinPreview';

type ThemeId = 'CLASSIC_OAK' | 'DEEPSLATE_NIGHT' | 'AMBER_FORGE' | 'EMERALD_VALE';
type TabId = 'dashboard' | 'players' | 'modules' | 'personalization' | 'yggdrasil' | 'distribution';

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
  displayName?: string;
  uuid: string;
  uuidNoDash: string;
  role: string;
  title: string;
  starCoins: number;
  equippedCapeId?: string | null;
  equippedTrailId?: string | null;
  skinUrl: string | null;
  skinModel?: 'default' | 'slim';
  capeUrl?: string | null;
}

interface ClientExtraItem {
  id: string;
  name: string;
  fileName: string;
  targetDir: 'resourcepacks' | 'config';
  size: number;
  sha256: string;
  required: boolean;
  enabled: boolean;
  overwriteExisting: boolean;
  description: string;
  uploadedAt: string;
  downloadUrl: string;
}

interface PersonalizationConfig {
  welcomeTitle: string;
  welcomeSubtitle: string;
  tabHeader: string;
  tabFooter: string;
  chatFormatEnabled: boolean;
  dailyCheckinBaseCoins: number;
  nickChangeCostCoins: number;
  excludedClientMods: string[];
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
  const [accountSkinModels, setAccountSkinModels] = useState<Record<string, 'default' | 'slim'>>({});
  const [manifestLoader, setManifestLoader] = useState<LoaderChoice>('hybrid');
  const [manifest, setManifest] = useState<ManifestData | null>(null);
  const [extras, setExtras] = useState<ClientExtraItem[]>([]);
  const [extraTargetDir, setExtraTargetDir] = useState<'resourcepacks' | 'config'>('resourcepacks');
  const [extraOverwrite, setExtraOverwrite] = useState(true);
  const [extraName, setExtraName] = useState('');
  const [extraDesc, setExtraDesc] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  // Register account form
  const [regName, setRegName] = useState('');
  const [regPass, setRegPass] = useState('');
  const [regTitle, setRegTitle] = useState('秘境旅人');

  // Bridge config form
  const [bridgeUrl, setBridgeUrl] = useState('http://127.0.0.1:25580');
  const [bridgeToken, setBridgeToken] = useState('');

  // Personalization form
  const [personalization, setPersonalization] = useState<PersonalizationConfig>({
    welcomeTitle: '§6✦ 体素秘境 VoxelHaven',
    welcomeSubtitle: '§7欢迎回来，§e{name} §7· 当前星币 §6{coins}',
    tabHeader: '§6✦ §lVoxelHaven · 体素秘境 §6✦\n§7玩家: §e{name} §7| 星币: §6{coins}',
    tabFooter: '§7在线: §a{online}/{max} §7| TPS: §b{tps} §7| 输入 §e/vh shop §7打开商城',
    chatFormatEnabled: true,
    dailyCheckinBaseCoins: 30,
    nickChangeCostCoins: 0,
    excludedClientMods: [],
  });
  const [liveServerMods, setLiveServerMods] = useState<any[]>([]);
  const [skippedServerOnlyMods, setSkippedServerOnlyMods] = useState<any[]>([]);
  const [excludeInput, setExcludeInput] = useState('');

  // Admin auth state
  const [adminToken, setAdminToken] = useState<string>(
    () => sessionStorage.getItem('vh_admin_token') || '',
  );
  const [adminUser, setAdminUser] = useState<string>(
    () => sessionStorage.getItem('vh_admin_user') || '',
  );
  const [adminLoginName, setAdminLoginName] = useState('SteveAdmin');
  const [adminLoginPass, setAdminLoginPass] = useState('');
  const manifestReqSeq = useRef(0);

  const authHeaders = useCallback(
    (extra?: Record<string, string>): Record<string, string> => ({
      ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
      ...(extra || {}),
    }),
    [adminToken],
  );

  const adminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: adminLoginName, password: adminLoginPass }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(`登录失败: ${data.error || '请检查账号密码'}`);
      return;
    }
    setAdminToken(data.token);
    setAdminUser(data.account?.username || adminLoginName);
    setAdminLoginPass('');
    sessionStorage.setItem('vh_admin_token', data.token);
    sessionStorage.setItem('vh_admin_user', data.account?.username || adminLoginName);
    showToast(`管理员已登录: ${data.account?.username || adminLoginName}`);
  };

  const adminLogout = () => {
    setAdminToken('');
    setAdminUser('');
    sessionStorage.removeItem('vh_admin_token');
    sessionStorage.removeItem('vh_admin_user');
    showToast('已退出管理员登录');
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('vh_theme', theme);
  }, [theme]);

  const loadAll = useCallback(async () => {
    const [st, lg, pl, ws, md, ac, cf, pz, ex] = await Promise.all([
      fetch('/api/bridge/status').then((r) => r.json()),
      fetch('/api/bridge/logs').then((r) => r.json()),
      fetch('/api/bridge/players').then((r) => r.json()),
      fetch('/api/bridge/waystones').then((r) => r.json()),
      fetch('/api/bridge/modules').then((r) => r.json()),
      fetch('/api/accounts').then((r) => r.json()),
      fetch('/api/bridge/config').then((r) => r.json()),
      fetch('/api/bridge/personalization').then((r) => r.json()),
      fetch('/api/distribution/extras').then((r) => r.json()),
    ]);
    setStatus(st);
    setLogs(lg.logs || []);
    setPlayers(pl.players || []);
    setWaystones(ws.waystones || []);
    setModules(md.modules || []);
    const nextAccounts: Account[] = ac.accounts || [];
    setAccounts(nextAccounts);
    setAccountSkinModels((prev) => {
      const next = { ...prev };
      for (const a of nextAccounts) {
        if (!next[a.uuid]) next[a.uuid] = a.skinModel === 'slim' ? 'slim' : 'default';
      }
      return next;
    });
    if (Array.isArray(ex?.extras)) setExtras(ex.extras);
    if (cf?.bridgeUrl) setBridgeUrl(cf.bridgeUrl);
    if (pz?.personalization) setPersonalization(pz.personalization);
    if (Array.isArray(pz?.liveServerMods)) setLiveServerMods(pz.liveServerMods);
    if (Array.isArray(pz?.skippedServerOnlyMods)) setSkippedServerOnlyMods(pz.skippedServerOnlyMods);
  }, []);

  const loadManifest = useCallback(async (loader: LoaderChoice) => {
    const seq = ++manifestReqSeq.current;
    const data = await fetch(`/api/distribution/manifest/${loader}`).then((r) => r.json());
    if (seq === manifestReqSeq.current) {
      setManifest(data);
    }
  }, []);

  useEffect(() => {
    loadAll();
    loadManifest(manifestLoader);
  }, [loadAll, loadManifest, manifestLoader]);

  useEffect(() => {
    if (!adminToken) return;
    let disposed = false;
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';

    const connect = () => {
      if (disposed) return;
      ws = new WebSocket(`${proto}//${window.location.host}/ws/console?token=${encodeURIComponent(adminToken)}`);
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'snapshot' && Array.isArray(msg.payload)) {
            setLogs((prev) => {
              const seen = new Set(prev.map((l) => `${l.ts}|${l.level}|${l.message}`));
              const merged = [...msg.payload];
              for (const item of prev) {
                const key = `${item.ts}|${item.level}|${item.message}`;
                if (!seen.has(key) || !msg.payload.some((m: LogEntry) => `${m.ts}|${m.level}|${m.message}` === key)) {
                  merged.push(item);
                }
              }
              return merged.slice(-120);
            });
          }
          if (msg.type === 'log') setLogs((prev) => [...prev.slice(-119), msg.payload]);
          if (msg.type === 'status') {
            setStatus(msg.payload);
            setTpsHistory((prev) => [...prev.slice(-23), msg.payload.tps]);
          }
        } catch {
          // ignore malformed packets
        }
      };
      ws.onclose = (ev) => {
        if (disposed || ev.code === 1008) return;
        timer = setTimeout(connect, 3000);
      };
    };

    connect();
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    };
  }, [adminToken]);

  const sendCommand = async (cmdToSend?: string) => {
    const val = (cmdToSend ?? command).trim();
    if (!val) return;
    const res = await fetch('/api/bridge/command', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ command: val }),
    });
    if (res.status === 401) {
      showToast('请先登录管理员账号');
      return;
    }
    if (!cmdToSend) setCommand('');
  };

  const toggleModule = async (moduleId: string, enabled: boolean) => {
    const raw = await fetch('/api/bridge/modules/toggle', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ moduleId, enabled }),
    });
    if (raw.status === 401) {
      showToast('请先登录管理员账号');
      return;
    }
    const res = await raw.json();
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

  const uploadTexture = async (
    uuid: string,
    kind: 'skin' | 'cape',
    file: File,
    model?: 'default' | 'slim',
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    if (kind === 'skin') fd.append('model', model || accountSkinModels[uuid] || 'default');
    const res = await fetch(`/api/accounts/${uuid}/${kind}`, {
      method: 'POST',
      headers: authHeaders(),
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      showToast(`${kind === 'skin' ? '皮肤' : '披风'}上传成功，已生成 RSA 签名`);
      loadAll();
    } else if (res.status === 401) {
      showToast(data.error || '请先登录管理员账号');
    } else if (res.status === 403) {
      showToast(data.error || '无权修改其他账号的外观纹理');
    } else {
      showToast(`上传失败: ${data.error || '请确认 PNG 文件有效'}`);
    }
  };

  const loadExtras = useCallback(async () => {
    const data = await fetch('/api/distribution/extras').then((r) => r.json()).catch(() => ({}));
    if (Array.isArray(data?.extras)) setExtras(data.extras);
  }, []);

  const uploadExtraFile = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('targetDir', extraTargetDir);
    fd.append('overwriteExisting', String(extraOverwrite));
    if (extraName.trim()) fd.append('name', extraName.trim());
    if (extraDesc.trim()) fd.append('description', extraDesc.trim());
    const res = await fetch('/api/distribution/extras/upload', {
      method: 'POST',
      headers: authHeaders(),
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(res.status === 401 ? '请先登录管理员账号' : `上传失败: ${data.error || res.status}`);
      return;
    }
    setExtraName('');
    setExtraDesc('');
    showToast(`已上传附加文件 ${data.extra?.fileName || file.name} → ${extraTargetDir}/`);
    loadExtras();
  };

  const toggleExtraItem = async (item: ClientExtraItem) => {
    const res = await fetch('/api/distribution/extras/toggle', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id: item.id, enabled: !item.enabled }),
    });
    if (res.status === 401) {
      showToast('请先登录管理员账号');
      return;
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showToast(`操作失败: ${data.error || res.status}`);
      return;
    }
    loadExtras();
  };

  const deleteExtraItem = async (item: ClientExtraItem) => {
    const res = await fetch(`/api/distribution/extras/${encodeURIComponent(item.id)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (res.status === 401) {
      showToast('请先登录管理员账号');
      return;
    }
    if (res.ok) {
      showToast(`已删除附加文件 ${item.fileName}`);
      loadExtras();
    } else {
      const data = await res.json().catch(() => ({}));
      showToast(`删除失败: ${data.error || res.status}`);
    }
  };

  const grantCoins = async (acc: Account, delta: number) => {
    const res = await fetch(`/api/accounts/${acc.uuid}`, {
      method: 'PATCH',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ starCoins: Math.max(0, acc.starCoins + delta) }),
    });
    if (res.status === 401) {
      showToast('请先登录管理员账号');
      return;
    }
    showToast(`${acc.username} 星币已调整 ${delta > 0 ? '+' : ''}${delta}`);
    loadAll();
  };

  const rescanManifests = async () => {
    const raw = await fetch('/api/distribution/mods/scan', {
      method: 'POST',
      headers: authHeaders(),
    });
    if (raw.status === 401) {
      showToast('请先登录管理员账号');
      return;
    }
    const res = await raw.json();
    showToast(`已刷新产物: Hybrid ${res.hybridCount} / NeoForge ${res.neoforgeCount} / Fabric ${res.fabricCount}`);
    loadManifest(manifestLoader);
  };

  const uploadModJar = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/distribution/mods/upload', {
      method: 'POST',
      headers: authHeaders(),
      body: fd,
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(res.status === 401 ? '请先登录管理员账号' : `上传失败: ${data.error}`);
      return;
    }
    showToast(
      `已上传 ${data.mod?.fileName || file.name}（自动识别为 ${String(data.detected?.modLoader || 'unknown').toUpperCase()}）`,
    );
    loadManifest(manifestLoader);
  };

  const deleteUploadedMod = async (modId: string) => {
    const res = await fetch(`/api/distribution/mods/${encodeURIComponent(modId)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (res.status === 401) {
      showToast('请先登录管理员账号');
      return;
    }
    if (res.ok) {
      showToast(`已移除上传模组 ${modId}`);
      loadManifest(manifestLoader);
    }
  };

  const toggleManifestMod = async (modId: string, enabled: boolean) => {
    const res = await fetch('/api/distribution/mods/toggle', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ loader: manifestLoader, modId, enabled }),
    });
    if (res.status === 401) {
      showToast('请先登录管理员账号');
      return;
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showToast(`操作失败: ${data.error || res.status}`);
      return;
    }
    loadManifest(manifestLoader);
  };

  const saveBridgeConfig = async () => {
    const res = await fetch('/api/bridge/config', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ bridgeUrl, ...(bridgeToken ? { bridgeToken } : {}) }),
    });
    if (res.status === 401) {
      showToast('请先登录管理员账号');
      return;
    }
    showToast('服务端桥接配置已保存');
    loadAll();
  };

  const savePersonalization = async () => {
    const res = await fetch('/api/bridge/personalization', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(personalization),
    });
    if (res.status === 401) {
      showToast('请先登录管理员账号');
      return;
    }
    const data = await res.json();
    showToast(data.syncedLive ? '服务端个性化已热生效并推送全服！' : '已保存配置（服务端离线，启动后自动应用）');
    loadAll();
  };

  const navItems: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: '总览与控制台', icon: <Terminal className="w-4 h-4" /> },
    { id: 'players', label: '玩家与界碑', icon: <Users className="w-4 h-4" /> },
    { id: 'modules', label: '模组工坊管控', icon: <Sliders className="w-4 h-4" /> },
    { id: 'personalization', label: '服务端个性化', icon: <Sparkles className="w-4 h-4" /> },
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
          <div className="flex flex-wrap items-center gap-2">
            {adminToken ? (
              <div className="flex items-center gap-1.5 text-xs">
                <span className="px-2 py-1 pixel-well font-pixel" style={{ color: 'var(--vh-accent)' }}>
                  ADMIN: {adminUser}
                </span>
                <button onClick={adminLogout} className="pixel-btn px-2 py-1 text-xs">
                  退出
                </button>
              </div>
            ) : (
              <form onSubmit={adminLogin} className="flex items-center gap-1.5">
                <input
                  value={adminLoginName}
                  onChange={(e) => setAdminLoginName(e.target.value)}
                  placeholder="管理员"
                  className="pixel-well px-2 py-1 text-xs w-24 outline-none"
                />
                <input
                  type="password"
                  value={adminLoginPass}
                  onChange={(e) => setAdminLoginPass(e.target.value)}
                  placeholder="密码"
                  className="pixel-well px-2 py-1 text-xs w-24 outline-none"
                />
                <button type="submit" className="pixel-btn-accent px-2.5 py-1 text-xs">
                  登录
                </button>
              </form>
            )}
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
                        <span>{p.displayName || p.name}</span>
                        {p.displayName && p.displayName !== p.name && (
                          <span className="text-[11px] font-pixel opacity-70">({p.name})</span>
                        )}
                        <span className="text-xs px-1.5 py-0.5 border border-black bg-black/30" style={{ color: 'var(--vh-accent)' }}>
                          {p.title}
                        </span>
                      </div>
                      <div className="text-xs mt-1 font-pixel" style={{ color: 'var(--vh-muted)' }}>
                        星币: {p.starCoins}
                        {p.equippedCapeId ? ` · 披风: ${p.equippedCapeId}` : ''}
                        {p.equippedTrailId ? ` · 光环: ${p.equippedTrailId}` : ''}
                        {` · XYZ (${p.x}, ${p.y}, ${p.z})`}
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

        {/* TAB 3.5: SERVER PERSONALIZATION */}
        {tab === 'personalization' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="pixel-panel p-4 space-y-3">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Sparkles className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
                欢迎语 / Tab 列表 / 聊天与签到热配置
              </h2>
              <div className="space-y-2 text-xs">
                <label className="block">
                  <span style={{ color: 'var(--vh-muted)' }}>进服大标题 (支持 § 颜色码与 {'{name}'}/{'{coins}'})</span>
                  <input
                    value={personalization.welcomeTitle}
                    onChange={(e) => setPersonalization({ ...personalization, welcomeTitle: e.target.value })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-black/35 border border-black outline-none"
                  />
                </label>
                <label className="block">
                  <span style={{ color: 'var(--vh-muted)' }}>进服副标题</span>
                  <input
                    value={personalization.welcomeSubtitle}
                    onChange={(e) => setPersonalization({ ...personalization, welcomeSubtitle: e.target.value })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-black/35 border border-black outline-none"
                  />
                </label>
                <label className="block">
                  <span style={{ color: 'var(--vh-muted)' }}>Tab 列表顶部 ({'{name}'} / {'{coins}'})</span>
                  <textarea
                    rows={2}
                    value={personalization.tabHeader}
                    onChange={(e) => setPersonalization({ ...personalization, tabHeader: e.target.value })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-black/35 border border-black outline-none"
                  />
                </label>
                <label className="block">
                  <span style={{ color: 'var(--vh-muted)' }}>Tab 列表底部 ({'{online}'}/{'{max}'}/{'{tps}'})</span>
                  <textarea
                    rows={2}
                    value={personalization.tabFooter}
                    onChange={(e) => setPersonalization({ ...personalization, tabFooter: e.target.value })}
                    className="mt-1 w-full px-2.5 py-1.5 bg-black/35 border border-black outline-none"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span style={{ color: 'var(--vh-muted)' }}>每日签到基础星币</span>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      value={personalization.dailyCheckinBaseCoins}
                      onChange={(e) =>
                        setPersonalization({ ...personalization, dailyCheckinBaseCoins: Number(e.target.value) })
                      }
                      className="mt-1 w-full px-2.5 py-1.5 bg-black/35 border border-black outline-none"
                    />
                  </label>
                  <label className="block">
                    <span style={{ color: 'var(--vh-muted)' }}>中文改名费用 (星币)</span>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      value={personalization.nickChangeCostCoins}
                      onChange={(e) =>
                        setPersonalization({ ...personalization, nickChangeCostCoins: Number(e.target.value) })
                      }
                      className="mt-1 w-full px-2.5 py-1.5 bg-black/35 border border-black outline-none"
                    />
                  </label>
                </div>
                <label className="flex items-center gap-2 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={personalization.chatFormatEnabled}
                    onChange={(e) =>
                      setPersonalization({ ...personalization, chatFormatEnabled: e.target.checked })
                    }
                  />
                  <span>启用聊天魔改格式：[称号] 中文名 » 消息</span>
                </label>
              </div>
              <button onClick={savePersonalization} className="w-full pixel-btn-accent py-2 text-xs">
                保存并热推送至在线服务端
              </button>
            </div>

            <div className="pixel-panel p-4 space-y-3">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Package className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
                服务端实时模组清单与排除名单（白名单控制）
              </h2>
              <p className="text-xs" style={{ color: 'var(--vh-muted)' }}>
                自动过滤标记为仅服务端的 JAR（如 Fabric environment=server、NeoForge displayTest=IGNORE_ALL_VERSION / side=SERVER），仅发布客户端必装模组并经安全代理下载。
              </p>

              <div className="flex gap-2 text-xs">
                <input
                  value={excludeInput}
                  onChange={(e) => setExcludeInput(e.target.value)}
                  placeholder="手动排除的 JAR 文件名（如 luckperms.jar）"
                  className="flex-1 px-2.5 py-1.5 bg-black/35 border border-black outline-none"
                />
                <button
                  onClick={() => {
                    const name = excludeInput.trim();
                    if (!name) return;
                    if (!personalization.excludedClientMods.includes(name)) {
                      setPersonalization({
                        ...personalization,
                        excludedClientMods: [...personalization.excludedClientMods, name],
                      });
                    }
                    setExcludeInput('');
                  }}
                  className="pixel-btn px-3 py-1.5"
                >
                  加入排除
                </button>
              </div>

              {personalization.excludedClientMods.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {personalization.excludedClientMods.map((name) => (
                    <span
                      key={name}
                      className="text-[11px] px-2 py-0.5 border border-black bg-black/40 font-pixel flex items-center gap-1.5"
                    >
                      <span>{name}</span>
                      <button
                        onClick={() =>
                          setPersonalization({
                            ...personalization,
                            excludedClientMods: personalization.excludedClientMods.filter((x) => x !== name),
                          })
                        }
                        className="opacity-70 hover:opacity-100 cursor-pointer"
                        title="恢复下发"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {liveServerMods.length === 0 ? (
                  <div className="pixel-well p-3 text-xs" style={{ color: 'var(--vh-muted)' }}>
                    当前未连接到实时 MC 服务端（启动后自动扫描 mods/ 并展示）。
                  </div>
                ) : (
                  liveServerMods.map((m) => {
                    const isExcluded = personalization.excludedClientMods.includes(m.fileName);
                    return (
                      <div key={m.fileName} className="pixel-well p-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{m.name || m.fileName}</div>
                          <div className="font-pixel text-[11px] truncate opacity-75">
                            {m.fileName} · {String(m.sha256 || '').slice(0, 12)}...
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-1.5 py-0.5 border border-black bg-black/35 font-pixel text-[10px]" style={{ color: 'var(--vh-accent)' }}>
                            {String(m.modLoader || 'mod').toUpperCase()}
                          </span>
                          <button
                            onClick={() =>
                              setPersonalization({
                                ...personalization,
                                excludedClientMods: isExcluded
                                  ? personalization.excludedClientMods.filter((x) => x !== m.fileName)
                                  : [...personalization.excludedClientMods, m.fileName],
                              })
                            }
                            className="pixel-btn px-2 py-0.5 text-[10px]"
                          >
                            {isExcluded ? '恢复下发' : '排除下发'}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {skippedServerOnlyMods.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-black/40">
                  <div className="text-[11px] font-semibold" style={{ color: 'var(--vh-muted)' }}>
                    已自动跳过（仅服务端或管理员排除）
                  </div>
                  <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                    {skippedServerOnlyMods.map((m) => (
                      <div key={m.fileName} className="pixel-well px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] opacity-80">
                        <span className="truncate font-pixel">{m.fileName}</span>
                        <span className="text-[10px] shrink-0" style={{ color: '#fbbf24' }}>
                          {m.skipReason || 'SERVER-ONLY'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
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
              {accounts.map((acc) => {
                const selectedModel = accountSkinModels[acc.uuid] || acc.skinModel || 'default';
                const currentModel = acc.skinModel === 'slim' ? 'slim' : 'default';
                return (
                  <div key={acc.id} className="pixel-panel p-4 flex items-center gap-3">
                    <SkinPreview
                      skinUrl={acc.skinUrl}
                      capeUrl={acc.capeUrl ?? null}
                      skinModel={currentModel}
                      username={acc.displayName || acc.username}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-sm flex flex-wrap items-center gap-2">
                        <span>{acc.displayName || acc.username}</span>
                        {acc.displayName && acc.displayName !== acc.username && (
                          <span className="text-[11px] font-pixel opacity-70">({acc.username})</span>
                        )}
                        <span className="text-xs px-1.5 py-0.5 bg-black/30 border border-black" style={{ color: 'var(--vh-accent)' }}>
                          {acc.title}
                        </span>
                        <span
                          className="text-[10px] font-pixel px-1.5 py-0.5 bg-black/40 border border-black"
                          style={{ color: currentModel === 'slim' ? '#4ad7df' : '#d6c7b2' }}
                        >
                          {currentModel === 'slim' ? 'SLIM' : 'CLASSIC'}
                        </span>
                      </div>
                      <div className="text-xs font-pixel truncate mt-0.5" style={{ color: 'var(--vh-muted)' }}>
                        UUID: {acc.uuid}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        <select
                          value={selectedModel}
                          onChange={(e) => {
                            const nextModel = e.target.value === 'slim' ? 'slim' : 'default';
                            setAccountSkinModels((prev) => ({ ...prev, [acc.uuid]: nextModel }));
                          }}
                          className="pixel-well px-1.5 py-1 text-xs font-pixel outline-none"
                          title="上传皮肤时使用的手臂模型"
                        >
                          <option value="default">Classic</option>
                          <option value="slim">Slim</option>
                        </select>
                        <label className="pixel-btn px-2 py-1 text-xs flex items-center gap-1 cursor-pointer">
                          <Upload className="w-3 h-3" /> 上传皮肤
                          <input
                            type="file"
                            accept="image/png"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) uploadTexture(acc.uuid, 'skin', f, selectedModel);
                              e.currentTarget.value = '';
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
                              e.currentTarget.value = '';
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
                );
              })}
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
                            {!mod.required ? (
                              <button
                                onClick={() => toggleManifestMod(mod.id, !mod.enabled)}
                                className={`px-2.5 py-1.5 text-xs ${mod.enabled ? 'pixel-btn-accent' : 'pixel-btn'}`}
                              >
                                {mod.enabled ? '已启用分发' : '已停用'}
                              </button>
                            ) : (
                              <span
                                className="px-2.5 py-1.5 text-xs font-pixel border border-black bg-black/30"
                                style={{ color: 'var(--vh-muted)' }}
                              >
                                必需组件
                              </span>
                            )}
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

            {/* Client Resourcepacks & Preset Configs Distribution */}
            <div className="pixel-panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold flex items-center gap-2">
                    <Package className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
                    客户端资源包与预设配置分发
                  </h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--vh-muted)' }}>
                    支持下发材质/资源包（.zip → resourcepacks/）与预设配置（.json / .toml / .txt / .cfg / .properties → config/），单文件上限 30 MB。
                  </p>
                </div>
                <button onClick={loadExtras} className="pixel-btn px-2.5 py-1.5 text-xs flex items-center gap-1">
                  <RefreshCw className="w-3.5 h-3.5" /> 刷新
                </button>
              </div>

              <div className="pixel-well p-3 grid grid-cols-1 md:grid-cols-12 gap-2 items-center text-xs">
                <select
                  value={extraTargetDir}
                  onChange={(e) => {
                    const nextDir = e.target.value === 'config' ? 'config' : 'resourcepacks';
                    setExtraTargetDir(nextDir);
                    setExtraOverwrite(nextDir === 'resourcepacks');
                  }}
                  className="md:col-span-3 px-2.5 py-1.5 bg-black/35 border border-black outline-none font-pixel"
                >
                  <option value="resourcepacks">resourcepacks (资源包 .zip)</option>
                  <option value="config">config (预设配置)</option>
                </select>
                <input
                  value={extraName}
                  onChange={(e) => setExtraName(e.target.value)}
                  placeholder="显示名称（可选，默认文件名）"
                  className="md:col-span-3 px-2.5 py-1.5 bg-black/35 border border-black outline-none"
                />
                <input
                  value={extraDesc}
                  onChange={(e) => setExtraDesc(e.target.value)}
                  placeholder="简短说明（可选）"
                  className="md:col-span-2 px-2.5 py-1.5 bg-black/35 border border-black outline-none"
                />
                <label className="md:col-span-2 flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={extraOverwrite}
                    onChange={(e) => setExtraOverwrite(e.target.checked)}
                  />
                  <span>覆盖已有本地文件</span>
                </label>
                <label className="md:col-span-2 pixel-btn-accent px-2.5 py-1.5 text-xs flex items-center justify-center gap-1 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> 上传文件
                  <input
                    type="file"
                    accept={
                      extraTargetDir === 'resourcepacks'
                        ? '.zip'
                        : '.json,.toml,.txt,.cfg,.properties'
                    }
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) uploadExtraFile(f);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
              </div>

              {extras.length === 0 ? (
                <div className="pixel-well p-5 text-center text-xs" style={{ color: 'var(--vh-muted)' }}>
                  暂未上传客户端资源包或预设配置。
                </div>
              ) : (
                <div className="space-y-2">
                  {extras.map((item) => (
                    <div key={item.id} className="pixel-well p-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-sm flex flex-wrap items-center gap-2">
                          <span>{item.name}</span>
                          <span
                            className="text-[10px] font-pixel px-1.5 py-0.5 border border-black bg-black/40"
                            style={{ color: item.targetDir === 'resourcepacks' ? '#4ad7df' : '#f5b942' }}
                          >
                            {item.targetDir}/
                          </span>
                          <span
                            className="text-[10px] font-pixel px-1.5 py-0.5 border border-black bg-black/30"
                            style={{ color: item.overwriteExisting ? '#ff963e' : 'var(--vh-muted)' }}
                          >
                            {item.overwriteExisting ? '覆盖本地' : '保留本地'}
                          </span>
                        </div>
                        <div className="text-xs font-pixel mt-0.5 truncate" style={{ color: 'var(--vh-accent)' }}>
                          {item.fileName} · {(item.size / 1024).toFixed(1)} KB
                        </div>
                        <div className="text-[11px] font-pixel mt-0.5 truncate opacity-70">
                          SHA-256: {item.sha256}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <a href={item.downloadUrl} className="pixel-btn px-2.5 py-1.5 text-xs">
                          下载
                        </a>
                        <button
                          onClick={() => toggleExtraItem(item)}
                          className={`px-2.5 py-1.5 text-xs ${item.enabled ? 'pixel-btn-accent' : 'pixel-btn'}`}
                        >
                          {item.enabled ? '已启用分发' : '已停用'}
                        </button>
                        <button
                          onClick={() => deleteExtraItem(item)}
                          className="pixel-btn px-2.5 py-1.5 text-xs"
                          style={{ color: '#ff7a70' }}
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
