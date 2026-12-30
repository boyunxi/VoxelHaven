import path from 'node:path';

export type SkinModel = 'default' | 'slim';
export type TextureKind = 'skin' | 'cape';
export type ClientExtraTargetDir = 'resourcepacks' | 'config';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ZIP_MAGIC_LOCAL = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const ZIP_MAGIC_EMPTY = Buffer.from([0x50, 0x4b, 0x05, 0x06]);

const MAX_TEXTURE_BYTES = 2 * 1024 * 1024;
const MAX_EXTRA_BYTES = 30 * 1024 * 1024;

const ALLOWED_SKIN_DIMS = new Set(['64x64', '64x32', '128x128']);
const ALLOWED_CAPE_DIMS = new Set(['64x32', '128x64']);
const ALLOWED_CONFIG_EXTS = new Set(['.json', '.toml', '.txt', '.cfg', '.properties']);

export function normalizeSkinModel(raw: unknown): SkinModel {
  return raw === 'slim' ? 'slim' : 'default';
}

export function validatePngTexture(
  buf: Buffer,
  kind: TextureKind,
): { ok: true; width: number; height: number } | { ok: false; error: string } {
  if (!Buffer.isBuffer(buf) || buf.length < 24) {
    return { ok: false, error: '无效的 PNG 文件（文件过小或为空）' };
  }
  if (buf.length > MAX_TEXTURE_BYTES) {
    return { ok: false, error: 'PNG 纹理文件大小不能超过 2 MB' };
  }
  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) {
    return { ok: false, error: '文件格式非法，仅支持标准 PNG 图片' };
  }
  const chunkType = buf.subarray(12, 16).toString('ascii');
  if (chunkType !== 'IHDR') {
    return { ok: false, error: 'PNG 文件头损坏（缺少 IHDR 块）' };
  }

  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const dimKey = `${width}x${height}`;

  if (kind === 'skin') {
    if (!ALLOWED_SKIN_DIMS.has(dimKey)) {
      return {
        ok: false,
        error: `皮肤尺寸不支持 (${width}×${height})，仅允许 64×64、64×32 或 128×128`,
      };
    }
  } else if (!ALLOWED_CAPE_DIMS.has(dimKey)) {
    return {
      ok: false,
      error: `披风尺寸不支持 (${width}×${height})，仅允许 64×32 或 128×64`,
    };
  }

  return { ok: true, width, height };
}

export function validateClientExtraUpload(
  fileName: string,
  targetDir: string,
  buf: Buffer,
): { ok: true; fileName: string; targetDir: ClientExtraTargetDir } | { ok: false; error: string } {
  if (targetDir !== 'resourcepacks' && targetDir !== 'config') {
    return { ok: false, error: '非法目标目录，仅支持 resourcepacks 或 config' };
  }

  if (typeof fileName !== 'string') {
    return { ok: false, error: '文件名无效' };
  }
  const trimmed = fileName.trim();
  if (
    !trimmed ||
    trimmed === '.' ||
    trimmed === '..' ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    trimmed.includes('\0') ||
    path.basename(trimmed) !== trimmed ||
    path.win32.basename(trimmed) !== trimmed
  ) {
    return { ok: false, error: '非法文件名（不允许空名、路径分隔符或上级目录引用）' };
  }

  if (!Buffer.isBuffer(buf) || buf.length <= 0) {
    return { ok: false, error: '上传文件不能为空' };
  }
  if (buf.length > MAX_EXTRA_BYTES) {
    return { ok: false, error: '文件大小不能超过 30 MB' };
  }

  const ext = path.extname(trimmed).toLowerCase();
  if (targetDir === 'resourcepacks') {
    if (ext !== '.zip') {
      return { ok: false, error: '资源包目录 (resourcepacks) 仅允许上传 .zip 文件' };
    }
    const header = buf.subarray(0, 4);
    const validZip =
      buf.length >= 4 && (header.equals(ZIP_MAGIC_LOCAL) || header.equals(ZIP_MAGIC_EMPTY));
    if (!validZip) {
      return { ok: false, error: '无效的 ZIP 资源包（文件魔数校验失败）' };
    }
  } else {
    if (!ALLOWED_CONFIG_EXTS.has(ext)) {
      return {
        ok: false,
        error: '预设配置目录 (config) 仅允许 .json、.toml、.txt、.cfg、.properties 文件',
      };
    }
  }

  return { ok: true, fileName: trimmed, targetDir };
}
