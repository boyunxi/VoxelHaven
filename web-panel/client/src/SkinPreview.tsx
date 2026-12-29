import React, { useEffect, useRef } from 'react';

interface SkinPreviewProps {
  skinUrl: string | null;
  username: string;
}

export const SkinPreview: React.FC<SkinPreviewProps> = ({ skinUrl, username }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!skinUrl) {
      // Draw crisp retro Steve-inspired placeholder avatar
      ctx.fillStyle = '#3b2c1f';
      ctx.fillRect(0, 0, 64, 64);
      ctx.fillStyle = '#c89b72';
      ctx.fillRect(8, 12, 48, 44);
      ctx.fillStyle = '#4a321f';
      ctx.fillRect(8, 8, 48, 14);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(16, 28, 10, 6);
      ctx.fillRect(38, 28, 10, 6);
      ctx.fillStyle = '#3c4ca8';
      ctx.fillRect(20, 28, 6, 6);
      ctx.fillRect(38, 28, 6, 6);
      ctx.fillStyle = '#996c4d';
      ctx.fillRect(28, 36, 8, 6);
      ctx.fillStyle = '#6f422b';
      ctx.fillRect(22, 44, 20, 6);
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, 64, 64);
      // Head front (8,8,8,8) + hat layer (40,8,8,8)
      ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 64, 64);
      ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 64, 64);
    };
    img.src = skinUrl;
  }, [skinUrl, username]);

  return (
    <canvas
      ref={canvasRef}
      width={64}
      height={64}
      className="pixel-art w-14 h-14 border-2 border-[#0c0907] bg-[#1a1410]"
      title={username}
    />
  );
};
