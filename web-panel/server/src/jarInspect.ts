import zlib from 'node:zlib';

export type DetectedModLoader = 'hybrid-core' | 'neoforge' | 'fabric' | 'dual' | 'unknown';

export interface JarInspectionResult {
  validZip: boolean;
  modLoader: DetectedModLoader;
  modId?: string;
  name?: string;
  version?: string;
  description?: string;
  hasFabricJson: boolean;
  hasNeoForgeToml: boolean;
}

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

const MAX_METADATA_BYTES = 4 * 1024 * 1024;

function readZipEntries(buffer: Buffer): ZipEntry[] | null {
  if (buffer.length < 22) return null;
  // Locate End of Central Directory (EOCD) record signature 0x06054b50
  const maxScan = Math.min(buffer.length, 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= buffer.length - maxScan; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (cdOffset >= buffer.length) return null;

  const entries: ZipEntry[] = [];
  let cursor = cdOffset;
  for (let i = 0; i < totalEntries && cursor + 46 <= buffer.length; i += 1) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const nameStart = cursor + 46;
    if (nameStart + nameLen > buffer.length) break;
    const name = buffer.toString('utf8', nameStart, nameStart + nameLen);
    entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset });
    cursor = nameStart + nameLen + extraLen + commentLen;
  }
  return entries;
}

function extractEntryText(buffer: Buffer, entry: ZipEntry): string | null {
  if (entry.uncompressedSize === 0xffffffff || entry.uncompressedSize > MAX_METADATA_BYTES) {
    return null;
  }
  const lh = entry.localHeaderOffset;
  if (lh + 30 > buffer.length) return null;
  if (buffer.readUInt32LE(lh) !== 0x04034b50) return null;
  const nameLen = buffer.readUInt16LE(lh + 26);
  const extraLen = buffer.readUInt16LE(lh + 28);
  const dataStart = lh + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) return null;
  const raw = buffer.subarray(dataStart, dataEnd);
  try {
    if (entry.method === 0) return raw.toString('utf8');
    if (entry.method === 8) {
      return zlib.inflateRawSync(raw, { maxOutputLength: MAX_METADATA_BYTES }).toString('utf8');
    }
  } catch {
    return null;
  }
  return null;
}

function parseTomlStringField(toml: string, field: string): string | undefined {
  const re = new RegExp(`^\\s*${field}\\s*=\\s*(?:"([^"]*)"|'''([\\s\\S]*?)'''|'([^']*)')`, 'm');
  const m = toml.match(re);
  if (!m) return undefined;
  return (m[1] ?? m[2] ?? m[3] ?? '').trim() || undefined;
}

export function inspectModJar(buffer: Buffer, _fileName: string): JarInspectionResult {
  const entries = readZipEntries(buffer);
  if (!entries) {
    return {
      validZip: false,
      modLoader: 'unknown',
      hasFabricJson: false,
      hasNeoForgeToml: false,
    };
  }

  const fabricEntry = entries.find((e) => e.name === 'fabric.mod.json');
  const neoEntry = entries.find(
    (e) => e.name === 'META-INF/neoforge.mods.toml' || e.name === 'META-INF/mods.toml',
  );

  const hasFabricJson = Boolean(fabricEntry);
  const hasNeoForgeToml = Boolean(neoEntry);

  let modId: string | undefined;
  let name: string | undefined;
  let version: string | undefined;
  let description: string | undefined;

  if (neoEntry) {
    const toml = extractEntryText(buffer, neoEntry);
    if (toml) {
      modId = parseTomlStringField(toml, 'modId');
      name = parseTomlStringField(toml, 'displayName');
      version = parseTomlStringField(toml, 'version');
      description = parseTomlStringField(toml, 'description');
    }
  }

  if (fabricEntry) {
    const raw = extractEntryText(buffer, fabricEntry);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (!modId && typeof parsed.id === 'string') modId = parsed.id;
        if (!name && typeof parsed.name === 'string') name = parsed.name;
        if (!version && typeof parsed.version === 'string') version = parsed.version;
        if (!description && typeof parsed.description === 'string') description = parsed.description;
      } catch {
        // ignore malformed json
      }
    }
  }

  let modLoader: DetectedModLoader = 'unknown';
  if (hasFabricJson && hasNeoForgeToml) {
    modLoader = 'dual';
  } else if (hasNeoForgeToml) {
    modLoader = 'neoforge';
  } else if (hasFabricJson) {
    modLoader = 'fabric';
  }

  return {
    validZip: true,
    modLoader,
    modId,
    name,
    version,
    description,
    hasFabricJson,
    hasNeoForgeToml,
  };
}
