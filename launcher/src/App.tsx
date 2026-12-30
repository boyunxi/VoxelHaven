import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, Play, RefreshCw, Shield, Terminal, User } from 'lucide-react';
import {
  fetchManifest,
  getLauncherState,
  isTauriRuntime,
  launchGame,
  loginAccount,
  saveLauncherState,
  syncAndPrepare,
  type AuthProfile,
  type DistributionManifest,
  type LoaderKind,
} from './tauriApi';

const THEMES = [
  { id: 'CLASSIC_OAK', label: '橡木' },
  { id: 'DEEPSLATE_NIGHT', label: '深岩' },
  { id: 'AMBER_FORGE', label: '琥珀' },
  { id: 'EMERALD_VALE', label: '翡翠' },
] as const;

export default function App() {
  const [panelUrl, setPanelUrl] = useState('http://127.0.0.1:3800');
  const [loader, setLoader] = useState<LoaderKind>('hybrid');
  const [theme, setTheme] = useState('CLASSIC_OAK');
  const [memoryMb, setMemoryMb] = useState(3072);
  const [serverAddress, setServerAddress] = useState('127.0.0.1:25565');
  const [mode, setMode] = useState<'offline' | 'yggdrasil'>('offline');
  const [username, setUsername] = useState('VoxelPlayer');
  const [password, setPassword] = useState('');
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [manifest, setManifest] = useState<DistributionManifest | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [launchCmd, setLaunchCmd] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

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
      setProfile(s.profile);
      setUsername(s.profile?.username || 'VoxelPlayer');
      setMode(s.profile?.mode || 'offline');
    });
  }, []);

  useEffect(() => {
    fetchManifest(loader)
      .then((d) => setManifest(d))
      .catch(() => setManifest(null));
  }, [loader, panelUrl]);

  const handleLogin = async () => {
    try {
      setStatusMsg('正在验证账号...');
      await saveLauncherState({ panelUrl });
      const next = await loginAccount(mode, username, password);
      setProfile(next);
      setStatusMsg(`已切换账号: ${next.username} (${next.mode === 'yggdrasil' ? 'Yggdrasil 外置' : '离线'})`);
    } catch (e: any) {
      setStatusMsg(`登录失败: ${String(e)}`);
    }
  };

  const handleSync = async () => {
    try {
      setSyncing(true);
      setStatusMsg('正在通过 Rust 核心校验 SHA-256 并同步模组...');
      await saveLauncherState({ panelUrl, loader, memoryMb, serverAddress, theme });
      const res = await syncAndPrepare(loader);
      setManifest(res.manifest);
      setLaunchCmd(res.launchCommand);
      setStatusMsg(
        `同步完成！下载 ${res.report.downloaded.length} 个 · 校验通过 ${res.report.verified.length} 个 · 清理 ${res.report.removed.length} 个`,
      );
    } catch (e: any) {
      setStatusMsg(`同步失败: ${String(e)}`);
    } finally {
      setSyncing(false);
    }
  };

  const handleLaunch = async () => {
    try {
      const res = await launchGame(loader);
      setLaunchCmd(res.launchCommand);
      setStatusMsg(`已拉起游戏进程 PID ${res.pid}`);
    } catch (e: any) {
      setStatusMsg(`启动失败: ${String(e)}`);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-3xl pixel-panel p-5 space-y-4">
        {/* Hero */}
        <div
          className="pixel-well p-4 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundImage: 'linear-gradient(135deg, rgba(232,185,76,0.14), rgba(74,215,223,0.08))',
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
              原生跨平台定制启动器 · Minecraft 1.21.1 双加载器 SHA-256 增量同步
            </p>
          </div>
          <div className="flex gap-1.5">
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

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Account Card */}
          <div className="pixel-well p-4 space-y-2.5">
            <div className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--muted)' }}>
              <User className="w-3.5 h-3.5" /> 玩家账号与 Yggdrasil 登录
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setMode('offline')}
                className={`flex-1 py-1.5 text-xs ${mode === 'offline' ? 'pixel-btn-accent' : 'pixel-btn'}`}
              >
                离线模式
              </button>
              <button
                onClick={() => setMode('yggdrasil')}
                className={`flex-1 py-1.5 text-xs flex items-center justify-center gap-1 ${
                  mode === 'yggdrasil' ? 'pixel-btn-accent' : 'pixel-btn'
                }`}
              >
                <Shield className="w-3 h-3" /> 外置登录
              </button>
            </div>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="玩家用户名"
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
            <button onClick={handleLogin} className="w-full pixel-btn py-1.5 text-xs">
              保存账号 ({profile?.username || username})
            </button>
          </div>

          {/* Memory & Server */}
          <div className="pixel-well p-4 space-y-2.5">
            <div className="text-xs font-semibold" style={{ color: 'var(--muted)' }}>
              JVM 内存与分发/直连地址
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
            <input
              value={serverAddress}
              onChange={(e) => setServerAddress(e.target.value)}
              placeholder="服务器直连地址 (127.0.0.1:25565)"
              className="w-full px-2.5 py-1.5 text-xs bg-black/30 border border-black outline-none"
            />
            <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
              远端清单模组数: {manifest?.mods?.length ?? 0} 个 · 版本 v{manifest?.manifestVersion ?? '1.1.0'}
            </div>
            {manifest?.mods && manifest.mods.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {manifest.mods.slice(0, 6).map((m) => (
                  <span
                    key={m.id}
                    className="text-[10px] px-1.5 py-0.5 border border-black bg-black/35 font-mono"
                    title={m.fileName}
                  >
                    {m.modLoader === 'hybrid-core'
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
          <button
            onClick={handleSync}
            disabled={syncing}
            className="sm:col-span-2 pixel-btn-accent py-3 text-sm flex items-center justify-center gap-2"
          >
            {syncing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            {syncing ? 'Rust 核心校验同步中...' : `同步 ${loader.toUpperCase()} 1.21.1 模组并预览启动指令`}
          </button>
          <button
            onClick={handleLaunch}
            disabled={!inTauri}
            className="pixel-btn py-3 text-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Play className="w-4 h-4" /> 直接启动
          </button>
        </div>

        {statusMsg && (
          <div className="pixel-well px-3 py-2 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <span>{statusMsg}</span>
          </div>
        )}

        {launchCmd && (
          <div className="pixel-well p-3 space-y-1">
            <div className="text-[11px] flex items-center gap-1" style={{ color: 'var(--muted)' }}>
              <Terminal className="w-3 h-3" /> Rust JVM 构建器输出（含 Authlib-Injector / 快速直连）
            </div>
            <pre className="text-[10px] overflow-x-auto whitespace-pre-wrap opacity-90">{launchCmd}</pre>
          </div>
        )}
      </div>
    </div>
  );
}
