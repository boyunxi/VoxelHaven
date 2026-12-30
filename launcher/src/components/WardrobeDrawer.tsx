import React, { useEffect, useState } from 'react';
import { RotateCw, Shirt, Sparkles, Trash2, Upload, X } from 'lucide-react';
import SkinCanvas from './SkinCanvas';
import {
  resetPlayerSkin,
  setPlayerSkinModel,
  uploadPlayerSkin,
  type AuthProfile,
} from '../tauriApi';

interface WardrobeDrawerProps {
  profile: AuthProfile;
  panelUrl: string;
  onProfileUpdate: (next: AuthProfile) => void;
  onOpenShop: () => void;
  onClose: () => void;
}

const PNG_MAX_BYTES = 2 * 1024 * 1024;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function validateLocalPng(bytes: Uint8Array): string | null {
  if (bytes.length > PNG_MAX_BYTES) {
    return 'PNG 文件超过 2MB 上限，请压缩后再试';
  }
  if (bytes.length < 24) {
    return '文件过小，不是有效的 PNG 皮肤图片';
  }
  for (let i = 0; i < PNG_MAGIC.length; i++) {
    if (bytes[i] !== PNG_MAGIC[i]) {
      return '请上传标准 PNG 格式的 Minecraft 皮肤文件';
    }
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const w = view.getUint32(16, false);
  const h = view.getUint32(20, false);
  const valid =
    (w === 64 && h === 64) ||
    (w === 64 && h === 32) ||
    (w === 128 && h === 128);
  if (!valid) {
    return `皮肤尺寸不合法 (${w}×${h})，仅支持 64×64、64×32 或 128×128`;
  }
  return null;
}

export default function WardrobeDrawer({
  profile,
  panelUrl,
  onProfileUpdate,
  onOpenShop,
  onClose,
}: WardrobeDrawerProps) {
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [model, setModel] = useState<'default' | 'slim'>(
    profile.skinModel === 'slim' ? 'slim' : 'default',
  );
  const [pendingBase64, setPendingBase64] = useState<string | null>(null);
  const [pendingDataUrl, setPendingDataUrl] = useState<string | null>(null);
  const [pendingName, setPendingName] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<'idle' | 'upload' | 'model' | 'reset'>('idle');

  useEffect(() => {
    setModel(profile.skinModel === 'slim' ? 'slim' : 'default');
  }, [profile.skinModel]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const err = validateLocalPng(buf);
      if (err) {
        setMsg(err);
        return;
      }
      const b64 = bytesToBase64(buf);
      setPendingBase64(b64);
      setPendingDataUrl(`data:image/png;base64,${b64}`);
      setPendingName(file.name);
      setMsg(`已加载「${file.name}」，点击「上传并应用皮肤」同步到服务器`);
    } catch (err) {
      setMsg(`读取图片失败: ${String(err)}`);
    }
  };

  const handleUpload = async () => {
    if (!pendingBase64) return;
    try {
      setBusy('upload');
      const next = await uploadPlayerSkin(pendingBase64, model);
      onProfileUpdate(next);
      setPendingBase64(null);
      setPendingDataUrl(null);
      setPendingName(null);
      setMsg('皮肤已上传并同步！进入服务器即可看到新形象');
    } catch (err) {
      setMsg(`上传失败: ${String(err)}`);
    } finally {
      setBusy('idle');
    }
  };

  const handleSwitchModel = async (nextModel: 'default' | 'slim') => {
    setModel(nextModel);
    if (pendingBase64) return; // Will be sent together when uploading pending skin.
    try {
      setBusy('model');
      const next = await setPlayerSkinModel(nextModel);
      onProfileUpdate(next);
      setMsg(`已切换为 ${nextModel === 'slim' ? '纤细模型 (Alex)' : '经典模型 (Steve)'}`);
    } catch (err) {
      setMsg(`切换模型失败: ${String(err)}`);
    } finally {
      setBusy('idle');
    }
  };

  const handleReset = async () => {
    try {
      setBusy('reset');
      const next = await resetPlayerSkin();
      onProfileUpdate(next);
      setPendingBase64(null);
      setPendingDataUrl(null);
      setPendingName(null);
      setMsg('已恢复默认皮肤');
    } catch (err) {
      setMsg(`重置失败: ${String(err)}`);
    } finally {
      setBusy('idle');
    }
  };

  const previewSkinUrl = pendingDataUrl || profile.skinUrl || null;

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl pixel-panel p-4 space-y-3.5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shirt className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-sm font-bold" style={{ color: 'var(--accent)' }}>
              玩家衣橱 · 皮肤与披风预览
            </h2>
            <span className="px-2 py-0.5 text-[10.5px] bg-black/40 border border-black font-mono">
              {profile.displayName || profile.username}
            </span>
          </div>
          <button onClick={onClose} className="pixel-btn px-2 py-1 text-xs flex items-center gap-1">
            <X className="w-3.5 h-3.5" /> 关闭
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[190px_1fr] gap-4">
          {/* Preview Column */}
          <div className="pixel-well p-3 flex flex-col items-center justify-between gap-2.5">
            <div className="text-[11px] font-mono" style={{ color: 'var(--muted)' }}>
              {facing === 'front' ? '正面视图' : '背面视图'} ·{' '}
              {model === 'slim' ? 'SLIM' : 'CLASSIC'}
            </div>
            <div className="border-2 border-black bg-[#18120e] p-2">
              <SkinCanvas
                skinUrl={previewSkinUrl}
                capeUrl={profile.capeUrl}
                panelUrl={panelUrl}
                skinModel={model}
                mode="body"
                facing={facing}
                className="w-32 h-[208px] block"
                title={profile.displayName || profile.username}
              />
            </div>
            <button
              type="button"
              onClick={() => setFacing((prev) => (prev === 'front' ? 'back' : 'front'))}
              className="w-full pixel-btn py-1.5 text-xs flex items-center justify-center gap-1.5"
            >
              <RotateCw className="w-3.5 h-3.5" /> 翻转正/背面
            </button>
          </div>

          {/* Controls Column */}
          <div className="space-y-3">
            <div className="pixel-well p-3 space-y-2">
              <div className="text-xs font-semibold" style={{ color: 'var(--muted)' }}>
                1. 选择手臂模型
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy !== 'idle'}
                  onClick={() => handleSwitchModel('default')}
                  className={`flex-1 py-1.5 text-xs ${
                    model === 'default' ? 'pixel-btn-accent' : 'pixel-btn'
                  }`}
                >
                  经典 (Steve · 4px)
                </button>
                <button
                  type="button"
                  disabled={busy !== 'idle'}
                  onClick={() => handleSwitchModel('slim')}
                  className={`flex-1 py-1.5 text-xs ${
                    model === 'slim' ? 'pixel-btn-accent' : 'pixel-btn'
                  }`}
                >
                  纤细 (Alex · 3px)
                </button>
              </div>
            </div>

            <div className="pixel-well p-3 space-y-2.5">
              <div className="text-xs font-semibold" style={{ color: 'var(--muted)' }}>
                2. 上传自定义 PNG 皮肤
              </div>
              <div className="text-[11px] opacity-80 leading-snug">
                支持 64×64、64×32 与 128×128 标准 PNG，文件 ≤ 2MB；上传后经 RSA-4096 外置签名全服可见。
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="pixel-btn px-3 py-1.5 text-xs flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> 选择 PNG 皮肤
                  <input
                    type="file"
                    accept="image/png"
                    className="hidden"
                    onChange={handleFileChange}
                  />
                </label>
                {pendingBase64 && (
                  <button
                    type="button"
                    disabled={busy !== 'idle'}
                    onClick={handleUpload}
                    className="pixel-btn-accent px-3 py-1.5 text-xs flex items-center gap-1.5"
                  >
                    {busy === 'upload' ? '上传中...' : '上传并应用皮肤'}
                  </button>
                )}
              </div>
              {pendingName && (
                <div className="text-[11px] font-mono" style={{ color: 'var(--accent)' }}>
                  待上传：{pendingName}
                </div>
              )}
            </div>

            <div className="pixel-well p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] space-y-0.5">
                <div>
                  当前称号：<strong style={{ color: 'var(--accent)' }}>{profile.title || '初来乍到'}</strong>
                </div>
                <div style={{ color: 'var(--muted)' }}>
                  披风：{profile.capeUrl ? '已装备（翻转背面查看）' : '未装备'}
                </div>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={busy !== 'idle'}
                  onClick={handleReset}
                  className="pixel-btn px-2.5 py-1.5 text-[11px] flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" /> 恢复默认
                </button>
                <button
                  type="button"
                  onClick={onOpenShop}
                  className="pixel-btn-accent px-2.5 py-1.5 text-[11px] flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" /> 前往商城
                </button>
              </div>
            </div>

            {msg && (
              <div className="pixel-well px-3 py-2 text-xs" style={{ color: 'var(--accent)' }}>
                {msg}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
