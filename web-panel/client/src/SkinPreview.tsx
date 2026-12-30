import React, { useEffect, useRef, useState } from 'react';

interface SkinPreviewProps {
  skinUrl: string | null;
  capeUrl?: string | null;
  skinModel?: 'default' | 'slim';
  username: string;
  interactive?: boolean;
}

type ViewSide = 'front' | 'back';

const CANVAS_W = 64;
const CANVAS_H = 104;
const P = 3; // 1 Minecraft texture pixel = 3 canvas pixels
const OX = 8; // (64 - 16*3) / 2
const OY = 4; // (104 - 32*3) / 2

function drawRegion(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  flipX = false,
) {
  const scaleX = img.width / 64;
  const scaleY = img.height >= 64 ? img.height / 64 : img.height / 32;
  if (flipX) {
    ctx.save();
    ctx.translate(dx + dw, dy);
    ctx.scale(-1, 1);
    ctx.drawImage(img, sx * scaleX, sy * scaleY, sw * scaleX, sh * scaleY, 0, 0, dw, dh);
    ctx.restore();
  } else {
    ctx.drawImage(img, sx * scaleX, sy * scaleY, sw * scaleX, sh * scaleY, dx, dy, dw, dh);
  }
}

function drawDefaultCharacter(
  ctx: CanvasRenderingContext2D,
  side: ViewSide,
  skinModel: 'default' | 'slim',
) {
  const armW = skinModel === 'slim' ? 3 : 4;
  const leftArmX = OX + (4 - armW) * P;
  const rightArmX = OX + 12 * P;

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(OX + 2 * P, OY + 32 * P - 1, 12 * P, 4);

  // Head
  ctx.fillStyle = '#c89b72';
  ctx.fillRect(OX + 4 * P, OY, 8 * P, 8 * P);
  ctx.fillStyle = '#4a321f';
  if (side === 'front') {
    ctx.fillRect(OX + 4 * P, OY, 8 * P, 2 * P);
    ctx.fillRect(OX + 4 * P, OY + 2 * P, P, P);
    ctx.fillRect(OX + 11 * P, OY + 2 * P, P, P);
    // Eyes
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(OX + 5 * P, OY + 4 * P, 2 * P, P);
    ctx.fillRect(OX + 9 * P, OY + 4 * P, 2 * P, P);
    ctx.fillStyle = '#3c4ca8';
    ctx.fillRect(OX + 6 * P, OY + 4 * P, P, P);
    ctx.fillRect(OX + 9 * P, OY + 4 * P, P, P);
    // Nose & mouth
    ctx.fillStyle = '#996c4d';
    ctx.fillRect(OX + 7 * P, OY + 5 * P, 2 * P, P);
    ctx.fillStyle = '#6f422b';
    ctx.fillRect(OX + 6 * P, OY + 6 * P, 4 * P, P);
  } else {
    ctx.fillRect(OX + 4 * P, OY, 8 * P, 6 * P);
    ctx.fillStyle = '#3b2618';
    ctx.fillRect(OX + 5 * P, OY + P, 6 * P, 2 * P);
  }

  // Torso (cyan shirt)
  ctx.fillStyle = '#1b9aaa';
  ctx.fillRect(OX + 4 * P, OY + 8 * P, 8 * P, 12 * P);
  ctx.fillStyle = '#157f8c';
  if (side === 'front') {
    ctx.fillRect(OX + 6 * P, OY + 8 * P, 4 * P, P);
    ctx.fillRect(OX + 4 * P, OY + 19 * P, 8 * P, P);
  } else {
    ctx.fillRect(OX + 5 * P, OY + 10 * P, 6 * P, 2 * P);
    ctx.fillRect(OX + 4 * P, OY + 19 * P, 8 * P, P);
  }

  // Arms (sleeves + skin hands)
  for (const ax of [leftArmX, rightArmX]) {
    ctx.fillStyle = '#1b9aaa';
    ctx.fillRect(ax, OY + 8 * P, armW * P, 4 * P);
    ctx.fillStyle = '#c89b72';
    ctx.fillRect(ax, OY + 12 * P, armW * P, 8 * P);
    ctx.fillStyle = '#b4845d';
    ctx.fillRect(ax, OY + 19 * P, armW * P, P);
  }

  // Legs (indigo jeans + shoes)
  ctx.fillStyle = '#3e4c9a';
  ctx.fillRect(OX + 4 * P, OY + 20 * P, 4 * P, 10 * P);
  ctx.fillRect(OX + 8 * P, OY + 20 * P, 4 * P, 10 * P);
  ctx.fillStyle = '#323e7d';
  ctx.fillRect(OX + 8 * P, OY + 20 * P, P, 10 * P);
  ctx.fillStyle = '#555555';
  ctx.fillRect(OX + 4 * P, OY + 30 * P, 4 * P, 2 * P);
  ctx.fillRect(OX + 8 * P, OY + 30 * P, 4 * P, 2 * P);
}

function drawSkinCharacter(
  ctx: CanvasRenderingContext2D,
  skinImg: HTMLImageElement,
  capeImg: HTMLImageElement | null,
  side: ViewSide,
  skinModel: 'default' | 'slim',
) {
  const isModern = skinImg.height === skinImg.width; // 64x64 or 128x128
  const armW = skinModel === 'slim' ? 3 : 4;
  const viewerLeftArmX = OX + (4 - armW) * P;
  const viewerRightArmX = OX + 12 * P;
  const viewerLeftLegX = OX + 4 * P;
  const viewerRightLegX = OX + 8 * P;

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(OX + 2 * P, OY + 32 * P - 1, 12 * P, 4);

  const headY = OY;
  const bodyY = OY + 8 * P;
  const legY = OY + 20 * P;
  const armY = bodyY;
  const armBackU = 44 + armW + 4; // 52 classic, 51 slim
  const leftArmBackU = 36 + armW + 4; // 44 classic, 43 slim
  const leftSleeveBackU = 52 + armW + 4; // 60 classic, 59 slim

  if (side === 'front') {
    // Head base + hat overlay
    drawRegion(ctx, skinImg, 8, 8, 8, 8, OX + 4 * P, headY, 8 * P, 8 * P);
    drawRegion(ctx, skinImg, 40, 8, 8, 8, OX + 4 * P - 1, headY - 1, 8 * P + 2, 8 * P + 2);

    // Body base + jacket overlay
    drawRegion(ctx, skinImg, 20, 20, 8, 12, OX + 4 * P, bodyY, 8 * P, 12 * P);
    if (isModern) {
      drawRegion(ctx, skinImg, 20, 36, 8, 12, OX + 4 * P, bodyY, 8 * P, 12 * P);
    }

    // Right arm (viewer's left) + right sleeve
    drawRegion(ctx, skinImg, 44, 20, armW, 12, viewerLeftArmX, armY, armW * P, 12 * P);
    if (isModern) {
      drawRegion(ctx, skinImg, 44, 36, armW, 12, viewerLeftArmX, armY, armW * P, 12 * P);
    }

    // Left arm (viewer's right) + left sleeve
    if (isModern) {
      drawRegion(ctx, skinImg, 36, 52, armW, 12, viewerRightArmX, armY, armW * P, 12 * P);
      drawRegion(ctx, skinImg, 52, 52, armW, 12, viewerRightArmX, armY, armW * P, 12 * P);
    } else {
      drawRegion(ctx, skinImg, 44, 20, armW, 12, viewerRightArmX, armY, armW * P, 12 * P, true);
    }

    // Right leg (viewer's left) + pants
    drawRegion(ctx, skinImg, 4, 20, 4, 12, viewerLeftLegX, legY, 4 * P, 12 * P);
    if (isModern) {
      drawRegion(ctx, skinImg, 4, 36, 4, 12, viewerLeftLegX, legY, 4 * P, 12 * P);
    }

    // Left leg (viewer's right) + pants
    if (isModern) {
      drawRegion(ctx, skinImg, 20, 52, 4, 12, viewerRightLegX, legY, 4 * P, 12 * P);
      drawRegion(ctx, skinImg, 4, 52, 4, 12, viewerRightLegX, legY, 4 * P, 12 * P);
    } else {
      drawRegion(ctx, skinImg, 4, 20, 4, 12, viewerRightLegX, legY, 4 * P, 12 * P, true);
    }
  } else {
    // Back view: head back + hat back
    drawRegion(ctx, skinImg, 24, 8, 8, 8, OX + 4 * P, headY, 8 * P, 8 * P);
    drawRegion(ctx, skinImg, 56, 8, 8, 8, OX + 4 * P - 1, headY - 1, 8 * P + 2, 8 * P + 2);

    // Body back + jacket back
    drawRegion(ctx, skinImg, 32, 20, 8, 12, OX + 4 * P, bodyY, 8 * P, 12 * P);
    if (isModern) {
      drawRegion(ctx, skinImg, 32, 36, 8, 12, OX + 4 * P, bodyY, 8 * P, 12 * P);
    }

    // Left arm back (viewer's left when facing away)
    if (isModern) {
      drawRegion(ctx, skinImg, leftArmBackU, 52, armW, 12, viewerLeftArmX, armY, armW * P, 12 * P);
      drawRegion(ctx, skinImg, leftSleeveBackU, 52, armW, 12, viewerLeftArmX, armY, armW * P, 12 * P);
    } else {
      drawRegion(ctx, skinImg, armBackU, 20, armW, 12, viewerLeftArmX, armY, armW * P, 12 * P, true);
    }

    // Right arm back (viewer's right when facing away)
    drawRegion(ctx, skinImg, armBackU, 20, armW, 12, viewerRightArmX, armY, armW * P, 12 * P);
    if (isModern) {
      drawRegion(ctx, skinImg, armBackU, 36, armW, 12, viewerRightArmX, armY, armW * P, 12 * P);
    }

    // Left leg back (viewer's left when facing away)
    if (isModern) {
      drawRegion(ctx, skinImg, 28, 52, 4, 12, viewerLeftLegX, legY, 4 * P, 12 * P);
      drawRegion(ctx, skinImg, 12, 52, 4, 12, viewerLeftLegX, legY, 4 * P, 12 * P);
    } else {
      drawRegion(ctx, skinImg, 12, 20, 4, 12, viewerLeftLegX, legY, 4 * P, 12 * P, true);
    }

    // Right leg back (viewer's right when facing away)
    drawRegion(ctx, skinImg, 12, 20, 4, 12, viewerRightLegX, legY, 4 * P, 12 * P);
    if (isModern) {
      drawRegion(ctx, skinImg, 12, 36, 4, 12, viewerRightLegX, legY, 4 * P, 12 * P);
    }

    // Optional cape overlay UV (1,1,10,16)
    if (capeImg) {
      const csx = capeImg.width / 64;
      const csy = capeImg.height / 32;
      ctx.drawImage(
        capeImg,
        1 * csx,
        1 * csy,
        10 * csx,
        16 * csy,
        OX + 3 * P,
        bodyY,
        10 * P,
        16 * P,
      );
    }
  }
}

export const SkinPreview: React.FC<SkinPreviewProps> = ({
  skinUrl,
  capeUrl = null,
  skinModel = 'default',
  username,
  interactive = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [side, setSide] = useState<ViewSide>('front');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    let loadedSkin: HTMLImageElement | null = null;
    let loadedCape: HTMLImageElement | null = null;

    const render = () => {
      if (cancelled) return;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
      if (loadedSkin) {
        drawSkinCharacter(ctx, loadedSkin, loadedCape, side, skinModel);
      } else {
        drawDefaultCharacter(ctx, side, skinModel);
        if (side === 'back' && loadedCape) {
          const csx = loadedCape.width / 64;
          const csy = loadedCape.height / 32;
          ctx.drawImage(
            loadedCape,
            1 * csx,
            1 * csy,
            10 * csx,
            16 * csy,
            OX + 3 * P,
            OY + 8 * P,
            10 * P,
            16 * P,
          );
        }
      }
    };

    render();

    if (skinUrl) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        loadedSkin = img;
        render();
      };
      img.onerror = () => {
        loadedSkin = null;
        render();
      };
      img.src = skinUrl;
    }

    if (capeUrl) {
      const cape = new Image();
      cape.crossOrigin = 'anonymous';
      cape.onload = () => {
        loadedCape = cape;
        render();
      };
      cape.onerror = () => {
        loadedCape = null;
        render();
      };
      cape.src = capeUrl;
    }

    return () => {
      cancelled = true;
    };
  }, [skinUrl, capeUrl, skinModel, side, username]);

  const handleToggle = () => {
    if (!interactive) return;
    setSide((prev) => (prev === 'front' ? 'back' : 'front'));
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      disabled={!interactive}
      className={`relative shrink-0 border-2 border-[#0c0907] bg-[#1a1410] p-0 leading-none ${
        interactive ? 'cursor-pointer hover:border-[var(--vh-accent)] transition-colors' : 'cursor-default'
      }`}
      title={interactive ? `${username}（点击切换正面/背面）` : username}
    >
      <canvas
        ref={canvasRef}
        width={CANVAS_W}
        height={CANVAS_H}
        className="pixel-art block w-16 h-[104px]"
      />
      {interactive && (
        <span
          className="absolute bottom-0.5 right-0.5 text-[9px] font-pixel px-1 leading-tight bg-black/75 border border-[#0c0907]"
          style={{ color: 'var(--vh-accent)' }}
        >
          {side === 'front' ? '正' : '背'}
        </span>
      )}
    </button>
  );
};
