import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Search, Terminal, Trash2 } from 'lucide-react';
import type { GameLogEvent, GameStateEvent } from '../tauriApi';

interface LogConsoleProps {
  logs: GameLogEvent[];
  gameState: GameStateEvent;
  launchCommand: string | null;
  onClearLogs: () => void;
}

const LEVELS = ['ALL', 'INFO', 'WARN', 'ERROR', 'SYSTEM'] as const;
type FilterLevel = (typeof LEVELS)[number];

export default function LogConsole({
  logs,
  gameState,
  launchCommand,
  onClearLogs,
}: LogConsoleProps) {
  const [tab, setTab] = useState<'logs' | 'cmd'>('logs');
  const [levelFilter, setLevelFilter] = useState<FilterLevel>('ALL');
  const [query, setQuery] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((entry) => {
      if (levelFilter !== 'ALL' && entry.level !== levelFilter) return false;
      if (q && !entry.line.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [logs, levelFilter, query]);

  const lastLogId = filteredLogs.length > 0 ? filteredLogs[filteredLogs.length - 1].id : 0;

  useEffect(() => {
    if (tab === 'logs' && autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [lastLogId, filteredLogs.length, tab, autoScroll]);

  const handleCopy = async () => {
    const text =
      tab === 'cmd'
        ? launchCommand || ''
        : filteredLogs.map((l) => `[${l.timestamp}] [${l.level}] ${l.line}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable in restricted environments.
    }
  };

  const levelColor = (level: string) => {
    switch (level) {
      case 'ERROR':
        return '#ff6b6b';
      case 'WARN':
        return '#fbbf24';
      case 'SYSTEM':
        return 'var(--accent)';
      default:
        return 'var(--text)';
    }
  };

  return (
    <div className="pixel-well p-3 space-y-2">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <span
              className="inline-block w-2 h-2 border border-black"
              style={{
                background: gameState.running
                  ? '#53e08e'
                  : gameState.exitCode && gameState.exitCode !== 0
                    ? '#ff6b6b'
                    : 'var(--muted)',
              }}
            />
            <Terminal className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            <span style={{ color: 'var(--muted)' }}>
              {gameState.running
                ? `运行中 · PID ${gameState.pid}`
                : gameState.message || '控制台就绪'}
            </span>
          </div>
          <div className="flex gap-1">
            <button
              onClick={() => setTab('logs')}
              className={`px-2 py-0.5 text-[11px] ${tab === 'logs' ? 'pixel-btn-accent' : 'pixel-btn'}`}
            >
              实时日志 ({logs.length})
            </button>
            <button
              onClick={() => setTab('cmd')}
              className={`px-2 py-0.5 text-[11px] ${tab === 'cmd' ? 'pixel-btn-accent' : 'pixel-btn'}`}
            >
              启动参数 (-p/-cp)
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button onClick={handleCopy} className="pixel-btn px-2 py-0.5 text-[11px] flex items-center gap-1">
            <Copy className="w-3 h-3" /> {copied ? '已复制' : '复制'}
          </button>
          {tab === 'logs' && (
            <button
              onClick={onClearLogs}
              className="pixel-btn px-2 py-0.5 text-[11px] flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" /> 清空
            </button>
          )}
        </div>
      </div>

      {tab === 'logs' ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1">
              {LEVELS.map((lv) => (
                <button
                  key={lv}
                  onClick={() => setLevelFilter(lv)}
                  className={`px-1.5 py-0.5 text-[10px] font-mono ${
                    levelFilter === lv ? 'pixel-btn-accent' : 'pixel-btn'
                  }`}
                >
                  {lv}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3 h-3 absolute left-1.5 top-1/2 -translate-y-1/2 opacity-60" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="过滤关键词..."
                  className="pl-5 pr-2 py-0.5 text-[11px] bg-black/35 border border-black outline-none w-36"
                />
              </div>
              <label className="text-[10px] flex items-center gap-1 cursor-pointer" style={{ color: 'var(--muted)' }}>
                <input
                  type="checkbox"
                  checked={autoScroll}
                  onChange={(e) => setAutoScroll(e.target.checked)}
                />
                自动滚动
              </label>
            </div>
          </div>

          <div
            ref={scrollRef}
            data-testid="log-scroll-container"
            className="h-52 overflow-y-auto bg-black/45 border border-black p-2 font-mono text-[10.5px] leading-relaxed select-text"
          >
            {filteredLogs.length === 0 ? (
              <div className="h-full flex items-center justify-center opacity-55">
                {logs.length === 0
                  ? '点击「真·一键进游戏」后将在这里实时输出 Minecraft 启动与模组加载日志'
                  : '当前过滤条件下没有匹配的日志'}
              </div>
            ) : (
              filteredLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="whitespace-pre-wrap break-all"
                  style={{ color: levelColor(entry.level) }}
                >
                  <span className="opacity-50">[{entry.timestamp}]</span>{' '}
                  <span className="opacity-70">[{entry.level}]</span> {entry.line}
                </div>
              ))
            )}
          </div>
        </>
      ) : (
        <pre className="h-56 overflow-auto bg-black/45 border border-black p-2 font-mono text-[10px] whitespace-pre-wrap break-all opacity-90 select-text">
          {launchCommand || '尚未生成真实启动参数；点击「仅同步与准备环境」或「真·一键进游戏」后查看完整 -p / -cp / -javaagent 指令。'}
        </pre>
      )}
    </div>
  );
}
