import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export type CosmeticType = 'cape' | 'trail' | 'title';

export interface CosmeticItemDef {
  id: string;
  type: CosmeticType;
  name: string;
  description: string;
  price: number;
  previewColor: string;
  accentColor: string;
  /** Cape PNG texture hash (populated automatically by ensureBuiltinCapeTextures). */
  textureHash?: string;
  /** Particle key matched by ServerCosmeticsCatalog in the MC mod. */
  particleKey?: string;
  /** Title text & Minecraft color code when type === 'title'. */
  titleText?: string;
  titleColor?: string;
}

export interface CosmeticItemPublic extends Omit<CosmeticItemDef, 'textureHash'> {
  textureUrl: string | null;
}

const CAPE_DEFS: Array<CosmeticItemDef & { pattern: 'star' | 'anvil' | 'leaf' | 'rune' | 'phoenix' | 'crown' }> = [
  {
    id: 'starlight_cape',
    type: 'cape',
    name: '星辉旅人披风',
    description: '深蓝夜幕织就，中央点缀璀璨星晶徽章',
    price: 50,
    previewColor: '#1b2848',
    accentColor: '#4ad7df',
    pattern: 'star',
  },
  {
    id: 'amber_forge_cape',
    type: 'cape',
    name: '琥珀锻炉披风',
    description: '赤铜熔岩纹饰，炽热铁砧印记',
    price: 120,
    previewColor: '#3a1d12',
    accentColor: '#ff963e',
    pattern: 'anvil',
  },
  {
    id: 'emerald_vale_cape',
    type: 'cape',
    name: '翡翠秘境披风',
    description: '森绿织锦镶金边，散发自然生机',
    price: 150,
    previewColor: '#143326',
    accentColor: '#53e08e',
    pattern: 'leaf',
  },
  {
    id: 'deepslate_void_cape',
    type: 'cape',
    name: '深岩虚空披风',
    description: '黑曜石纹与紫色秘境符文交织',
    price: 200,
    previewColor: '#1e162e',
    accentColor: '#b57cff',
    pattern: 'rune',
  },
  {
    id: 'crimson_phoenix_cape',
    type: 'cape',
    name: '赤焰凤凰披风',
    description: '绛红底色勾勒金羽凤翼，张扬夺目',
    price: 300,
    previewColor: '#4c141c',
    accentColor: '#f5b841',
    pattern: 'phoenix',
  },
  {
    id: 'royal_voxel_cape',
    type: 'cape',
    name: '皇家体素披风',
    description: '秘境至尊金冠披风，尊享荣耀身份',
    price: 500,
    previewColor: '#261b12',
    accentColor: '#ffd45e',
    pattern: 'crown',
  },
];

const TRAIL_DEFS: CosmeticItemDef[] = [
  {
    id: 'trail_starlight',
    type: 'trail',
    name: '星屑拖尾',
    description: '移动时飘落柔和的白色星辉末地烛光',
    price: 80,
    previewColor: '#21314d',
    accentColor: '#d9f4ff',
    particleKey: 'starlight',
  },
  {
    id: 'trail_amber',
    type: 'trail',
    name: '余烬火星',
    description: '脚下跃动琥珀色锻炉火花',
    price: 120,
    previewColor: '#3e2112',
    accentColor: '#ff963e',
    particleKey: 'amber_spark',
  },
  {
    id: 'trail_emerald',
    type: 'trail',
    name: '森灵萤光',
    description: '步伐间绽放翡翠生机微光',
    price: 120,
    previewColor: '#173626',
    accentColor: '#53e08e',
    particleKey: 'emerald_glow',
  },
  {
    id: 'trail_frost',
    type: 'trail',
    name: '霜雪轻舞',
    description: '周身环绕清冽飘雪结晶',
    price: 150,
    previewColor: '#1e3040',
    accentColor: '#9be7ff',
    particleKey: 'frost_snow',
  },
  {
    id: 'trail_void',
    type: 'trail',
    name: '虚空星旋',
    description: '拖曳神秘的紫色传送门粒子',
    price: 180,
    previewColor: '#241838',
    accentColor: '#b57cff',
    particleKey: 'void_portal',
  },
];

const TITLE_DEFS: CosmeticItemDef[] = [
  {
    id: 'title_star_walker',
    type: 'title',
    name: '星辉行者',
    description: '青色专属称号：星辉行者',
    price: 60,
    previewColor: '#1a2f3a',
    accentColor: '#4ad7df',
    titleText: '星辉行者',
    titleColor: 'b',
  },
  {
    id: 'title_forge_master',
    type: 'title',
    name: '熔炉宗师',
    description: '金色专属称号：熔炉宗师',
    price: 100,
    previewColor: '#3a2214',
    accentColor: '#ffaa00',
    titleText: '熔炉宗师',
    titleColor: '6',
  },
  {
    id: 'title_emerald_warden',
    type: 'title',
    name: '翡翠守望',
    description: '翠绿专属称号：翡翠守望',
    price: 120,
    previewColor: '#143326',
    accentColor: '#55ff55',
    titleText: '翡翠守望',
    titleColor: 'a',
  },
  {
    id: 'title_void_scholar',
    type: 'title',
    name: '虚空学者',
    description: '紫罗兰专属称号：虚空学者',
    price: 180,
    previewColor: '#29173b',
    accentColor: '#ff55ff',
    titleText: '虚空学者',
    titleColor: 'd',
  },
  {
    id: 'title_realm_legend',
    type: 'title',
    name: '秘境传奇',
    description: '璀璨耀金称号：秘境传奇',
    price: 300,
    previewColor: '#3a2f10',
    accentColor: '#ffff55',
    titleText: '秘境传奇',
    titleColor: 'e',
  },
];

const ALL_ITEMS: CosmeticItemDef[] = [...CAPE_DEFS, ...TRAIL_DEFS, ...TITLE_DEFS];

function hexToRgba(hex: string, a = 255): [number, number, number, number] {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return [r, g, b, a];
}

function mix(
  c: [number, number, number, number],
  factor: number,
): [number, number, number, number] {
  return [
    Math.max(0, Math.min(255, Math.round(c[0] * factor))),
    Math.max(0, Math.min(255, Math.round(c[1] * factor))),
    Math.max(0, Math.min(255, Math.round(c[2] * factor))),
    c[3],
  ];
}

function encodePng(width: number, height: number, pixels: Uint8Array): Buffer {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // filter None
    const srcStart = y * width * 4;
    pixels.subarray(srcStart, srcStart + width * 4).forEach((v, i) => {
      raw[rowStart + 1 + i] = v;
    });
  }

  const chunk = (tag: string, data: Buffer): Buffer => {
    const typeBuf = Buffer.from(tag, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    const combined = Buffer.concat([typeBuf, data]);
    const crc = zlib.crc32(combined) >>> 0;
    crcBuf.writeUInt32BE(crc, 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const EMBLEMS: Record<string, string[]> = {
  star: [
    '....11....',
    '....11....',
    '..1.11.1..',
    '.11122111.',
    '1112222111',
    '.11122111.',
    '..1.11.1..',
    '....11....',
  ],
  anvil: [
    '..111111..',
    '.12222221.',
    '1111221111',
    '...1221...',
    '...1111...',
    '..112211..',
    '.11111111.',
    '.12222221.',
  ],
  leaf: [
    '......11..',
    '....11221.',
    '...122211.',
    '..122121..',
    '.1221211..',
    '.121211...',
    '..1111....',
    '.1........',
  ],
  rune: [
    '..111111..',
    '.1..22..1.',
    '.1.2..2.1.',
    '.1.2..2.1.',
    '.1..22..1.',
    '.1..11..1.',
    '.1.1221.1.',
    '..111111..',
  ],
  phoenix: [
    '1..1221..1',
    '11.1221.11',
    '.11222211.',
    '..122221..',
    '..112211..',
    '.1..11..1.',
    '....22....',
    '...1..1...',
  ],
  crown: [
    '.1..22..1.',
    '.11.22.11.',
    '.12122121.',
    '.12222221.',
    '.12211221.',
    '.12222221.',
    '.11111111.',
    '.22222222.',
  ],
};

function renderCapePng(baseHex: string, accentHex: string, pattern: string): Buffer {
  const W = 64;
  const H = 32;
  const px = new Uint8Array(W * H * 4);
  const base = hexToRgba(baseHex);
  const accent = hexToRgba(accentHex);
  const dark = mix(base, 0.7);
  const light = mix(accent, 1.18);
  const trim = mix(accent, 0.82);

  const set = (x: number, y: number, c: [number, number, number, number]) => {
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    const i = (y * W + x) * 4;
    px[i] = c[0];
    px[i + 1] = c[1];
    px[i + 2] = c[2];
    px[i + 3] = c[3];
  };

  // Minecraft 64x32 cape UV layout:
  // Front (x: 1..10, y: 1..16), Back (x: 12..21, y: 1..16), Top/Bottom (x: 1..20, y: 0)
  for (let x = 0; x < 22; x++) {
    for (let y = 0; y < 17; y++) {
      const checker = (x + y) % 2 === 0 ? base : dark;
      set(x, y, checker);
    }
  }

  // Border trim on front (outer face players see from behind) & back
  for (let x = 1; x <= 10; x++) {
    set(x, 1, trim);
    set(x, 16, trim);
  }
  for (let y = 1; y <= 16; y++) {
    set(1, y, trim);
    set(10, y, trim);
  }
  for (let x = 12; x <= 21; x++) {
    set(x, 1, trim);
    set(x, 16, trim);
  }

  // Draw emblem centered on front (x: 1..10, y: 4..11) and back (x: 12..21, y: 4..11)
  const emblem = EMBLEMS[pattern] ?? EMBLEMS.star;
  for (let row = 0; row < emblem.length; row++) {
    for (let col = 0; col < emblem[row].length; col++) {
      const ch = emblem[row][col];
      if (ch === '.') continue;
      const color = ch === '2' ? light : accent;
      set(1 + col, 4 + row, color);
      set(12 + col, 4 + row, color);
    }
  }

  // Top/bottom bevel strip
  for (let x = 1; x <= 20; x++) {
    set(x, 0, accent);
  }

  return encodePng(W, H, px);
}

let initialized = false;

export function ensureBuiltinCapeTextures(texturesDir: string): void {
  fs.mkdirSync(texturesDir, { recursive: true });
  for (const cape of CAPE_DEFS) {
    const png = renderCapePng(cape.previewColor, cape.accentColor, cape.pattern);
    const hash = crypto.createHash('sha256').update(png).digest('hex');
    const outPath = path.join(texturesDir, `${hash}.png`);
    if (!fs.existsSync(outPath)) {
      fs.writeFileSync(outPath, png);
    }
    cape.textureHash = hash;
  }
  initialized = true;
}

export function findCosmeticItem(id: string): CosmeticItemDef | undefined {
  return ALL_ITEMS.find((item) => item.id === id);
}

export function getCosmeticsCatalog(baseUrl: string, texturesDir: string): {
  capes: CosmeticItemPublic[];
  trails: CosmeticItemPublic[];
  titles: CosmeticItemPublic[];
} {
  if (!initialized) {
    ensureBuiltinCapeTextures(texturesDir);
  }
  const toPublic = (item: CosmeticItemDef): CosmeticItemPublic => {
    const { textureHash, ...rest } = item;
    return {
      ...rest,
      textureUrl: textureHash ? `${baseUrl}/textures/${textureHash}.png` : null,
    };
  };
  return {
    capes: CAPE_DEFS.map(toPublic),
    trails: TRAIL_DEFS.map(toPublic),
    titles: TITLE_DEFS.map(toPublic),
  };
}
