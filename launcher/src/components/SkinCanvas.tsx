import React, { useEffect, useRef } from 'react';

export interface SkinCanvasProps {
  skinUrl?: string | null;
  capeUrl?: string | null;
  panelUrl?: string;
  skinModel?: 'default' | 'slim';
  mode?: 'head' | 'body';
  facing?: 'front' | 'back';
  className?: string;
  title?: string;
}

const BODY_W = 64;
const BODY_H = 104;
const BODY_P = 3;
const BODY_OX = 8;
const BODY_OY = 4;

const HEAD_SIZE = 48;

export function resolveTextureUrl(
  rawUrl?: string | null,
  panelUrl?: string,
): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }
  const base = (panelUrl || '').trim().replace(/\/+$/, '');
  if (!base) return trimmed;
  return `${base}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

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

function drawDefaultHead(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#3b2c1f';
  ctx.fillRect(0, 0, HEAD_SIZE, HEAD_SIZE);
  ctx.fillStyle = '#c89b72';
  ctx.fillRect(4, 6, 40, 38);
  ctx.fillStyle = '#4a321f';
  ctx.fillRect(4, 4, 40, 12);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(10, 22, 10, 6);
  ctx.fillRect(28, 22, 10, 6);
  ctx.fillStyle = '#3c4ca8';
  ctx.fillRect(14, 22, 6, 6);
  ctx.fillRect(28, 22, 6, 6);
  ctx.fillStyle = '#996c4d';
  ctx.fillRect(20, 28, 8, 6);
  ctx.fillStyle = '#6f422b';
  ctx.fillRect(16, 35, 16, 5);
}

function drawDefaultBody(
  ctx: CanvasRenderingContext2D,
  facing: 'front' | 'back',
  skinModel: 'default' | 'slim',
) {
  const armW = skinModel === 'slim' ? 3 : 4;
  const leftArmX = BODY_OX + (4 - armW) * BODY_P;
  const rightArmX = BODY_OX + 12 * BODY_P;

  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(BODY_OX + 2 * BODY_P, BODY_OY + 32 * BODY_P - 1, 12 * BODY_P, 4);

  // Head
  ctx.fillStyle = '#c89b72';
  ctx.fillRect(BODY_OX + 4 * BODY_P, BODY_OY, 8 * BODY_P, 8 * BODY_P);
  ctx.fillStyle = '#4a321f';
  if (facing === 'front') {
    ctx.fillRect(BODY_OX + 4 * BODY_P, BODY_OY, 8 * BODY_P, 2 * BODY_P);
    ctx.fillRect(BODY_OX + 4 * BODY_P, BODY_OY + 2 * BODY_P, BODY_P, BODY_P);
    ctx.fillRect(BODY_OX + 11 * BODY_P, BODY_OY + 2 * BODY_P, BODY_P, BODY_P);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(BODY_OX + 5 * BODY_P, BODY_OY + 4 * BODY_P, 2 * BODY_P, BODY_P);
    ctx.fillRect(BODY_OX + 9 * BODY_P, BODY_OY + 4 * BODY_P, 2 * BODY_P, BODY_P);
    ctx.fillStyle = '#3c4ca8';
    ctx.fillRect(BODY_OX + 6 * BODY_P, BODY_OY + 4 * BODY_P, BODY_P, BODY_P);
    ctx.fillRect(BODY_OX + 9 * BODY_P, BODY_OY + 4 * BODY_P, BODY_P, BODY_P);
    ctx.fillStyle = '#996c4d';
    ctx.fillRect(BODY_OX + 7 * BODY_P, BODY_OY + 5 * BODY_P, 2 * BODY_P, BODY_P);
    ctx.fillStyle = '#6f422b';
    ctx.fillRect(BODY_OX + 6 * BODY_P, BODY_OY + 6 * BODY_P, 4 * BODY_P, BODY_P);
  } else {
    ctx.fillRect(BODY_OX + 4 * BODY_P, BODY_OY, 8 * BODY_P, 6 * BODY_P);
    ctx.fillStyle = '#3b2618';
    ctx.fillRect(BODY_OX + 5 * BODY_P, BODY_OY + BODY_P, 6 * BODY_P, 2 * BODY_P);
  }

  // Torso
  ctx.fillStyle = '#1b9aaa';
  ctx.fillRect(BODY_OX + 4 * BODY_P, BODY_OY + 8 * BODY_P, 8 * BODY_P, 12 * BODY_P);
  ctx.fillStyle = '#157f8c';
  if (facing === 'front') {
    ctx.fillRect(BODY_OX + 6 * BODY_P, BODY_OY + 8 * BODY_P, 4 * BODY_P, BODY_P);
    ctx.fillRect(BODY_OX + 4 * BODY_P, BODY_OY + 19 * BODY_P, 8 * BODY_P, BODY_P);
  } else {
    ctx.fillRect(BODY_OX + 5 * BODY_P, BODY_OY + 10 * BODY_P, 6 * BODY_P, 2 * BODY_P);
    ctx.fillRect(BODY_OX + 4 * BODY_P, BODY_OY + 19 * BODY_P, 8 * BODY_P, BODY_P);
  }

  // Arms
  for (const ax of [leftArmX, rightArmX]) {
    ctx.fillStyle = '#1b9aaa';
    ctx.fillRect(ax, BODY_OY + 8 * BODY_P, armW * BODY_P, 4 * BODY_P);
    ctx.fillStyle = '#c89b72';
    ctx.fillRect(ax, BODY_OY + 12 * BODY_P, armW * BODY_P, 8 * BODY_P);
    ctx.fillStyle = '#b4845d';
    ctx.fillRect(ax, BODY_OY + 19 * BODY_P, armW * BODY_P, BODY_P);
  }

  // Legs
  ctx.fillStyle = '#3e4c9a';
  ctx.fillRect(BODY_OX + 4 * BODY_P, BODY_OY + 20 * BODY_P, 4 * BODY_P, 10 * BODY_P);
  ctx.fillRect(BODY_OX + 8 * BODY_P, BODY_OY + 20 * BODY_P, 4 * BODY_P, 10 * BODY_P);
  ctx.fillStyle = '#323e7d';
  ctx.fillRect(BODY_OX + 8 * BODY_P, BODY_OY + 20 * BODY_P, BODY_P, 10 * BODY_P);
  ctx.fillStyle = '#555555';
  ctx.fillRect(BODY_OX + 4 * BODY_P, BODY_OY + 30 * BODY_P, 4 * BODY_P, 2 * BODY_P);
  ctx.fillRect(BODY_OX + 8 * BODY_P, BODY_OY + 30 * BODY_P, 4 * BODY_P, 2 * BODY_P);
}

function drawCapeOverlay(ctx: CanvasRenderingContext2D, capeImg: HTMLImageElement) {
  const csx = capeImg.width / 64;
  const csy = capeImg.height / 32;
  ctx.drawImage(
    capeImg,
    1 * csx,
    1 * csy,
    10 * csx,
    16 * csy,
    BODY_OX + 3 * BODY_P,
    BODY_OY + 8 * BODY_P,
    10 * BODY_P,
    16 * BODY_P,
  );
}

function drawSkinBody(
  ctx: CanvasRenderingContext2D,
  skinImg: HTMLImageElement,
  capeImg: HTMLImageElement | null,
  facing: 'front' | 'back',
  skinModel: 'default' | 'slim',
) {
  const isModern = skinImg.height === skinImg.width;
  const armW = skinModel === 'slim' ? 3 : 4;
  const viewerLeftArmX = BODY_OX + (4 - armW) * BODY_P;
  const viewerRightArmX = BODY_OX + 12 * BODY_P;
  const viewerLeftLegX = BODY_OX + 4 * BODY_P;
  const viewerRightLegX = BODY_OX + 8 * BODY_P;

  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(BODY_OX + 2 * BODY_P, BODY_OY + 32 * BODY_P - 1, 12 * BODY_P, 4);

  const headY = BODY_OY;
  const bodyY = BODY_OY + 8 * BODY_P;
  const legY = BODY_OY + 20 * BODY_P;
  const armY = bodyY;
  const armBackU = 44 + armW + 4;
  const leftArmBackU = 36 + armW + 4;
  const leftSleeveBackU = 52 + armW + 4;

  if (facing === 'front') {
    drawRegion(ctx, skinImg, 8, 8, 8, 8, BODY_OX + 4 * BODY_P, headY, 8 * BODY_P, 8 * BODY_P);
    drawRegion(
      ctx,
      skinImg,
      40,
      8,
      8,
      8,
      BODY_OX + 4 * BODY_P - 1,
      headY - 1,
      8 * BODY_P + 2,
      8 * BODY_P + 2,
    );

    drawRegion(ctx, skinImg, 20, 20, 8, 12, BODY_OX + 4 * BODY_P, bodyY, 8 * BODY_P, 12 * BODY_P);
    if (isModern) {
      drawRegion(ctx, skinImg, 20, 36, 8, 12, BODY_OX + 4 * BODY_P, bodyY, 8 * BODY_P, 12 * BODY_P);
    }

    drawRegion(ctx, skinImg, 44, 20, armW, 12, viewerLeftArmX, armY, armW * BODY_P, 12 * BODY_P);
    if (isModern) {
      drawRegion(ctx, skinImg, 44, 36, armW, 12, viewerLeftArmX, armY, armW * BODY_P, 12 * BODY_P);
    }

    if (isModern) {
      drawRegion(ctx, skinImg, 36, 52, armW, 12, viewerRightArmX, armY, armW * BODY_P, 12 * BODY_P);
      drawRegion(ctx, skinImg, 52, 52, armW, 12, viewerRightArmX, armY, armW * BODY_P, 12 * BODY_P);
    } else {
      drawRegion(
        ctx,
        skinImg,
        44,
        20,
        armW,
        12,
        viewerRightArmX,
        armY,
        armW * BODY_P,
        12 * BODY_P,
        true,
      );
    }

    drawRegion(ctx, skinImg, 4, 20, 4, 12, viewerLeftLegX, legY, 4 * BODY_P, 12 * BODY_P);
    if (isModern) {
      drawRegion(ctx, skinImg, 4, 36, 4, 12, viewerLeftLegX, legY, 4 * BODY_P, 12 * BODY_P);
    }

    if (isModern) {
      drawRegion(ctx, skinImg, 20, 52, 4, 12, viewerRightLegX, legY, 4 * BODY_P, 12 * BODY_P);
      drawRegion(ctx, skinImg, 4, 52, 4, 12, viewerRightLegX, legY, 4 * BODY_P, 12 * BODY_P);
    } else {
      drawRegion(ctx, skinImg, 4, 20, 4, 12, viewerRightLegX, legY, 4 * BODY_P, 12 * BODY_P, true);
    }
  } else {
    drawRegion(ctx, skinImg, 24, 8, 8, 8, BODY_OX + 4 * BODY_P, headY, 8 * BODY_P, 8 * BODY_P);
    drawRegion(
      ctx,
      skinImg,
      56,
      8,
      8,
      8,
      BODY_OX + 4 * BODY_P - 1,
      headY - 1,
      8 * BODY_P + 2,
      8 * BODY_P + 2,
    );

    drawRegion(ctx, skinImg, 32, 20, 8, 12, BODY_OX + 4 * BODY_P, bodyY, 8 * BODY_P, 12 * BODY_P);
    if (isModern) {
      drawRegion(ctx, skinImg, 32, 36, 8, 12, BODY_OX + 4 * BODY_P, bodyY, 8 * BODY_P, 12 * BODY_P);
    }

    if (isModern) {
      drawRegion(
        ctx,
        skinImg,
        leftArmBackU,
        52,
        armW,
        12,
        viewerLeftArmX,
        armY,
        armW * BODY_P,
        12 * BODY_P,
      );
      drawRegion(
        ctx,
        skinImg,
        leftSleeveBackU,
        52,
        armW,
        12,
        viewerLeftArmX,
        armY,
        armW * BODY_P,
        12 * BODY_P,
      );
    } else {
      drawRegion(
        ctx,
        skinImg,
        armBackU,
        20,
        armW,
        12,
        viewerLeftArmX,
        armY,
        armW * BODY_P,
        12 * BODY_P,
        true,
      );
    }

    drawRegion(ctx, skinImg, armBackU, 20, armW, 12, viewerRightArmX, armY, armW * BODY_P, 12 * BODY_P);
    if (isModern) {
      drawRegion(
        ctx,
        skinImg,
        armBackU,
        36,
        armW,
        12,
        viewerRightArmX,
        armY,
        armW * BODY_P,
        12 * BODY_P,
      );
    }

    if (isModern) {
      drawRegion(ctx, skinImg, 28, 52, 4, 12, viewerLeftLegX, legY, 4 * BODY_P, 12 * BODY_P);
      drawRegion(ctx, skinImg, 12, 52, 4, 12, viewerLeftLegX, legY, 4 * BODY_P, 12 * BODY_P);
    } else {
      drawRegion(ctx, skinImg, 12, 20, 4, 12, viewerLeftLegX, legY, 4 * BODY_P, 12 * BODY_P, true);
    }

    drawRegion(ctx, skinImg, 12, 20, 4, 12, viewerRightLegX, legY, 4 * BODY_P, 12 * BODY_P);
    if (isModern) {
      drawRegion(ctx, skinImg, 12, 36, 4, 12, viewerRightLegX, legY, 4 * BODY_P, 12 * BODY_P);
    }

    if (capeImg) {
      drawCapeOverlay(ctx, capeImg);
    }
  }
}

export default function SkinCanvas({
  skinUrl,
  capeUrl,
  panelUrl,
  skinModel = 'default',
  mode = 'body',
  facing = 'front',
  className = '',
  title,
}: SkinCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const w = mode === 'head' ? HEAD_SIZE : BODY_W;
  const h = mode === 'head' ? HEAD_SIZE : BODY_H;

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
      ctx.clearRect(0, 0, w, h);

      if (mode === 'head') {
        if (loadedSkin) {
          drawRegion(ctx, loadedSkin, 8, 8, 8, 8, 0, 0, HEAD_SIZE, HEAD_SIZE);
          drawRegion(ctx, loadedSkin, 40, 8, 8, 8, 0, 0, HEAD_SIZE, HEAD_SIZE);
        } else {
          drawDefaultHead(ctx);
        }
        return;
      }

      if (loadedSkin) {
        drawSkinBody(ctx, loadedSkin, loadedCape, facing, skinModel);
      } else {
        drawDefaultBody(ctx, facing, skinModel);
        if (facing === 'back' && loadedCape) {
          drawCapeOverlay(ctx, loadedCape);
        }
      }
    };

    render();

    const fullSkin = resolveTextureUrl(skinUrl, panelUrl);
    if (fullSkin) {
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
      img.src = fullSkin;
    }

    const fullCape = mode === 'body' ? resolveTextureUrl(capeUrl, panelUrl) : null;
    if (fullCape) {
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
      cape.src = fullCape;
    }

    return () => {
      cancelled = true;
    };
  }, [skinUrl, capeUrl, panelUrl, skinModel, mode, facing, w, h]);

  return (
    <canvas
      ref={canvasRef}
      width={w}
      height={h}
      title={title}
      className={className}
      style={{ imageRendering: 'pixelated' }}
    />
  );
}
