import React, { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import {
  buyCosmetic,
  equipCosmetic,
  fetchShopCatalog,
  refreshPlayerProfile,
  type AuthProfile,
  type CosmeticItem,
  type CosmeticsCatalog,
} from '../tauriApi';

interface ShopDrawerProps {
  profile: AuthProfile;
  panelUrl: string;
  onProfileUpdate: (next: AuthProfile) => void;
  onClose: () => void;
}

export default function ShopDrawer({
  profile,
  panelUrl,
  onProfileUpdate,
  onClose,
}: ShopDrawerProps) {
  const [catalog, setCatalog] = useState<CosmeticsCatalog | null>(null);
  const [tab, setTab] = useState<'cape' | 'trail' | 'title'>('cape');
  const [msg, setMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    fetchShopCatalog()
      .then(setCatalog)
      .catch((e) => setMsg(`加载商城失败: ${String(e)}`));
    if (profile.mode === 'yggdrasil') {
      refreshPlayerProfile()
        .then(onProfileUpdate)
        .catch(() => {});
    }
  }, [panelUrl]);

  const items: CosmeticItem[] = catalog
    ? tab === 'cape'
      ? catalog.capes
      : tab === 'trail'
        ? catalog.trails
        : catalog.titles
    : [];

  const owned = new Set(profile.ownedCosmetics || []);

  const handleBuyOrEquip = async (item: CosmeticItem) => {
    if (profile.mode !== 'yggdrasil') {
      setMsg('请先使用「外置登录」或「注册新账号」登录后再购买装扮');
      return;
    }
    try {
      setBusyId(item.id);
      if (!owned.has(item.id)) {
        const next = await buyCosmetic(item.id, true);
        onProfileUpdate(next);
        setMsg(`已购买并装备「${item.name}」！进入服务器自动生效`);
      } else {
        const isEquipped =
          (item.type === 'cape' && profile.equippedCapeId === item.id) ||
          (item.type === 'trail' && profile.equippedTrailId === item.id) ||
          (item.type === 'title' &&
            (profile.equippedTitleId === item.id || profile.title === item.titleText));
        const next = await equipCosmetic(item.type, isEquipped ? null : item.id);
        onProfileUpdate(next);
        setMsg(isEquipped ? `已卸下「${item.name}」` : `已装备「${item.name}」`);
      }
    } catch (e: unknown) {
      setMsg(`操作失败: ${String(e)}`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl pixel-panel p-4 space-y-3 max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-sm font-bold" style={{ color: 'var(--accent)' }}>
              体素秘境 · 星币装扮商城
            </h2>
            <span className="px-2 py-0.5 text-[11px] bg-black/40 border border-black font-mono">
              星币: <strong style={{ color: 'var(--accent)' }}>{profile.starCoins}</strong>
            </span>
          </div>
          <button onClick={onClose} className="pixel-btn px-2 py-1 text-xs flex items-center gap-1">
            <X className="w-3.5 h-3.5" /> 关闭
          </button>
        </div>

        <div className="flex gap-2">
          {([
            { id: 'cape', label: '披风 (全服可见)' },
            { id: 'trail', label: '粒子光环' },
            { id: 'title', label: '专属称号' },
          ] as const).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex-1 py-1.5 text-xs ${tab === t.id ? 'pixel-btn-accent' : 'pixel-btn'}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {msg && (
          <div className="pixel-well px-3 py-1.5 text-xs" style={{ color: 'var(--accent)' }}>
            {msg}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 overflow-y-auto pr-1">
          {items.map((item) => {
            const isOwned = owned.has(item.id);
            const isEquipped =
              (item.type === 'cape' && profile.equippedCapeId === item.id) ||
              (item.type === 'trail' && profile.equippedTrailId === item.id) ||
              (item.type === 'title' &&
                (profile.equippedTitleId === item.id || profile.title === item.titleText));

            return (
              <div key={item.id} className="pixel-well p-3 flex gap-3 items-center">
                <div
                  className="w-12 h-16 shrink-0 border-2 border-black flex items-center justify-center relative overflow-hidden"
                  style={{ background: item.previewColor }}
                >
                  <div
                    className="w-6 h-10 border border-black/60"
                    style={{
                      background: `linear-gradient(160deg, ${item.accentColor}, ${item.previewColor})`,
                      boxShadow: `inset 2px 2px 0 rgba(255,255,255,0.28)`,
                    }}
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="text-xs font-bold truncate">{item.name}</div>
                  <div className="text-[10.5px] opacity-80 leading-snug">{item.description}</div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] font-mono" style={{ color: 'var(--accent)' }}>
                      {isOwned ? (isEquipped ? '已穿戴' : '已拥有') : `${item.price} 星币`}
                    </span>
                    <button
                      disabled={busyId === item.id}
                      onClick={() => handleBuyOrEquip(item)}
                      className={`px-2.5 py-1 text-[11px] ${
                        isEquipped ? 'pixel-btn' : 'pixel-btn-accent'
                      }`}
                    >
                      {busyId === item.id
                        ? '处理中...'
                        : !isOwned
                          ? '购买并穿戴'
                          : isEquipped
                            ? '卸下'
                            : '装备'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
