import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  Play,
  RefreshCw,
  Shield,
  Shirt,
  Sparkles,
  Square,
  UserPlus,
  Wrench,
} from 'lucide-react';
import LogConsole from './components/LogConsole';
import ServerStatusCard from './components/ServerStatusCard';
import ShopDrawer from './components/ShopDrawer';
import SkinCanvas from './components/SkinCanvas';
import WardrobeDrawer from './components/WardrobeDrawer';
import {
  detectJavaRuntimes,
  fetchManifest,
  getGameLogs,
  getGameStatus,
  getLauncherState,
  installJava21,
  isTauriRuntime,
  loginAccount,
  onBootstrapProgress,
  onGameLog,
  onGameState,
  oneClickLaunch,
  prepareAndSync,
  refreshPlayerProfile,
  registerAccount,
  saveLauncherState,
  stopGame,
  updatePlayerProfile,
  type AuthProfile,
  type BootstrapProgress,
  type DistributionManifest,
  type GameLogEvent,
  type GameStateEvent,
  type JavaDetectionReport,
  type LoaderKind,
  type RuntimeSummary,
  type SavedServer,
} from './tauriApi';

const THEMES = [
  { id: 'CLASSIC_OAK', label: '橡木' },
  { id: 'DEEPSLATE_NIGHT', label: '深岩' },
  { id: 'AMBER_FORGE', label: '琥珀' },
  { id: 'EMERALD_VALE', label: '翡翠' },
] as const;

type AccountTab = 'yggdrasil' | 'register' | 'offline';

export default function App() {
  const [panelUrl, setPanelUrl] = useState('http://127.0.0.1:3800');
  const [loader, setLoader] = useState<LoaderKind>('hybrid');
  const [theme, setTheme] = useState('CLASSIC_OAK');
  const [memoryMb, setMemoryMb] = useState(4096);
  const [serverAddress, setServerAddress] = useState('');
  const [savedServers, setSavedServers] = useState<SavedServer[]>([]);
  const [autoConnect, setAutoConnect] = useState(true);
  const [javaPath, setJavaPath] = useState('');
  const [javaReport, setJavaReport] = useState<JavaDetectionReport | null>(null);
  const [mode, setMode] = useState<AccountTab>('yggdrasil');
  const [username, setUsername] = useState('VoxelPlayer');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [shopOpen, setShopOpen] = useState(false);
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const [nickDraft, setNickDraft] = useState('');
  const [manifest, setManifest] = useState<DistributionManifest | null>(null);
  const [runtimeSummary, setRuntimeSummary] = useState<RuntimeSummary | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [progress, setProgress] = useState<BootstrapProgress | null>(null);
  const [launchCmd, setLaunchCmd] = useState<string | null>(null);
  const [busy, setBusy] = useState<'idle' | 'prepare' | 'launch' | 'stop' | 'java-install'>('idle');
  const [logs, setLogs] = useState<GameLogEvent[]>([]);
  const [gameState, setGameState] = useState<GameStateEvent>({
    running: false,
    pid: null,
    loader: null,
    exitCode: null,
    message: '就绪',
  });

  const inTauri = isTauriRuntime();

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    getLauncherState().then((s) => {
      setPanelUrl(s.panelUrl);
      setLoader(s.loader);
      setTheme(s.theme);
      setMemoryMb(s.memoryMb);
      setServerAddress(s.serverAddress);
      setSavedServers(Array.isArray(s.savedServers) ? s.savedServers : []);
      setAutoConnect(s.autoConnect !== false);
      setJavaPath(s.javaPath || '');
      setProfile(s.profile);
      setUsername(s.profile?.displayName || s.profile?.username || 'VoxelPlayer');
      setNickDraft(s.profile?.displayName || '');
      setMode(s.profile?.mode === 'yggdrasil' ? 'yggdrasil' : 'offline');
      if (s.profile?.mode === 'yggdrasil' && isTauriRuntime()) {
        refreshPlayerProfile()
          .then((fresh) => {
            setProfile(fresh);
            setNickDraft(fresh.displayName || '');
          })
          .catch(() => {});
      }
    });
    detectJavaRuntimes().then(setJavaReport).catch(() => {});
    getGameLogs().then(setLogs).catch(() => {});
    getGameStatus().then(setGameState).catch(() => {});

    let active = true;
    const unsubs: Array<() => void> = [];
    onBootstrapProgress((p) => {
      if (active) setProgress(p);
    }).then((u) => unsubs.push(u));
    onGameLog((evt) => {
      if (active) {
        setLogs((prev) => {
          const next = [...prev, evt];
          return next.length > 800 ? next.slice(next.length - 800) : next;
        });
      }
    }).then((u) => unsubs.push(u));
    onGameState((st) => {
      if (active) setGameState(st);
    }).then((u) => unsubs.push(u));

    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, []);

  useEffect(() => {
    fetchManifest(loader)
      .then((d) => setManifest(d))
      .catch(() => setManifest(null));
  }, [loader, panelUrl]);

  const persistCurrentSettings = async (override?: {
    javaPath?: string;
    serverAddress?: string;
    savedServers?: SavedServer[];
  }) => {
    const jp = override?.javaPath !== undefined ? override.javaPath : javaPath;
    const addr = override?.serverAddress !== undefined ? override.serverAddress : serverAddress;
    const srvs = override?.savedServers !== undefined ? override.savedServers : savedServers;
    const saved = await saveLauncherState({
      panelUrl,
      loader,
      memoryMb,
      serverAddress: addr,
      savedServers: srvs,
      theme,
      javaPath: jp.trim() ? jp.trim() : null,
      autoConnect,
    });
    if (saved?.profile) {
      setProfile(saved.profile);
      if (saved.profile.mode !== 'yggdrasil') {
        setNickDraft(saved.profile.displayName || saved.profile.username);
      }
    }
    if (Array.isArray(saved?.savedServers)) {
      setSavedServers(saved.savedServers);
    }
  };

  const handleRescanJava = async (overridePath?: string) => {
    try {
      await persistCurrentSettings(overridePath !== undefined ? { javaPath: overridePath } : undefined);
      const report = await detectJavaRuntimes();
      setJavaReport(report);
    } catch (e: unknown) {
      setStatusMsg(`Java 探测失败: ${String(e)}`);
    }
  };

  const handleInstallJava21 = async () => {
    try {
      setBusy('java-install');
      setStatusMsg('正在从 Eclipse Adoptium 下载便携版 Java 21 (JRE)...');
      const res = await installJava21();
      setJavaPath('');
      await persistCurrentSettings({ javaPath: '' });
      const report = await detectJavaRuntimes();
      setJavaReport(report);
      setStatusMsg(
        res.alreadyInstalled
          ? `已检测到便携版 Java 21 (${res.version})，无需重复下载`
          : `便携版 Java 21 安装完成！(${res.version} → ${res.installDir})`,
      );
    } catch (e: unknown) {
      setStatusMsg(`便携版 Java 21 安装失败: ${String(e)}`);
    } finally {
      setBusy('idle');
    }
  };

  const handleSelectServerAddress = async (addr: string) => {
    setServerAddress(addr);
    try {
      await persistCurrentSettings({ serverAddress: addr });
    } catch {
      // ignore preview mode errors
    }
  };

  const handleUpdateSavedServers = async (next: SavedServer[]) => {
    setSavedServers(next);
    try {
      await persistCurrentSettings({ savedServers: next });
    } catch {
      // ignore preview mode errors
    }
  };

  const handleAddAndSelectServer = async (next: SavedServer[], addr: string) => {
    setSavedServers(next);
    setServerAddress(addr);
    try {
      await persistCurrentSettings({ savedServers: next, serverAddress: addr });
    } catch {
      // ignore preview mode errors
    }
  };

  const handleLoginOrRegister = async () => {
    try {
      await persistCurrentSettings();
      if (mode === 'register') {
        setStatusMsg('正在注册并创建中文昵称...');
        const next = await registerAccount(username, displayName, password);
        setProfile(next);
        setNickDraft(next.displayName || next.username);
        setMode('yggdrasil');
        setStatusMsg(
          `注册成功并自动登录：${next.displayName || next.username} (协议 ID: ${next.username} · 初始星币 ${next.starCoins})`,
        );
      } else {
        setStatusMsg('正在验证账号...');
        const next = await loginAccount(mode, username, password);
        setProfile(next);
        setNickDraft(next.displayName || next.username);
        setStatusMsg(
          `已登录: ${next.displayName || next.username} (${next.mode === 'yggdrasil' ? `外置 · ${next.starCoins} 星币` : '离线'})`,
        );
      }
    } catch (e: unknown) {
      setStatusMsg(`${mode === 'register' ? '注册' : '登录'}失败: ${String(e)}`);
    }
  };

  const handleUpdateChineseNick = async () => {
    if (!nickDraft.trim()) return;
    try {
      const next = await updatePlayerProfile(nickDraft.trim(), undefined);
      setProfile(next);
      setStatusMsg(`中文昵称已更新为「${next.displayName}」（已同步到游戏服务端）`);
    } catch (e: unknown) {
      setStatusMsg(`改名失败: ${String(e)}`);
    }
  };

  const handlePrepare = async () => {
    try {
      setBusy('prepare');
      setStatusMsg('正在准备 MC 1.21.1 运行时并同步服务端必需模组...');
      await persistCurrentSettings();
      const res = await prepareAndSync(loader);
      setManifest(res.manifest);
      setRuntimeSummary(res.runtime);
      setLaunchCmd(res.launchCommand);
      setStatusMsg(
        `环境就绪！${res.runtime.versionId} · 模组下载 ${res.report.downloaded.length}/校验 ${res.report.verified.length} · classpath ${res.runtime.classpathCount}`,
      );
    } catch (e: unknown) {
      setStatusMsg(`准备失败: ${String(e)}`);
    } finally {
      setBusy('idle');
    }
  };

  const handleOneClickLaunch = async () => {
    try {
      setBusy('launch');
      setStatusMsg(`正在自动拉取服务端模组并一键直连 ${loader.toUpperCase()} 1.21.1...`);
      await persistCurrentSettings();
      const res = await oneClickLaunch(loader);
      setRuntimeSummary(res.runtime);
      setLaunchCmd(res.launchCommand);
      setStatusMsg(
        `已拉起游戏进程 PID ${res.pid} (${res.runtime.versionId})${autoConnect ? ` · 直连 ${serverAddress.trim() || manifest?.defaultServerAddress || '默认服'}` : ''}`,
      );
    } catch (e: unknown) {
      setStatusMsg(`启动失败: ${String(e)}`);
    } finally {
      setBusy('idle');
    }
  };

  const handleStopGame = async () => {
    try {
      setBusy('stop');
      await stopGame();
      setStatusMsg('已发送停止信号');
    } catch (e: unknown) {
      setStatusMsg(`停止失败: ${String(e)}`);
    } finally {
      setBusy('idle');
    }
  };

  const recJava = javaReport?.recommended;
  const javaBadgeColor = !recJava
    ? '#ff6b6b'
    : recJava.majorVersion === 21
      ? '#53e08e'
      : '#fbbf24';
  const serverLiveModsCount =
    manifest?.mods?.filter((m) => m.source === 'server-live').length ?? 0;
  const extrasCount =
    manifest?.extras?.filter((e) => e.enabled || e.required).length ?? 0;

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-4xl pixel-panel p-5 space-y-3.5">
        {/* Hero */}
        <div
          className="pixel-well p-4 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundImage:
              'linear-gradient(135deg, rgba(232,185,76,0.14), rgba(74,215,223,0.08))',
          }}
        >
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-wider" style={{ color: 'var(--accent)' }}>
                VOXELHAVEN · 体素秘境
              </h1>
              <span className="px-2 py-0.5 text-[10px] font-mono border border-black bg-black/40 flex items-center gap-1">
                <Cpu className="w-3 h-3" style={{ color: 'var(--accent)' }} />
                {inTauri ? 'TAURI v2 + RUST' : 'UI PREVIEW'}
              </span>
            </div>
            <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
              中文昵称注册登录 · 统一星币披风商城 · 自动拉取服务端必需模组并直连进服
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {THEMES.map((t) => (
              <button
                key={t.id}
                onClick={() => setTheme(t.id)}
                className={`px-2 py-1 text-xs ${theme === t.id ? 'pixel-btn-accent' : 'pixel-btn'}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Loader switch */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {([
            { id: 'hybrid', title: 'HYBRID 1.21.1', desc: 'NeoForge + Fabric 同装混跑 · 推荐' },
            { id: 'neoforge', title: 'NEOFORGE 1.21.1', desc: '纯 NeoForge 原生生态' },
            { id: 'fabric', title: 'FABRIC 1.21.1', desc: '纯 Fabric 轻量极速' },
          ] as const).map((ldr) => (
            <button
              key={ldr.id}
              onClick={() => setLoader(ldr.id)}
              className={`p-3 text-left ${loader === ldr.id ? 'pixel-btn-accent' : 'pixel-btn'}`}
            >
              <div className="text-sm font-bold">{ldr.title}</div>
              <div className="text-[11px] opacity-85 mt-0.5">{ldr.desc}</div>
            </button>
          ))}
        </div>

        {/* Java 21 & Runtime Diagnostics Bar */}
        <div className="pixel-well px-3.5 py-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span
                className="inline-block w-2.5 h-2.5 border border-black"
                style={{ background: javaBadgeColor }}
              />
              <span className="font-semibold">Java 运行时：</span>
              <span className="font-mono text-[11px]">
                {recJava
                  ? `Java ${recJava.majorVersion} (${recJava.vendor} · ${recJava.versionString})`
                  : '未检测到 Java 21+'}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--muted)' }}>
              {runtimeSummary && (
                <span>
                  {runtimeSummary.versionId} · cp:{runtimeSummary.classpathCount} · mp:
                  {runtimeSummary.modulePathCount}
                  {runtimeSummary.authlibVersion
                    ? ` · authlib v${runtimeSummary.authlibVersion}`
                    : ''}
                </span>
              )}
              {(!recJava || recJava.majorVersion !== 21) && (
                <button
                  onClick={handleInstallJava21}
                  disabled={!inTauri || busy !== 'idle'}
                  className="pixel-btn-accent px-2 py-0.5 text-[11px] flex items-center gap-1 disabled:opacity-55"
                >
                  {busy === 'java-install' ? (
                    <RefreshCw className="w-3 h-3 animate-spin" />
                  ) : (
                    <Download className="w-3 h-3" />
                  )}
                  {busy === 'java-install' ? '安装中...' : '一键安装便携 Java 21'}
                </button>
              )}
              <button
                onClick={() => handleRescanJava()}
                className="pixel-btn px-2 py-0.5 text-[11px] flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> 重新探测
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={javaPath}
              onChange={(e) => {
                setJavaPath(e.target.value);
                handleRescanJava(e.target.value);
              }}
              className="px-2 py-1 text-[11px] bg-black/35 border border-black outline-none max-w-xs"
            >
              <option value="">自动选择（优先 Java 21）</option>
              {javaReport?.candidates.map((c) => (
                <option key={c.path} value={c.path}>
                  Java {c.majorVersion} · {c.vendor} ({c.source})
                </option>
              ))}
            </select>
            <input
              value={javaPath}
              onChange={(e) => setJavaPath(e.target.value)}
              onBlur={() => handleRescanJava()}
              placeholder="可选：自定义 java 可执行文件路径"
              className="flex-1 min-w-[200px] px-2 py-1 text-[11px] font-mono bg-black/35 border border-black outline-none"
            />
          </div>

          {javaReport?.warning && (
            <div className="text-[11px] flex items-center gap-1.5" style={{ color: '#fbbf24' }}>
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{javaReport.warning}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* Account Card: Login / Register (Chinese Name) / StarCoin Shop */}
          <div className="pixel-well p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--muted)' }}>
                <SkinCanvas
                  skinUrl={profile?.skinUrl}
                  panelUrl={panelUrl}
                  skinModel={profile?.skinModel}
                  mode="head"
                  className="w-5 h-5 border border-black shrink-0"
                  title={profile?.displayName || profile?.username || '头像'}
                />
                <span>玩家账号与中文昵称</span>
              </div>
              {profile?.mode === 'yggdrasil' && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setWardrobeOpen(true)}
                    className="pixel-btn px-2 py-0.5 text-[10.5px] flex items-center gap-1"
                  >
                    <Shirt className="w-3 h-3" /> 衣橱
                  </button>
                  <button
                    onClick={() => setShopOpen(true)}
                    className="pixel-btn-accent px-2 py-0.5 text-[10.5px] flex items-center gap-1"
                  >
                    <Sparkles className="w-3 h-3" /> 商城 · {profile.starCoins} 币
                  </button>
                </div>
              )}
            </div>

            <div className="flex gap-1.5">
              <button
                onClick={() => setMode('yggdrasil')}
                className={`flex-1 py-1 text-[11px] flex items-center justify-center gap-1 ${
                  mode === 'yggdrasil' ? 'pixel-btn-accent' : 'pixel-btn'
                }`}
              >
                <Shield className="w-3 h-3" /> 登录
              </button>
              <button
                onClick={() => setMode('register')}
                className={`flex-1 py-1 text-[11px] flex items-center justify-center gap-1 ${
                  mode === 'register' ? 'pixel-btn-accent' : 'pixel-btn'
                }`}
              >
                <UserPlus className="w-3 h-3" /> 注册
              </button>
              <button
                onClick={() => setMode('offline')}
                className={`flex-1 py-1 text-[11px] ${
                  mode === 'offline' ? 'pixel-btn-accent' : 'pixel-btn'
                }`}
              >
                离线
              </button>
            </div>

            {mode === 'register' ? (
              <>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="中文昵称（必填，如：星辰旅人）"
                  className="w-full px-2.5 py-1.5 text-xs bg-black/30 border border-black outline-none"
                />
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="英文游戏 ID（可选，留空自动生成 vh_xxxx）"
                  className="w-full px-2.5 py-1.5 text-xs bg-black/30 border border-black outline-none"
                />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="登录密码（至少 6 位）"
                  className="w-full px-2.5 py-1.5 text-xs bg-black/30 border border-black outline-none"
                />
              </>
            ) : (
              <>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={mode === 'yggdrasil' ? '中文昵称或英文游戏 ID' : '离线玩家名'}
                  className="w-full px-2.5 py-1.5 text-xs bg-black/30 border border-black outline-none"
                />
                {mode === 'yggdrasil' && (
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Yggdrasil 账号密码"
                    className="w-full px-2.5 py-1.5 text-xs bg-black/30 border border-black outline-none"
                  />
                )}
              </>
            )}

            <button onClick={handleLoginOrRegister} className="w-full pixel-btn py-1.5 text-xs">
              {mode === 'register'
                ? '注册并自动登录（送 100 星币）'
                : `登录 / 切换账号 (${profile?.displayName || profile?.username || username})`}
            </button>

            {profile?.mode === 'yggdrasil' && (
              <div className="flex items-center gap-1.5 pt-1">
                <input
                  value={nickDraft}
                  onChange={(e) => setNickDraft(e.target.value)}
                  placeholder="修改游戏内中文昵称"
                  className="flex-1 px-2 py-1 text-[11px] bg-black/35 border border-black outline-none"
                />
                <button
                  onClick={handleUpdateChineseNick}
                  className="pixel-btn px-2 py-1 text-[11px] whitespace-nowrap"
                >
                  改名
                </button>
              </div>
            )}
          </div>

          {/* Memory & Server */}
          <div className="pixel-well p-3.5 space-y-2">
            <div className="text-xs font-semibold flex items-center justify-between" style={{ color: 'var(--muted)' }}>
              <span>JVM 内存与分发/直连地址</span>
              {manifest?.serverLiveOnline && (
                <span className="text-[10px] px-1.5 py-0.5 border border-black" style={{ color: '#53e08e' }}>
                  服务端模组实时在线
                </span>
              )}
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span>分配内存</span>
                <span style={{ color: 'var(--accent)' }}>{memoryMb} MB</span>
              </div>
              <input
                type="range"
                min={1024}
                max={8192}
                step={512}
                value={memoryMb}
                onChange={(e) => setMemoryMb(Number(e.target.value))}
                className="w-full"
              />
            </div>
            <input
              value={panelUrl}
              onChange={(e) => setPanelUrl(e.target.value)}
              placeholder="Web 分发后台 (http://127.0.0.1:3800)"
              className="w-full px-2.5 py-1.5 text-xs bg-black/30 border border-black outline-none"
            />
            <div className="flex items-center gap-2">
              <input
                value={serverAddress}
                onChange={(e) => setServerAddress(e.target.value)}
                placeholder={`留空自动使用清单默认服 (${manifest?.defaultServerAddress || '127.0.0.1:25565'})`}
                className="flex-1 px-2.5 py-1.5 text-xs bg-black/30 border border-black outline-none"
              />
              <label
                className="text-[11px] flex items-center gap-1 whitespace-nowrap cursor-pointer"
                style={{ color: 'var(--muted)' }}
                title="默认开启：启动后自动拉取必需模组并直连服务器"
              >
                <input
                  type="checkbox"
                  checked={autoConnect}
                  onChange={(e) => setAutoConnect(e.target.checked)}
                />
                自动直连
              </label>
            </div>
            <ServerStatusCard
              activeAddress={serverAddress}
              defaultAddress={manifest?.defaultServerAddress || ''}
              savedServers={savedServers}
              onSelectAddress={handleSelectServerAddress}
              onUpdateSavedServers={handleUpdateSavedServers}
              onAddAndSelectServer={handleAddAndSelectServer}
            />
            <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
              必装/分发模组: {manifest?.mods?.length ?? 0} 个
              {serverLiveModsCount > 0 ? `（含服务端实时拉取 ${serverLiveModsCount} 个）` : ''}
              {extrasCount > 0 ? ` · 资源包/预设 ${extrasCount} 项` : ''}
            </div>
            {manifest?.mods && manifest.mods.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {manifest.mods.slice(0, 6).map((m) => (
                  <span
                    key={m.id}
                    className="text-[10px] px-1.5 py-0.5 border border-black bg-black/35 font-mono"
                    title={m.fileName}
                    style={
                      m.source === 'server-live'
                        ? { borderColor: 'var(--accent)', color: 'var(--accent)' }
                        : undefined
                    }
                  >
                    {m.source === 'server-live'
                      ? 'SERVER'
                      : m.modLoader === 'hybrid-core'
                        ? 'CORE'
                        : (m.modLoader || 'MOD').toUpperCase()}
                    : {m.id}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {gameState.running ? (
            <button
              onClick={handleStopGame}
              disabled={busy === 'stop'}
              className="sm:col-span-2 py-3 text-sm font-bold border-2 border-black flex items-center justify-center gap-2 cursor-pointer"
              style={{ background: '#d94848', color: '#fff' }}
            >
              <Square className="w-4 h-4" />
              {busy === 'stop' ? '正在停止游戏...' : `停止游戏 (PID ${gameState.pid})`}
            </button>
          ) : (
            <button
              onClick={handleOneClickLaunch}
              disabled={!inTauri || busy !== 'idle'}
              className="sm:col-span-2 pixel-btn-accent py-3 text-sm flex items-center justify-center gap-2 disabled:opacity-55"
            >
              {busy === 'launch' ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4" />
              )}
              {busy === 'launch'
                ? '正在拉取服务端模组并启动...'
                : autoConnect
                  ? `一键同步模组并直连进服 (${loader.toUpperCase()})`
                  : `真·一键进游戏 (${loader.toUpperCase()} 1.21.1)`}
            </button>
          )}
          <button
            onClick={handlePrepare}
            disabled={!inTauri || busy !== 'idle' || gameState.running}
            className="pixel-btn py-3 text-sm flex items-center justify-center gap-1.5 disabled:opacity-55"
          >
            {busy === 'prepare' ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Wrench className="w-4 h-4" />
            )}
            仅同步与准备环境
          </button>
        </div>

        {/* Live Progress Bar */}
        {progress && (busy !== 'idle' || progress.stage === 'done') && (
          <div className="pixel-well p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="truncate pr-2">
                <span className="font-mono uppercase mr-1.5" style={{ color: 'var(--accent)' }}>
                  [{progress.stage}]
                </span>
                {progress.message}
              </span>
              <span className="font-mono shrink-0" style={{ color: 'var(--accent)' }}>
                {progress.total > 1 ? `${progress.current}/${progress.total} · ` : ''}
                {progress.percent.toFixed(0)}%
              </span>
            </div>
            <div className="h-2.5 bg-black/50 border border-black overflow-hidden">
              <div
                className="h-full transition-all duration-150"
                style={{
                  width: `${Math.max(2, Math.min(100, progress.percent))}%`,
                  background: 'var(--accent)',
                }}
              />
            </div>
          </div>
        )}

        {statusMsg && (
          <div className="pixel-well px-3 py-2 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Real-time Game Log Console */}
        <LogConsole
          logs={logs}
          gameState={gameState}
          launchCommand={launchCmd}
          onClearLogs={() => setLogs([])}
        />
      </div>

      {shopOpen && profile && (
        <ShopDrawer
          profile={profile}
          panelUrl={panelUrl}
          onProfileUpdate={(next) => {
            setProfile(next);
            setNickDraft(next.displayName || next.username);
          }}
          onClose={() => setShopOpen(false)}
        />
      )}

      {wardrobeOpen && profile && (
        <WardrobeDrawer
          profile={profile}
          panelUrl={panelUrl}
          onProfileUpdate={(next) => {
            setProfile(next);
            setNickDraft(next.displayName || next.username);
          }}
          onOpenShop={() => {
            setWardrobeOpen(false);
            setShopOpen(true);
          }}
          onClose={() => setWardrobeOpen(false)}
        />
      )}
    </div>
  );
}
